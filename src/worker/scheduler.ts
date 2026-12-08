import prisma from "@/lib/prisma";
import { enqueueWorkflowExecution } from "@/lib/queue/boss";
import {
  ExecutionPhaseStatus,
  WorkflowExecutionPlan,
  WorkflowExecutionStatus,
  WorkflowExecutionTrigger,
} from "@/app/types/Workflows";
import { TaskRegistry } from "@/lib/workflow/task/Registry";
import parser from "cron-parser";

interface DueWorkflowRow {
  id: string;
  userId: string;
  cron: string;
  definition: string;
  executionPlan: string | null;
}

// Longer than the longest legitimate run: the run timeout plus one last step.
const STALE_RUNNING_MS =
  Number(process.env.RUN_TIMEOUT_MS || 5 * 60_000) +
  Number(process.env.STEP_TIMEOUT_MS || 60_000) +
  4 * 60_000;
// A run still PENDING after this long has lost its queue job.
const STALE_PENDING_MS = 30 * 60_000;

/**
 * Fails runs abandoned by a crashed process. They are not retried, because
 * replaying clicks, webhooks or credit debits is not safe.
 */
export async function recoverStaleExecutions(
  staleRunningMs = STALE_RUNNING_MS,
  stalePendingMs = STALE_PENDING_MS
): Promise<number> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // SKIP LOCKED: a second worker doing recovery ignores rows already handled.
    const stale = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "WorkflowExecution"
      WHERE (status = 'RUNNING' AND "startedAt" <= ${new Date(now.getTime() - staleRunningMs)})
         OR (status = 'PENDING' AND "createdAt" <= ${new Date(now.getTime() - stalePendingMs)})
      FOR UPDATE SKIP LOCKED
    `;
    if (stale.length === 0) return 0;
    const ids = stale.map((e) => e.id);

    await tx.executionPhase.updateMany({
      where: {
        workflowExecutionId: { in: ids },
        status: {
          in: [
            ExecutionPhaseStatus.CREATED,
            ExecutionPhaseStatus.PENDING,
            ExecutionPhaseStatus.RUNNING,
          ],
        },
      },
      data: { status: ExecutionPhaseStatus.FAILED, completedAt: now },
    });
    await tx.workflowExecution.updateMany({
      where: { id: { in: ids } },
      data: { status: WorkflowExecutionStatus.FAILED, completedAt: now },
    });
    await tx.workflow.updateMany({
      where: { lastRunId: { in: ids } },
      data: { lastRunStatus: WorkflowExecutionStatus.FAILED },
    });

    return ids.length;
  });
}

/**
 * Atomically claims due PUBLISHED workflows using PostgreSQL `FOR UPDATE SKIP LOCKED`
 * so concurrent scheduler instances never enqueue the same due run twice.
 */
export async function claimAndEnqueueDueWorkflows(): Promise<number> {
  const claimed = await prisma.$transaction(async (tx) => {
    const dueWorkflows = await tx.$queryRaw<DueWorkflowRow[]>`
      SELECT id, "userId", cron, definition, "executionPlan"
      FROM "Workflow"
      WHERE status = 'PUBLISHED'
        AND cron IS NOT NULL
        AND "nextRunAt" <= NOW()
      FOR UPDATE SKIP LOCKED
    `;

    const enqueued: Array<{ executionId: string; nextRunAt: Date }> = [];

    for (const wf of dueWorkflows) {
      if (!wf.executionPlan) continue;

      let nextRunAt: Date;
      try {
        const interval = parser.parseExpression(wf.cron, { utc: true });
        nextRunAt = interval.next().toDate();
      } catch {
        continue;
      }

      const executionPlan = JSON.parse(
        wf.executionPlan
      ) as WorkflowExecutionPlan;

      const execution = await tx.workflowExecution.create({
        data: {
          workflowId: wf.id,
          userId: wf.userId,
          definition: wf.definition,
          status: WorkflowExecutionStatus.PENDING,
          trigger: WorkflowExecutionTrigger.CRON,
          phases: {
            create: executionPlan.flatMap((phase) =>
              phase.nodes.map((node) => ({
                userId: wf.userId,
                status: ExecutionPhaseStatus.CREATED,
                number: phase.phase,
                node: JSON.stringify(node),
                name: TaskRegistry[node.data.type].label,
              }))
            ),
          },
        },
        select: { id: true },
      });

      await tx.workflow.update({
        where: { id: wf.id },
        data: { nextRunAt },
      });

      enqueued.push({ executionId: execution.id, nextRunAt });
    }

    return enqueued;
  });

  for (const item of claimed) {
    await enqueueWorkflowExecution(item.executionId, item.nextRunAt);
  }

  return claimed.length;
}

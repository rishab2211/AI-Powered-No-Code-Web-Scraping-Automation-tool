import { validateEnv } from "@/lib/env";
import {
  getBoss,
  WORKFLOW_QUEUE_NAME,
  WorkflowJobPayload,
} from "@/lib/queue/boss";
import { ExecuteWorkflow } from "@/lib/workflow/executeWorkflow";
import {
  claimAndEnqueueDueWorkflows,
  recoverStaleExecutions,
} from "./scheduler";

const WORKER_CONCURRENCY = Number(process.env.WORKER_CONCURRENCY || 2);
const SCHEDULER_INTERVAL_MS = 30_000;
const RECOVERY_INTERVAL_MS = 60_000;

async function main() {
  validateEnv();

  const boss = await getBoss();
  console.log(
    `[worker] Started pg-boss worker (concurrency=${WORKER_CONCURRENCY})`
  );

  // Recover any executions left RUNNING by a crashed worker
  const recoveredOnBoot = await recoverStaleExecutions();
  if (recoveredOnBoot > 0) {
    console.log(`[worker] Recovered ${recoveredOnBoot} stale executions`);
  }

  await boss.work<WorkflowJobPayload>(
    WORKFLOW_QUEUE_NAME,
    { localConcurrency: WORKER_CONCURRENCY },
    async (jobs) => {
      for (const job of jobs) {
        const { executionId, nextRunAt } = job.data;
        await ExecuteWorkflow(
          executionId,
          nextRunAt ? new Date(nextRunAt) : undefined
        );
      }
    }
  );

  const schedulerTimer = setInterval(() => {
    claimAndEnqueueDueWorkflows().catch((err) =>
      console.error("[worker] Scheduler error:", err)
    );
  }, SCHEDULER_INTERVAL_MS);

  const recoveryTimer = setInterval(() => {
    recoverStaleExecutions().catch((err) =>
      console.error("[worker] Recovery error:", err)
    );
  }, RECOVERY_INTERVAL_MS);

  const shutdown = async () => {
    console.log("[worker] Shutting down...");
    clearInterval(schedulerTimer);
    clearInterval(recoveryTimer);
    await boss.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] Fatal error:", err);
  process.exit(1);
});

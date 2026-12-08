import { PgBoss } from "pg-boss";

export const WORKFLOW_QUEUE_NAME = "workflow-execution";

// A workflow clicks, submits forms, calls webhooks and spends credits, so a job
// must never be replayed automatically after a crash or expiry.
const QUEUE_OPTIONS = { retryLimit: 0 };

export interface WorkflowJobPayload {
  executionId: string;
  nextRunAt?: string;
}

const globalForBoss = globalThis as unknown as {
  pgBossPromise?: Promise<PgBoss>;
};

export async function getBoss(): Promise<PgBoss> {
  if (!globalForBoss.pgBossPromise) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required for pg-boss");
    }

    const boss = new PgBoss(connectionString);
    boss.on("error", (err) => {
      console.error("[pg-boss error]", err);
    });

    globalForBoss.pgBossPromise = (async () => {
      await boss.start();
      await boss.createQueue(WORKFLOW_QUEUE_NAME, QUEUE_OPTIONS);
      return boss;
    })();
  }

  return globalForBoss.pgBossPromise;
}

export async function enqueueWorkflowExecution(
  executionId: string,
  nextRunAt?: Date
): Promise<string | null> {
  const boss = await getBoss();
  const payload: WorkflowJobPayload = {
    executionId,
    ...(nextRunAt ? { nextRunAt: nextRunAt.toISOString() } : {}),
  };
  return boss.send(WORKFLOW_QUEUE_NAME, payload, QUEUE_OPTIONS);
}

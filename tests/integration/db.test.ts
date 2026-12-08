/**
 * Runs against a real PostgreSQL database, because these guarantees come from
 * row locks and constraints that a mock cannot reproduce. It deletes all data,
 * so it refuses any database whose name does not end in "_test".
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

const url = process.env.TEST_DATABASE_URL;
if (url) {
  if (!new URL(url).pathname.endsWith("_test")) {
    throw new Error("TEST_DATABASE_URL must point to a database ending in _test");
  }
  process.env.DATABASE_URL = url;
}

const enqueued: string[] = [];
vi.mock("@/lib/queue/boss", () => ({
  enqueueWorkflowExecution: async (id: string) => {
    enqueued.push(id);
    return id;
  },
}));

describe.skipIf(!url)("database guarantees", async () => {
  if (!url) return;

  const { default: prisma } = await import("@/lib/prisma");
  const { deductCredits } = await import("@/lib/credits");
  const { processVerifiedPaymentEvent } = await import("@/lib/payments/webhookProcessor");
  const { claimAndEnqueueDueWorkflows, recoverStaleExecutions } = await import("@/worker/scheduler");
  const { ExecuteWorkflow } = await import("@/lib/workflow/executeWorkflow");

  beforeEach(async () => {
    enqueued.length = 0;
    await prisma.user.deleteMany(); // cascades to everything else
  });
  afterAll(() => prisma.$disconnect());

  async function createUser(credits: number) {
    return prisma.user.create({
      data: {
        email: `u${Math.random()}@example.com`,
        name: "Test",
        password: "x",
        balance: { create: { credits } },
      },
    });
  }

  async function createWorkflow(userId: string, extra: object = {}) {
    return prisma.workflow.create({
      data: { userId, name: "wf", definition: '{"nodes":[],"edges":[]}', ...extra },
    });
  }

  it("parallel debits cannot overspend", async () => {
    const user = await createUser(10);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => deductCredits({ userId: user.id, amount: 5 }))
    );
    expect(results.filter((r) => r.success)).toHaveLength(2);
    const balance = await prisma.userBalance.findUniqueOrThrow({ where: { userId: user.id } });
    expect(balance.credits).toBe(0);
    expect(await prisma.creditTransaction.count({ where: { userId: user.id } })).toBe(2);
  });

  it("parallel debits cannot exceed the daily cap", async () => {
    const user = await createUser(100);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => deductCredits({ userId: user.id, amount: 5, dailyCap: 10 }))
    );
    expect(results.filter((r) => r.success)).toHaveLength(2);
    const balance = await prisma.userBalance.findUniqueOrThrow({ where: { userId: user.id } });
    expect(balance.credits).toBe(90);
  });

  it("a replayed payment webhook grants credits once", async () => {
    const user = await createUser(0);
    await prisma.paymentOrder.create({
      data: {
        userId: user.id,
        packId: "SMALL",
        provider: "mock",
        providerOrderId: "order_1",
        amountInPaise: 49900,
        credits: 1000,
      },
    });
    const event = { provider: "mock" as const, eventId: "evt_1", providerOrderId: "order_1", paid: true };

    await processVerifiedPaymentEvent(event);
    await processVerifiedPaymentEvent(event);
    await processVerifiedPaymentEvent({ ...event, eventId: "evt_2" });

    const balance = await prisma.userBalance.findUniqueOrThrow({ where: { userId: user.id } });
    expect(balance.credits).toBe(1000);
  });

  it("two schedulers start one run", async () => {
    const user = await createUser(0);
    await createWorkflow(user.id, {
      status: "PUBLISHED",
      cron: "* * * * *",
      nextRunAt: new Date(Date.now() - 1000),
      executionPlan: "[]",
    });

    await Promise.all([claimAndEnqueueDueWorkflows(), claimAndEnqueueDueWorkflows()]);

    expect(await prisma.workflowExecution.count()).toBe(1);
    expect(enqueued).toHaveLength(1);
  });

  it("a run that already started is not executed again", async () => {
    const user = await createUser(0);
    const workflow = await createWorkflow(user.id);
    const execution = await prisma.workflowExecution.create({
      data: { workflowId: workflow.id, userId: user.id, trigger: "MANUAL", status: "FAILED" },
    });

    await ExecuteWorkflow(execution.id);

    const after = await prisma.workflowExecution.findUniqueOrThrow({ where: { id: execution.id } });
    expect(after.status).toBe("FAILED");
    expect(after.startedAt).toBeNull();
  });

  it("runs abandoned by a dead worker are failed, fresh ones are left alone", async () => {
    const user = await createUser(0);
    const workflow = await createWorkflow(user.id);
    const base = { workflowId: workflow.id, userId: user.id, trigger: "MANUAL" as const };
    const hourAgo = new Date(Date.now() - 60 * 60_000);

    const dead = await prisma.workflowExecution.create({
      data: { ...base, status: "RUNNING", startedAt: hourAgo },
    });
    const lost = await prisma.workflowExecution.create({
      data: { ...base, status: "PENDING", createdAt: hourAgo },
    });
    const live = await prisma.workflowExecution.create({
      data: { ...base, status: "RUNNING", startedAt: new Date() },
    });

    expect(await recoverStaleExecutions()).toBe(2);

    const statusOf = async (id: string) =>
      (await prisma.workflowExecution.findUniqueOrThrow({ where: { id } })).status;
    expect(await statusOf(dead.id)).toBe("FAILED");
    expect(await statusOf(lost.id)).toBe("FAILED");
    expect(await statusOf(live.id)).toBe("RUNNING");
  });
});

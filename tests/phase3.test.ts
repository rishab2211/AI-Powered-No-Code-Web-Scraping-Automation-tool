import crypto from "crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  FlowToExecutionPlan,
  FlowToExecutionPlanValidationError,
} from "@/lib/workflow/FlowToExecutionPlan";
import { TaskType } from "@/app/types/tasks";
import { CustomNode } from "@/app/types/appNode";
import { Edge } from "@xyflow/react";
import { MockPaymentProvider, signMockWebhook } from "@/lib/payments/mock";
import { RazorpayPaymentProvider } from "@/lib/payments/razorpay";

function makeNode(
  id: string,
  type: TaskType,
  inputs: Record<string, string> = {}
): CustomNode {
  return {
    id,
    type: "FlowCraftNode",
    position: { x: 0, y: 0 },
    data: { type, inputs },
    dragHandle: ".drag-handle",
  } as CustomNode;
}

describe("Phase 3b: DAG planner & cycle detection", () => {
  it("plans a valid DAG into topological phases", () => {
    const nodes = [
      makeNode("n1", TaskType.LAUNCH_BROWSER, {
        "Website URL": "https://books.toscrape.com",
      }),
      makeNode("n2", TaskType.PAGE_TO_HTML),
      makeNode("n3", TaskType.EXTRACT_TEXT_FROM_ELEMENT, {
        Selector: "h1",
      }),
    ];
    const edges: Edge[] = [
      { id: "e1", source: "n1", target: "n2", targetHandle: "Web page" },
      { id: "e2", source: "n2", target: "n3", targetHandle: "HTML" },
    ];

    const res = FlowToExecutionPlan(nodes, edges);
    expect(res.error).toBeUndefined();
    expect(res.executionPlan).toHaveLength(3);
    expect(res.executionPlan![0].nodes[0].id).toBe("n1");
    expect(res.executionPlan![1].nodes[0].id).toBe("n2");
    expect(res.executionPlan![2].nodes[0].id).toBe("n3");
  });

  it("rejects a cycle with CYCLE_DETECTED", () => {
    const nodes = [
      makeNode("n1", TaskType.LAUNCH_BROWSER, {
        "Website URL": "https://books.toscrape.com",
      }),
      makeNode("n2", TaskType.PAGE_TO_HTML),
      makeNode("n3", TaskType.EXTRACT_TEXT_FROM_ELEMENT, { Selector: "h1" }),
    ];
    const edges: Edge[] = [
      { id: "e1", source: "n1", target: "n2", targetHandle: "Web page" },
      { id: "e2", source: "n2", target: "n3", targetHandle: "HTML" },
      { id: "e3", source: "n3", target: "n2", targetHandle: "HTML" },
    ];

    const res = FlowToExecutionPlan(nodes, edges);
    expect(res.error?.type).toBe(
      FlowToExecutionPlanValidationError.CYCLE_DETECTED
    );
  });

  it("rejects self-loops with CYCLE_DETECTED", () => {
    const nodes = [
      makeNode("n1", TaskType.LAUNCH_BROWSER, {
        "Website URL": "https://books.toscrape.com",
      }),
    ];
    const edges: Edge[] = [{ id: "e1", source: "n1", target: "n1" }];
    const res = FlowToExecutionPlan(nodes, edges);
    expect(res.error?.type).toBe(
      FlowToExecutionPlanValidationError.CYCLE_DETECTED
    );
  });
});

describe("Phase 3d: Payment providers", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("MockPaymentProvider is disabled unless ENABLE_MOCK_PAYMENTS=true", async () => {
    delete process.env.ENABLE_MOCK_PAYMENTS;
    const provider = new MockPaymentProvider();
    await expect(
      provider.createOrder({
        userId: "u1",
        packId: "SMALL" as any,
        amountInPaise: 49900,
        receipt: "r1",
      })
    ).rejects.toThrow(/disabled/);
  });

  it("MockPaymentProvider verifies valid signatures and rejects tampered ones", async () => {
    process.env.ENABLE_MOCK_PAYMENTS = "true";
    process.env.API_SECRET = "test-api-secret-123456";
    const provider = new MockPaymentProvider();

    const rawBody = JSON.stringify({
      eventId: "evt_1",
      orderId: "mock_order_1",
      paid: true,
    });
    const sig = signMockWebhook(rawBody);

    const verified = await provider.verifyWebhook(
      rawBody,
      new Headers({ "x-mock-signature": sig })
    );
    expect(verified.paid).toBe(true);
    expect(verified.providerOrderId).toBe("mock_order_1");

    await expect(
      provider.verifyWebhook(
        rawBody,
        new Headers({ "x-mock-signature": "bad-sig" })
      )
    ).rejects.toThrow(/Invalid/);
  });

  it("RazorpayPaymentProvider verifies HMAC-SHA256 webhook signature", async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "rzp_webhook_secret_123";
    const provider = new RazorpayPaymentProvider();

    const rawBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_123",
            order_id: "order_123",
          },
        },
      },
    });

    const sig = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest("hex");

    const verified = await provider.verifyWebhook(
      rawBody,
      new Headers({
        "x-razorpay-signature": sig,
        "x-razorpay-event-id": "evt_rzp_1",
      })
    );
    expect(verified.paid).toBe(true);
    expect(verified.providerOrderId).toBe("order_123");
    expect(verified.eventId).toBe("evt_rzp_1");

    await expect(
      provider.verifyWebhook(
        rawBody,
        new Headers({ "x-razorpay-signature": "wrong" })
      )
    ).rejects.toThrow(/Invalid/);
  });
});

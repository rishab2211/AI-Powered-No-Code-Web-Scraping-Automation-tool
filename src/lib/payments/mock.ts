import crypto from "crypto";
import {
  CreateOrderInput,
  CreateOrderResult,
  PaymentProvider,
  VerifiedWebhookEvent,
} from "./types";

function getMockSecret(): string {
  return process.env.API_SECRET || "mock-payment-secret";
}

export function signMockWebhook(rawBody: string): string {
  return crypto
    .createHmac("sha256", getMockSecret())
    .update(rawBody)
    .digest("hex");
}

export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock" as const;

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    if (process.env.ENABLE_MOCK_PAYMENTS !== "true") {
      throw new Error("Mock payments are disabled");
    }

    return {
      provider: "mock",
      providerOrderId: `mock_order_${crypto.randomUUID()}`,
      amountInPaise: input.amountInPaise,
      currency: "INR",
    };
  }

  async verifyWebhook(
    rawBody: string,
    headers: Headers
  ): Promise<VerifiedWebhookEvent> {
    if (process.env.ENABLE_MOCK_PAYMENTS !== "true") {
      throw new Error("Mock payments are disabled");
    }

    const signature = headers.get("x-mock-signature");
    if (!signature) {
      throw new Error("Missing mock webhook signature");
    }

    const expected = signMockWebhook(rawBody);
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      throw new Error("Invalid mock webhook signature");
    }

    const payload = JSON.parse(rawBody) as {
      eventId: string;
      orderId: string;
      paid?: boolean;
    };

    if (!payload.orderId || !payload.eventId) {
      throw new Error("Mock webhook payload missing orderId or eventId");
    }

    return {
      provider: "mock",
      eventId: payload.eventId,
      providerOrderId: payload.orderId,
      paid: payload.paid !== false,
    };
  }
}

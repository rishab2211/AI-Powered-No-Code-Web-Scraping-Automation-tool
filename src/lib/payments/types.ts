import { PackId } from "@/app/types/billing";

export interface CreateOrderInput {
  userId: string;
  packId: PackId;
  amountInPaise: number;
  receipt: string;
}

export interface CreateOrderResult {
  provider: "razorpay" | "mock";
  providerOrderId: string;
  amountInPaise: number;
  currency: "INR";
  keyId?: string;
}

export interface VerifiedWebhookEvent {
  provider: "razorpay" | "mock";
  eventId: string;
  providerOrderId: string;
  paid: boolean;
}

export interface PaymentProvider {
  readonly name: "razorpay" | "mock";
  createOrder(input: CreateOrderInput): Promise<CreateOrderResult>;
  verifyWebhook(
    rawBody: string,
    headers: Headers
  ): Promise<VerifiedWebhookEvent>;
}

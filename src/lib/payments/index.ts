import { MockPaymentProvider } from "./mock";
import { RazorpayPaymentProvider } from "./razorpay";
import { PaymentProvider } from "./types";

export function isMockPaymentsEnabled(): boolean {
  return process.env.ENABLE_MOCK_PAYMENTS === "true";
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      process.env.RAZORPAY_WEBHOOK_SECRET
  );
}

export function getPaymentProvider(): PaymentProvider {
  if (isRazorpayConfigured()) {
    return new RazorpayPaymentProvider();
  }
  if (isMockPaymentsEnabled()) {
    return new MockPaymentProvider();
  }
  throw new Error(
    "No payment provider configured. Set RAZORPAY_* env vars or ENABLE_MOCK_PAYMENTS=true for demo payments."
  );
}

export function getProviderByName(name: "razorpay" | "mock"): PaymentProvider {
  if (name === "razorpay") {
    return new RazorpayPaymentProvider();
  }
  return new MockPaymentProvider();
}

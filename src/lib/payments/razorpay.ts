import crypto from "crypto";
import Razorpay from "razorpay";
import {
  CreateOrderInput,
  CreateOrderResult,
  PaymentProvider,
  VerifiedWebhookEvent,
} from "./types";

export class RazorpayPaymentProvider implements PaymentProvider {
  readonly name = "razorpay" as const;

  private getClient() {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      throw new Error(
        "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured"
      );
    }
    return {
      client: new Razorpay({ key_id: keyId, key_secret: keySecret }),
      keyId,
    };
  }

  async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
    const { client, keyId } = this.getClient();
    const order = await client.orders.create({
      amount: input.amountInPaise,
      currency: "INR",
      receipt: input.receipt,
      notes: {
        userId: input.userId,
        packId: input.packId,
      },
    });

    return {
      provider: "razorpay",
      providerOrderId: order.id,
      amountInPaise: Number(order.amount),
      currency: "INR",
      keyId,
    };
  }

  async verifyWebhook(
    rawBody: string,
    headers: Headers
  ): Promise<VerifiedWebhookEvent> {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = headers.get("x-razorpay-signature");
    if (!webhookSecret || !signature) {
      throw new Error("Missing Razorpay webhook secret or signature");
    }

    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expBuf)
    ) {
      throw new Error("Invalid Razorpay webhook signature");
    }

    const payload = JSON.parse(rawBody);
    const event = payload.event as string;
    const paymentEntity = payload.payload?.payment?.entity;
    const orderId =
      paymentEntity?.order_id || payload.payload?.order?.entity?.id;
    const eventId =
      headers.get("x-razorpay-event-id") ||
      paymentEntity?.id ||
      `${event}:${orderId}`;

    if (!orderId) {
      throw new Error("Razorpay webhook payload missing order_id");
    }

    return {
      provider: "razorpay",
      eventId,
      providerOrderId: orderId,
      paid: event === "payment.captured" || event === "order.paid",
    };
  }
}

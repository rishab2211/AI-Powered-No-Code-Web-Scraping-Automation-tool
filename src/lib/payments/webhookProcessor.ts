import prisma from "@/lib/prisma";
import { grantCredits } from "@/lib/credits";
import { CreditTransactionType, PaymentOrderStatus } from "@prisma/client";
import { VerifiedWebhookEvent } from "./types";

export async function processVerifiedPaymentEvent(
  event: VerifiedWebhookEvent
): Promise<{ granted: boolean; duplicate: boolean }> {
  if (!event.paid) {
    return { granted: false, duplicate: false };
  }

  return prisma.$transaction(async (tx) => {
    // Check if this exact webhook event was already processed
    const existingEvent = await tx.paymentOrder.findUnique({
      where: { providerEventId: event.eventId },
    });
    if (existingEvent) {
      return { granted: false, duplicate: true };
    }

    const order = await tx.paymentOrder.findUnique({
      where: { providerOrderId: event.providerOrderId },
    });

    if (!order) {
      throw new Error(`PaymentOrder not found for ${event.providerOrderId}`);
    }

    // Atomically transition order from CREATED -> PAID only once
    const updated = await tx.paymentOrder.updateMany({
      where: {
        id: order.id,
        status: { not: PaymentOrderStatus.PAID },
      },
      data: {
        status: PaymentOrderStatus.PAID,
        providerEventId: event.eventId,
      },
    });

    if (updated.count === 0) {
      return { granted: false, duplicate: true };
    }

    await grantCredits({
      userId: order.userId,
      amount: order.credits,
      type: CreditTransactionType.PURCHASE,
      referenceId: order.id,
      description: `Purchased ${order.packId} (${order.credits} credits)`,
      tx,
    });

    return { granted: true, duplicate: false };
  });
}

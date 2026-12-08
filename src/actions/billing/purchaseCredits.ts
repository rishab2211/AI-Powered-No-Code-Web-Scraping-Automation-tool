"use server";

import { PackId, getCreditsPack } from "@/app/types/billing";
import { getServerSession } from "@/lib/auth";
import { getPaymentProvider } from "@/lib/payments";
import prisma from "@/lib/prisma";
import { PaymentOrderStatus } from "@prisma/client";

export interface PurchaseOrderResponse {
  provider: "razorpay" | "mock";
  orderId: string;
  amountInPaise: number;
  currency: "INR";
  keyId?: string;
  packName: string;
}

export async function PurchaseCredits(
  packId: PackId
): Promise<PurchaseOrderResponse> {
  const session = await getServerSession();
  if (!session?.userId) {
    throw new Error("Unauthenticated");
  }

  const pack = getCreditsPack(packId);
  if (!pack) {
    throw new Error("Invalid pack selected");
  }

  const provider = getPaymentProvider();
  const totalCredits = pack.credits + (pack.bonus || 0);
  const receipt = `fc_${session.userId.slice(-8)}_${Date.now()}`;

  const order = await provider.createOrder({
    userId: session.userId,
    packId: pack.id,
    amountInPaise: pack.price,
    receipt,
  });

  await prisma.paymentOrder.create({
    data: {
      userId: session.userId,
      packId: pack.id,
      provider: order.provider,
      providerOrderId: order.providerOrderId,
      amountInPaise: order.amountInPaise,
      credits: totalCredits,
      status: PaymentOrderStatus.CREATED,
    },
  });

  return {
    provider: order.provider,
    orderId: order.providerOrderId,
    amountInPaise: order.amountInPaise,
    currency: order.currency,
    keyId: order.keyId,
    packName: pack.name,
  };
}

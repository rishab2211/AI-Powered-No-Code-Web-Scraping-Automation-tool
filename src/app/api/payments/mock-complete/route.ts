import crypto from "crypto";
import { getServerSession } from "@/lib/auth";
import { isMockPaymentsEnabled } from "@/lib/payments";
import { MockPaymentProvider, signMockWebhook } from "@/lib/payments/mock";
import { processVerifiedPaymentEvent } from "@/lib/payments/webhookProcessor";
import prisma from "@/lib/prisma";

export async function POST(req: Request) {
  if (!isMockPaymentsEnabled()) {
    return Response.json(
      { error: "Demo payments are disabled" },
      { status: 403 }
    );
  }

  const session = await getServerSession();
  if (!session?.userId) {
    return Response.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const body = (await req.json()) as { orderId?: string };
  if (!body.orderId) {
    return Response.json({ error: "orderId is required" }, { status: 400 });
  }

  const order = await prisma.paymentOrder.findFirst({
    where: {
      providerOrderId: body.orderId,
      userId: session.userId,
      provider: "mock",
    },
  });

  if (!order) {
    return Response.json({ error: "Order not found" }, { status: 404 });
  }

  const rawBody = JSON.stringify({
    eventId: `mock_evt_${crypto.randomUUID()}`,
    orderId: order.providerOrderId,
    paid: true,
  });
  const signature = signMockWebhook(rawBody);

  const mockProvider = new MockPaymentProvider();
  const verified = await mockProvider.verifyWebhook(
    rawBody,
    new Headers({ "x-mock-signature": signature })
  );
  const result = await processVerifiedPaymentEvent(verified);

  return Response.json({ success: true, ...result }, { status: 200 });
}

import { getProviderByName, isMockPaymentsEnabled } from "@/lib/payments";
import { processVerifiedPaymentEvent } from "@/lib/payments/webhookProcessor";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const rawBody = await req.text();

  const hasRazorpaySig = req.headers.has("x-razorpay-signature");
  const hasMockSig = req.headers.has("x-mock-signature");

  if (!hasRazorpaySig && !hasMockSig) {
    return Response.json(
      { error: "Missing webhook signature" },
      { status: 400 }
    );
  }

  if (hasMockSig && !isMockPaymentsEnabled()) {
    return Response.json(
      { error: "Mock payments are disabled" },
      { status: 403 }
    );
  }

  const provider = getProviderByName(hasRazorpaySig ? "razorpay" : "mock");

  try {
    const verifiedEvent = await provider.verifyWebhook(rawBody, req.headers);
    const result = await processVerifiedPaymentEvent(verifiedEvent);
    return Response.json({ received: true, ...result }, { status: 200 });
  } catch (err: any) {
    return Response.json(
      { error: err?.message || "Webhook verification failed" },
      { status: 400 }
    );
  }
}

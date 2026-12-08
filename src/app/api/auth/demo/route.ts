import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie, signToken } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { ensureDemoAccount } from "@/lib/demoAccount";

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip") ||
      "unknown";
    const rate = checkRateLimit(`demo:${ip}`, 10, 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many demo requests. Please try again later." },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const user = await ensureDemoAccount();

    const token = await signToken({
      userId: user.id,
      email: user.email,
      name: user.name,
    });
    await setSessionCookie(token);

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (err) {
    console.error("[DEMO LOGIN ERROR]", err);
    return NextResponse.json(
      { error: "Failed to start demo session" },
      { status: 500 }
    );
  }
}

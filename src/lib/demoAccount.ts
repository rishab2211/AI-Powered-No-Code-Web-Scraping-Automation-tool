import crypto from "crypto";
import prisma from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import { grantCredits } from "@/lib/credits";
import { DEMO_USER_EMAIL, getDemoDailyCreditCap } from "@/lib/demo";
import { WORKFLOW_TEMPLATES } from "@/lib/workflow/templates";
import { CreditTransactionType, WorkflowStatus } from "@prisma/client";

/**
 * Creates the shared demo user if needed, tops its balance back up to the cap
 * and restores deleted templates. Spending is limited by the rolling daily cap.
 */
export async function ensureDemoAccount() {
  const password = await hashPassword(crypto.randomBytes(32).toString("hex"));
  const user = await prisma.user.upsert({
    where: { email: DEMO_USER_EMAIL },
    create: { email: DEMO_USER_EMAIL, name: "Demo Explorer", password, isDemo: true },
    update: {},
  });
  if (!user.isDemo) {
    // Someone registered this address as a normal account; never log visitors into it.
    throw new Error("Demo email belongs to a non-demo account");
  }

  const cap = getDemoDailyCreditCap();
  await prisma.$transaction(async (tx) => {
    await tx.userBalance.createMany({
      data: { userId: user.id, credits: 0 },
      skipDuplicates: true,
    });
    // Lock the row so two logins cannot both top it up.
    const [balance] = await tx.$queryRaw<{ credits: number }[]>`
      SELECT credits FROM "UserBalance" WHERE "userId" = ${user.id} FOR UPDATE
    `;
    if (balance.credits < cap) {
      await grantCredits({
        userId: user.id,
        amount: cap - balance.credits,
        type: CreditTransactionType.SIGNUP_BONUS,
        description: "Demo account top-up",
        tx,
      });
    }
  });

  await prisma.workflow.createMany({
    data: WORKFLOW_TEMPLATES.map((tpl) => ({
      userId: user.id,
      name: tpl.name,
      description: tpl.description,
      status: WorkflowStatus.DRAFT,
      definition: tpl.definition,
    })),
    skipDuplicates: true,
  });

  return user;
}

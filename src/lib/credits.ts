import prisma from "@/lib/prisma";
import { CreditTransactionType, Prisma } from "@prisma/client";

/**
 * Credit & Refund Policy:
 * - Credits are debited atomically per-step immediately before a step executes.
 * - Parallel executions cannot overspend because `deductCredits` uses an atomic
 *   conditional UPDATE (`credits >= amount`) inside a database transaction and
 *   appends an immutable `CreditTransaction` ledger entry in the same transaction.
 * - Refund rule: Steps that have started executing are NOT refunded on failure
 *   (browser, network, and AI resources were already consumed). If a step fails
 *   due to insufficient credits, 0 credits are debited. Subsequent steps after a
 *   failure are never started and therefore never debited.
 */

export async function grantCredits(params: {
  userId: string;
  amount: number;
  type: CreditTransactionType;
  referenceId?: string;
  description?: string;
  tx?: Prisma.TransactionClient;
}): Promise<number> {
  const { userId, amount, type, referenceId, description, tx } = params;
  if (amount <= 0) {
    throw new Error("Credit grant amount must be positive");
  }

  const run = async (client: Prisma.TransactionClient) => {
    const updated = await client.userBalance.upsert({
      where: { userId },
      create: { userId, credits: amount },
      update: { credits: { increment: amount } },
    });

    await client.creditTransaction.create({
      data: {
        userId,
        amount,
        balanceAfter: updated.credits,
        type,
        referenceId,
        description,
      },
    });

    return updated.credits;
  };

  if (tx) {
    return run(tx);
  }
  return prisma.$transaction(run);
}

export async function deductCredits(params: {
  userId: string;
  amount: number;
  referenceId?: string;
  description?: string;
  /** Most credits that may be debited in any rolling 24 hours. */
  dailyCap?: number;
}): Promise<{ success: boolean; balanceAfter?: number; reason?: "balance" | "daily_cap" }> {
  const { userId, amount, referenceId, description, dailyCap } = params;
  if (amount < 0) {
    throw new Error("Credit deduction amount cannot be negative");
  }
  if (amount === 0) {
    return { success: true };
  }

  const run = async (tx: Prisma.TransactionClient) => {
    // This update locks the balance row until commit, which serialises
    // concurrent debits for one user and makes the cap check below reliable.
    const updated = await tx.userBalance.updateMany({
      where: {
        userId,
        credits: { gte: amount },
      },
      data: {
        credits: { decrement: amount },
      },
    });

    if (updated.count === 0) {
      return { success: false, reason: "balance" as const };
    }

    if (dailyCap !== undefined) {
      const spent = await tx.creditTransaction.aggregate({
        where: {
          userId,
          type: CreditTransactionType.EXECUTION_DEBIT,
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
        _sum: { amount: true },
      });
      if (Math.abs(spent._sum.amount ?? 0) + amount > dailyCap) {
        throw new DailyCapExceeded(); // rolls back the decrement
      }
    }

    const balance = await tx.userBalance.findUniqueOrThrow({
      where: { userId },
      select: { credits: true },
    });

    await tx.creditTransaction.create({
      data: {
        userId,
        amount: -amount,
        balanceAfter: balance.credits,
        type: CreditTransactionType.EXECUTION_DEBIT,
        referenceId,
        description,
      },
    });

    return { success: true, balanceAfter: balance.credits };
  };

  try {
    return await prisma.$transaction(run);
  } catch (err) {
    if (err instanceof DailyCapExceeded) {
      return { success: false, reason: "daily_cap" };
    }
    throw err;
  }
}

class DailyCapExceeded extends Error {}

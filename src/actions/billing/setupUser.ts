import prisma from "@/lib/prisma";
import { getServerSession } from "@/lib/auth";
import { grantCredits } from "@/lib/credits";
import { CreditTransactionType } from "@prisma/client";
import { redirect } from "next/navigation";

export async function SetupUser() {
    const session = await getServerSession();
    if (!session?.userId) {
        throw new Error("Unauthenticated");
    }
    const userId = session.userId;

    const balance = await prisma.userBalance.findUnique({
        where: { userId }
    });

    if (!balance) {
        await grantCredits({
            userId,
            amount: 250,
            type: CreditTransactionType.SIGNUP_BONUS,
            description: "Initial signup bonus",
        });
    }

    redirect("/");
}
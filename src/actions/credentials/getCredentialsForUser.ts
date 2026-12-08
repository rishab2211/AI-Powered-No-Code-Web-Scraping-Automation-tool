"use server";

import prisma from "@/lib/prisma";
import { getServerSession } from "@/lib/auth";

export const GetCredentialsForUser = async () => {
    try {
        const session = await getServerSession();
        if (!session?.userId) {
            return [];
        }
        const userId = session.userId;

        const credentials = await prisma.credential.findMany({
            where: { userId: userId },
            select: {
                id: true,
                name: true,
                createdAt: true,
            },
            orderBy: {
                name: "asc",
            },
        });
        return credentials;
    } catch (err: any) {
        console.error("Error fetching user credentials:", err.message);
        return [];
    }
};
"use server"

import { symmetricEncrypt } from "@/lib/encryption";
import prisma from "@/lib/prisma";
import { createCredentialSchema, createCredentialSchemaType } from "@/schema/credential"
import { getServerSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";

export const CreateCredential = async (form: createCredentialSchemaType) => {
    const { success, data } = await createCredentialSchema.safeParse(form);
    if (!success) {
        throw new Error("Invalid form data");
    }

    const session = await getServerSession();
    if (!session?.userId) {
        throw new Error("Unauthenticated");
    }
    const userId = session.userId;

    // The demo account is shared, so one visitor's key would be usable by others.
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { isDemo: true },
    });
    if (user?.isDemo) {
        throw new Error("Credentials are disabled for the demo account");
    }

    // Encrypt value
    const encryptedValue = symmetricEncrypt(data.value);
    
    const result = await prisma.credential.create({
        data: {
            userId,
            name: data.name,
            value: encryptedValue
        }
    });

    if(!result){
        throw new Error("Failed to create credentials")
    }

    revalidatePath("/credentials")
}
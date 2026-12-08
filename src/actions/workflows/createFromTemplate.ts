"use server";

import prisma from "@/lib/prisma";
import { getServerSession } from "@/lib/auth";
import { WorkflowStatus } from "@/app/types/Workflows";
import { WORKFLOW_TEMPLATES } from "@/lib/workflow/templates";
import { revalidatePath } from "next/cache";

export async function CreateWorkflowFromTemplate(templateId: string) {
  const session = await getServerSession();
  if (!session?.userId) {
    throw new Error("Unauthenticated");
  }

  const template = WORKFLOW_TEMPLATES.find((t) => t.id === templateId);
  if (!template) {
    throw new Error("Template not found");
  }

  const suffix = Math.floor(1000 + Math.random() * 9000);
  const existing = await prisma.workflow.findFirst({
    where: { userId: session.userId, name: template.name },
    select: { id: true },
  });

  const workflow = await prisma.workflow.create({
    data: {
      userId: session.userId,
      name: existing ? `${template.name} (${suffix})` : template.name,
      description: template.description,
      status: WorkflowStatus.DRAFT,
      definition: template.definition,
    },
  });

  revalidatePath("/workflows");
  return workflow.id;
}

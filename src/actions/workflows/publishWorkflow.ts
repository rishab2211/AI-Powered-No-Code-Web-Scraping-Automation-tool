"use server"
import { WorkflowStatus } from "@/app/types/Workflows";
import { CalculateWorkflowCost } from "@/lib/helper";
import prisma from "@/lib/prisma";
import { FlowToExecutionPlan } from "@/lib/workflow/FlowToExecutionPlan";
import { getServerSession } from "@/lib/auth";
import { parseWorkflowDefinition } from "@/schema/workflow";
import { CustomNode } from "@/app/types/appNode";
import { Edge } from "@xyflow/react";
import { revalidatePath } from "next/cache";

export async function PublishWorkflow({ id, flowDefinition }: { id: string, flowDefinition: string }) {
    const session = await getServerSession();

    if (!session?.userId) {
        throw new Error('unauthenticated');
    }
    const userId = session.userId;

    const workflow = await prisma.workflow.findUnique({
        where: {
            id,
            userId
        },
    });

    if (!workflow) {
        throw new Error("workflow not found");
    }

    if (workflow.status !== WorkflowStatus.DRAFT) {
        throw new Error("Workflow is already published");
    }

    const flow = parseWorkflowDefinition(flowDefinition);
    const result = FlowToExecutionPlan(flow.nodes as unknown as CustomNode[], flow.edges as unknown as Edge[]);

    if (result.error) {
        throw new Error("flow definition not valid");
    }

    if (!result.executionPlan) {
        throw new Error("no execution plan generated");
    }

    const creditCost = CalculateWorkflowCost(flow.nodes as unknown as CustomNode[]);

    await prisma.workflow.update({
        where: {
            id,
            userId
        },
        data: {
            definition: flowDefinition,
            executionPlan: JSON.stringify(result.executionPlan),
            creditCost,
            status: WorkflowStatus.PUBLISHED
        }
    });

    revalidatePath(`/workflow/editor/${id}`)
}
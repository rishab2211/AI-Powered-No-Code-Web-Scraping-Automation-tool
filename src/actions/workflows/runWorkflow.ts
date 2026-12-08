"use server"

import { CustomNode } from "@/app/types/appNode";
import { ExecutionPhaseStatus, WorkflowExecutionPlan, WorkflowExecutionStatus, WorkflowExecutionTrigger, WorkflowStatus } from "@/app/types/Workflows";
import prisma from "@/lib/prisma";
import { enqueueWorkflowExecution } from "@/lib/queue/boss";
import { FlowToExecutionPlan } from "@/lib/workflow/FlowToExecutionPlan";
import { TaskRegistry } from "@/lib/workflow/task/Registry";
import { getServerSession } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rateLimit";
import { parseWorkflowDefinition } from "@/schema/workflow";
import {
    assertDemoWorkflowTargetsAllowed,
    getDemoDailyCreditCap,
} from "@/lib/demo";
import { CreditTransactionType } from "@prisma/client";
import { Edge } from "@xyflow/react";
import { redirect } from "next/navigation";

export async function RunWorkflow(form: {
    workflowId: string;
    flowDefinition?: string;
}) {
    const session = await getServerSession();

    if (!session?.userId) {
        throw new Error("unauthenticated");
    }
    const userId = session.userId;

    const rate = checkRateLimit(`run:${userId}`, 10, 60 * 1000);
    if (!rate.allowed) {
        throw new Error(`Rate limit exceeded. Try again in ${rate.retryAfterSeconds}s.`);
    }




    const { workflowId, flowDefinition } = form;





    if (!workflowId) {
        throw new Error("Workflow ID is required");
    }

    const workflow = await prisma.workflow.findUnique({
        where: {
            userId,
            id: workflowId
        }
    });

    if (!workflow) {
        throw new Error("workflow not defined");
    }

    let executionPlan: WorkflowExecutionPlan;
    let workflowDefinition = flowDefinition;
    if (workflow.status === WorkflowStatus.PUBLISHED) {
        if (!workflow.executionPlan) {
            throw new Error("No execution plan found in the published workflow.");
        }

        executionPlan = JSON.parse(workflow.executionPlan);
        workflowDefinition = workflow.definition;
    } else {
        if (!flowDefinition) {
            throw new Error("flow definition is not defined");
        }

        const flow = parseWorkflowDefinition(flowDefinition);
        const result = FlowToExecutionPlan(flow.nodes as unknown as CustomNode[], flow.edges as unknown as Edge[]);

        if (result.error) {
            throw new Error("Flow definition not valid");
        }

        if (!result.executionPlan) {
            throw new Error("No execution plan generated")
        }

        executionPlan = result.executionPlan;

    }

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { isDemo: true },
    });

    if (user?.isDemo && workflowDefinition) {
        const parsedDef = parseWorkflowDefinition(workflowDefinition);
        assertDemoWorkflowTargetsAllowed(parsedDef);

        const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const spent = await prisma.creditTransaction.aggregate({
            where: {
                userId,
                type: CreditTransactionType.EXECUTION_DEBIT,
                createdAt: { gte: since },
            },
            _sum: { amount: true },
        });
        const spentToday = Math.abs(spent._sum.amount ?? 0);
        if (spentToday >= getDemoDailyCreditCap()) {
            throw new Error("Demo daily credit limit reached. Sign up for a free account to continue.");
        }
    }


    const execution = await prisma.workflowExecution.create({
        data: {
            workflowId,
            userId,
            status: WorkflowExecutionStatus.PENDING,
            startedAt: new Date(),
            trigger: WorkflowExecutionTrigger.MANUAL,
            definition : workflowDefinition,
            phases: {
                create: executionPlan.flatMap(phase => {
                    return phase.nodes.flatMap((node) => {
                        return {
                            userId,
                            status: ExecutionPhaseStatus.CREATED,
                            number: phase.phase,
                            node: JSON.stringify(node),
                            name: TaskRegistry[node.data.type].label
                        }
                    })
                })
            }

        },

        select: {
            id: true,
            phases: true,
        }
    })


    if (!execution) {
        throw new Error("Workflow execution not created");
    }

    await enqueueWorkflowExecution(execution.id);

    redirect(`/workflow/runs/${workflowId}/${execution.id}`)

}   
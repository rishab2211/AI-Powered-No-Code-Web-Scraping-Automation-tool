import prisma from "../prisma";
import { revalidatePath } from "next/cache";
import { ExecutionPhaseStatus, WorkflowExecutionStatus } from "@/app/types/Workflows";
import { deductCredits } from "@/lib/credits";
import { ExecutionPhase } from "@prisma/client";
import { CustomNode } from "@/app/types/appNode";
import { TaskRegistry } from "./task/Registry";
import { ExecutorRegistry } from "./executor/registry";
import { Environment, ExecutionEnvironment } from "@/app/types/executor";
import { TaskParamType } from "@/app/types/tasks";
import { Browser, Page } from "puppeteer";
import { Edge } from "@xyflow/react";
import { LogCollector } from "@/app/types/log";
import { createLogCollector } from "../log";
import { assertDemoTargetsAllowed, getDemoDailyCreditCap } from "@/lib/demo";

const STEP_TIMEOUT_MS = Number(process.env.STEP_TIMEOUT_MS || 60_000);
const RUN_TIMEOUT_MS = Number(process.env.RUN_TIMEOUT_MS || 5 * 60_000);

// Only pure/read-only steps may be retried on transient failure.
// Side-effecting steps (clicks, form fills, webhooks, AI calls, navigation) are never retried.
const SAFE_RETRY_TASKS = new Set<TaskParamType | string>([
    "PAGE_TO_HTML",
    "EXTRACT_TEXT_FROM_ELEMENT",
    "READ_PROPERTY_FROM_JSON",
    "ADD_PROPERTY_TO_JSON",
    "WAIT_FOR_ELEMENT",
    "SCROLL_TO_ELEMENT",
]);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    return Promise.race([
        promise,
        new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        }),
    ]).finally(() => clearTimeout(timer));
}

export async function ExecuteWorkflow(executionId: string, nextRunAt?: Date) {


    const execution = await prisma.workflowExecution.findUnique({
        where: { id: executionId },
        include: {
            workflow: true,
            user: { select: { isDemo: true } },
            phases: {
                orderBy: { number: "asc" },
            },
        },
    });




    if (!execution) {
        throw new Error("Execution not found");
    }

    const edges = JSON.parse(execution.workflow.definition).edges as Edge[]

    //  Setup execution environment

    const environment: Environment = {
        phases: {},
    }




    // Claim the run. Only one caller can move it out of PENDING, so a duplicate
    // or late job does nothing.
    const claimed = await intializeWorkflowExecution(executionId, execution.workflowId, nextRunAt);
    if (!claimed) {
        console.warn(`Execution ${executionId} is not PENDING, skipping`);
        return;
    }



    // initialize phases status
    await initializePhaseStatuses(execution);





    // credits to be consumed
    let creditsConsumed = 0;
    let executionFailed = false;
    const runDeadline = Date.now() + RUN_TIMEOUT_MS;
    try {
        for (const phase of execution.phases) {
            if (Date.now() > runDeadline) {
                console.error(`Workflow execution ${executionId} exceeded run timeout (${RUN_TIMEOUT_MS}ms)`);
                executionFailed = true;
                break;
            }
            // execute phase
            const phaseExecution = await executeWorkflowPhase(phase, environment, edges, execution.userId, execution.user.isDemo);

            creditsConsumed += phaseExecution.creditsConsumed;
            if (!phaseExecution.success) {
                executionFailed = true;
                break;
            }
        }
    } catch (err) {
        console.error("Unexpected error executing workflow:", err);
        executionFailed = true;
    } finally {
        // finalize execution (always runs so run never stays RUNNING)
        await finalizeWorkflowExecution(executionId, execution.workflowId, executionFailed, creditsConsumed)
            .catch((err) => console.error("Failed to finalize workflow execution:", err));

        // Clean up environment (always closes browser)
        await cleanupEnvironment(environment);
    }

    try {
        revalidatePath("/workflow/runs");
    } catch {
        // Ignored when running inside standalone worker process
    }
}



async function intializeWorkflowExecution(executionId: string, workflowId: string, nextRunAt?: Date) {

    const claim = await prisma.workflowExecution.updateMany({
        where: { id: executionId, status: WorkflowExecutionStatus.PENDING },
        data: {
            startedAt: new Date(),
            status: WorkflowExecutionStatus.RUNNING,
        }
    });
    if (claim.count === 0) return false;



    await prisma.workflow.update({
        where: {
            id: workflowId,
        },
        data: {
            lastRun: new Date(),
            lastRunStatus: WorkflowExecutionStatus.RUNNING,
            lastRunId: executionId,
            ...(nextRunAt && { nextRunAt }),
        },
    }).catch();

    return true;
}


async function initializePhaseStatuses(execution: any) {
    await prisma.executionPhase.updateMany({
        where: {
            id: {
                in: execution.phases.map((phase: any) => phase.id)
            }
        },
        data: {
            status: ExecutionPhaseStatus.PENDING,
        }
    })


}




async function finalizeWorkflowExecution(executionId: string, workflowId: string, executionFailed: boolean, creditsConsumed: number) {

    const finalStatus = executionFailed ? WorkflowExecutionStatus.FAILED : WorkflowExecutionStatus.COMPLETED;

    await prisma.workflowExecution.update({
        where: { id: executionId },
        data: {
            status: finalStatus,
            completedAt: new Date(),
            creditsConsumed
        }
    });


    await prisma.workflow.update({
        where: {
            id: workflowId,
            lastRunId: executionId
        },
        data: {
            lastRunStatus: finalStatus
        }
    }).catch();


}


async function executeWorkflowPhase(phase: ExecutionPhase, environment: Environment, edges: Edge[], userId: string, isDemo: boolean) {

    const logCollector = createLogCollector();

    const startedAt = new Date();

    const node = JSON.parse(phase.node) as CustomNode;
    setupEnvironmentForPhase(node, environment, edges);

    await prisma.executionPhase.update({
        where: {
            id: phase.id
        },
        data: {
            status: ExecutionPhaseStatus.RUNNING,
            startedAt,
            inputs: JSON.stringify(environment.phases[node.id].inputs)
        }
    });

    const creditsRequired = TaskRegistry[node.data.type].credits;

    // Checked here, after inputs are resolved, so it covers manual and scheduled
    // runs and URLs that arrive from another node.
    let targetAllowed = true;
    if (isDemo) {
        try {
            assertDemoTargetsAllowed(node.data.type, environment.phases[node.id].inputs);
        } catch (err: any) {
            logCollector.error(err.message);
            targetAllowed = false;
        }
    }

    // decrement user balance atomically with ledger entry
    const creditsSuccess = targetAllowed && await decrementCredits(
        userId, creditsRequired, phase.id, logCollector, isDemo ? getDemoDailyCreditCap() : undefined
    );
    const creditsConsumed = creditsSuccess ? creditsRequired : 0;

    let phaseSuccess = false;
    if (creditsSuccess) {
        // Execute phase 
        phaseSuccess = await executePhase(phase, node, environment, logCollector, userId, isDemo);
    }

    const outputs = environment.phases[node.id].outputs;

    await finalizePhase(phase.id, phaseSuccess, outputs, logCollector, creditsConsumed);

    return { success: phaseSuccess, creditsConsumed };
}


async function finalizePhase(phaseId: string, success: boolean, outputs: any, logCollector: LogCollector, creditsConsumed: number) {

    const finalStatus = success ? ExecutionPhaseStatus.COMPLETED : ExecutionPhaseStatus.FAILED;

    await prisma.executionPhase.update({
        where: {
            id: phaseId
        },
        data: {
            status: finalStatus,
            completedAt: new Date(),
            outputs: JSON.stringify(outputs),
            creditCost: creditsConsumed,
            logs: {
                createMany: {
                    data: logCollector.getAll().map(log => ({
                        message: log.message,
                        timestamp: log.timestamp,
                        logLevel: log.level,

                    }))
                }
            }

        }
    })
}


async function executePhase(phase: ExecutionPhase, node: CustomNode, environment: Environment, logCollector: LogCollector, userId: string, isDemo: boolean): Promise<boolean> {

    const runFn = ExecutorRegistry[node.data.type];
    if (!runFn) {
        return false;
    }

    const executionEnvironment: ExecutionEnvironment<any> = createExecutionEnvironment(node, environment, logCollector, userId, isDemo);
    const maxAttempts = SAFE_RETRY_TASKS.has(node.data.type) ? 3 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const ok = await withTimeout(
                runFn(executionEnvironment),
                STEP_TIMEOUT_MS,
                `Step ${node.data.type}`
            );
            if (ok || attempt === maxAttempts) {
                return ok;
            }
        } catch (err: any) {
            logCollector.error(err?.message || "Step execution failed");
            if (attempt === maxAttempts) {
                return false;
            }
        }
        const backoffMs = 500 * Math.pow(2, attempt - 1);
        logCollector.info(`Retrying safe step ${node.data.type} (attempt ${attempt + 1}/${maxAttempts}) after ${backoffMs}ms`);
        await new Promise((r) => setTimeout(r, backoffMs));
    }

    return false;
}


async function setupEnvironmentForPhase(node: CustomNode, environment: Environment, edges: Edge[]) {

    environment.phases[node.id] = { inputs: {}, outputs: {} };

    const inputs = TaskRegistry[node.data.type].inputs;

    for (const input of inputs) {

        if (input.type === TaskParamType.BROWSER_INSTANCE) { continue }
        const inputValue = node.data.inputs[input.name];

        if (inputValue) {
            environment.phases[node.id].inputs[input.name] = inputValue;
            continue;
        }

        // Get input value from outputs in the environment
        const connectedEdge = edges.find(edge => edge.target === node.id && edge.targetHandle === input.name);

        if (!connectedEdge) {
            console.error("Missing edge for input", input.name, "node.id : ", node.id);
            continue;
        }

        const outputValue = environment.phases[connectedEdge.source].outputs[connectedEdge.sourceHandle!];

        environment.phases[node.id].inputs[input.name] = outputValue;


    }

}

function createExecutionEnvironment(node: CustomNode, environment: Environment, logCollector: LogCollector, userId: string, isDemo: boolean) {
    return ({
        getInput: (name: string) => environment.phases[node.id]?.inputs[name],
        setOutput: (name: string, value: string) => {
            environment.phases[node.id].outputs[name] = value;
        },
        getBrowser: () => environment.browser,
        setBrowser: (browser: Browser) => (environment.browser = browser),
        getPage: () => environment.page,
        setPage: (page: Page) => (environment.page = page),

        userId,
        isDemo,
        log: logCollector
    })
}



async function cleanupEnvironment(environment: Environment) {
    if (environment.browser) {
        await environment.browser.close()
            .catch((err) => console.error("Cannot close browser, reason:", err));
    }
}


async function decrementCredits(userId: string, amount: number, phaseId: string, logCollector: LogCollector, dailyCap?: number) {
    try {
        const res = await deductCredits({
            userId,
            amount,
            referenceId: phaseId,
            description: `Execution phase ${phaseId}`,
            dailyCap,
        });
        if (!res.success) {
            logCollector.error(res.reason === "daily_cap" ? "demo daily credit limit reached" : "insufficient balance");
        }
        return res.success;
    } catch (err: any) {
        console.error("could not deduct credits, reason : ", err.message);
        logCollector.error("insufficient balance");
        return false;
    }
}
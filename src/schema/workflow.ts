
import { z } from "zod";
import { TaskType } from "@/app/types/tasks";

export const createWorkflowSchema = z.object({
    name: z.string().min(1,{message:"Name is required"}).max(50, { message: "The name should not exceed more than 50 characters" }),
    description: z.string().max(100, { message: "Maximum 100 characters are allowed" }).optional()
})

export type createWorkflowSchemaType = z.infer<typeof createWorkflowSchema>;

export const duplicateWorkflowSchema = createWorkflowSchema.extend({
    workflowId : z.string(),
})

export type duplicateWorkflowSchemaType = z.infer<typeof duplicateWorkflowSchema>;

export const workflowNodeSchema = z.object({
    id: z.string().min(1),
    type: z.string().optional(),
    position: z.object({ x: z.number(), y: z.number() }).optional(),
    data: z.object({
        type: z.nativeEnum(TaskType),
        inputs: z.record(z.string(), z.string()).default({}),
    }).passthrough(),
}).passthrough();

export const workflowEdgeSchema = z.object({
    id: z.string().optional(),
    source: z.string().min(1),
    target: z.string().min(1),
    sourceHandle: z.string().nullish(),
    targetHandle: z.string().nullish(),
}).passthrough();

export const workflowDefinitionSchema = z.object({
    nodes: z.array(workflowNodeSchema),
    edges: z.array(workflowEdgeSchema),
}).passthrough();

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;

export function parseWorkflowDefinition(raw: string): WorkflowDefinition {
    let parsedJson: unknown;
    try {
        parsedJson = JSON.parse(raw);
    } catch {
        throw new Error("Invalid workflow definition JSON");
    }

    const result = workflowDefinitionSchema.safeParse(parsedJson);
    if (!result.success) {
        throw new Error("Invalid workflow definition structure");
    }
    return result.data;
}
import { CustomNode, CustomNodeMissingInputs } from "@/app/types/appNode";
import {
  WorkflowExecutionPlan,
  WorkflowExecutionPlanPhase,
} from "@/app/types/Workflows";
import { Edge } from "@xyflow/react";
import { TaskRegistry } from "./task/Registry";

export enum FlowToExecutionPlanValidationError {
  "NO_ENTRY_POINT",
  "INVALID_INPUTS",
  "CYCLE_DETECTED",
}

type FlowToExecutionPlanResult = {
  executionPlan?: WorkflowExecutionPlan;
  error?: {
    type: FlowToExecutionPlanValidationError;
    invalidElements?: CustomNodeMissingInputs[];
  };
};

export function FlowToExecutionPlan(
  nodes: CustomNode[],
  edges: Edge[]
): FlowToExecutionPlanResult {
  const entryPoint = nodes.find(
    (node) => TaskRegistry[node.data.type]?.isEntryPoint
  );

  if (!entryPoint) {
    return {
      error: {
        type: FlowToExecutionPlanValidationError.NO_ENTRY_POINT,
      },
    };
  }

  const nodeMap = new Map<string, CustomNode>();
  const inDegree = new Map<string, number>();
  const adj = new Map<string, Set<string>>();

  for (const node of nodes) {
    nodeMap.set(node.id, node);
    inDegree.set(node.id, 0);
    adj.set(node.id, new Set());
  }

  for (const edge of edges) {
    if (!nodeMap.has(edge.source) || !nodeMap.has(edge.target)) {
      continue;
    }
    // Self-loop is a cycle
    if (edge.source === edge.target) {
      return {
        error: {
          type: FlowToExecutionPlanValidationError.CYCLE_DETECTED,
        },
      };
    }
    const neighbors = adj.get(edge.source)!;
    if (!neighbors.has(edge.target)) {
      neighbors.add(edge.target);
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    }
  }

  // Kahn's topological sort grouped into execution phases
  const executionPlan: WorkflowExecutionPlan = [];
  const planned = new Set<string>();
  const inputsWithErrors: CustomNodeMissingInputs[] = [];

  let currentWave: CustomNode[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.id) ?? 0) === 0) {
      currentWave.push(node);
    }
  }

  // Ensure entryPoint is processed in phase 1 if it has in-degree 0
  if ((inDegree.get(entryPoint.id) ?? 0) > 0) {
    // Entry point cannot depend on downstream nodes in a cycle or pre-entry
    // If there's a cycle involving entryPoint, Kahn's will catch it below
  }

  let phaseNumber = 1;
  while (currentWave.length > 0) {
    // Put entryPoint first in wave if present
    currentWave.sort((a, b) =>
      a.id === entryPoint.id ? -1 : b.id === entryPoint.id ? 1 : 0
    );

    const phase: WorkflowExecutionPlanPhase = {
      phase: phaseNumber,
      nodes: currentWave,
    };

    for (const node of currentWave) {
      const invalidInputs = getInvalidInputs(node, edges, planned);
      if (invalidInputs.length > 0) {
        inputsWithErrors.push({
          nodeId: node.id,
          inputs: invalidInputs,
        });
      }
      planned.add(node.id);
    }

    executionPlan.push(phase);

    const nextWave: CustomNode[] = [];
    for (const node of currentWave) {
      for (const neighborId of adj.get(node.id) ?? []) {
        const nextDeg = (inDegree.get(neighborId) ?? 0) - 1;
        inDegree.set(neighborId, nextDeg);
        if (nextDeg === 0) {
          const neighborNode = nodeMap.get(neighborId);
          if (neighborNode) {
            nextWave.push(neighborNode);
          }
        }
      }
    }

    currentWave = nextWave;
    phaseNumber += 1;
  }

  // If not all nodes were visited, the graph contains a cycle
  if (planned.size < nodes.length) {
    return {
      error: {
        type: FlowToExecutionPlanValidationError.CYCLE_DETECTED,
      },
    };
  }

  if (inputsWithErrors.length > 0) {
    return {
      error: {
        type: FlowToExecutionPlanValidationError.INVALID_INPUTS,
        invalidElements: inputsWithErrors,
      },
    };
  }

  return { executionPlan };
}

function getInvalidInputs(
  node: CustomNode,
  edges: Edge[],
  planned: Set<string>
) {
  const invalidInputs: string[] = [];
  const inputs = TaskRegistry[node.data.type].inputs;
  for (const input of inputs) {
    const inputValue = node.data.inputs[input.name];
    const inputValueProvided = inputValue?.length > 0;

    if (inputValueProvided) {
      continue;
    }

    const incomingEdges = edges.filter((edge) => edge.target === node.id);
    const inputLinkedToOutput = incomingEdges.find(
      (edge) => edge.targetHandle === input.name
    );

    const requiredInputProvidedByVisitedOutput =
      input.required &&
      inputLinkedToOutput &&
      planned.has(inputLinkedToOutput.source);

    if (requiredInputProvidedByVisitedOutput) {
      continue;
    } else if (!input.required) {
      if (!inputLinkedToOutput) {
        continue;
      }
      if (inputLinkedToOutput && planned.has(inputLinkedToOutput.source)) {
        continue;
      }
    }

    invalidInputs.push(input.name);
  }
  return invalidInputs;
}

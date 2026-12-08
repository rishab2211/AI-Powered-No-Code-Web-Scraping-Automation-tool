import { describe, it, expect } from "vitest";
import {
  isDemoTargetAllowed,
  assertDemoWorkflowTargetsAllowed,
} from "@/lib/demo";
import { WORKFLOW_TEMPLATES } from "@/lib/workflow/templates";
import { parseWorkflowDefinition } from "@/schema/workflow";
import { FlowToExecutionPlan } from "@/lib/workflow/FlowToExecutionPlan";
import { CustomNode } from "@/app/types/appNode";
import { Edge } from "@xyflow/react";

describe("Phase 4: Demo allowlist & starter templates", () => {
  it("allows only configured demo target domains", () => {
    expect(isDemoTargetAllowed("https://books.toscrape.com/index.html")).toBe(
      true
    );
    expect(isDemoTargetAllowed("https://quotes.toscrape.com")).toBe(true);
    expect(isDemoTargetAllowed("https://evil.example.org")).toBe(false);
    expect(isDemoTargetAllowed("not-a-url")).toBe(false);
  });

  it("blocks demo workflows targeting disallowed domains", () => {
    const def = parseWorkflowDefinition(
      JSON.stringify({
        nodes: [
          {
            id: "1",
            data: {
              type: "LAUNCH_BROWSER",
              inputs: { "Website URL": "https://stripe.com" },
            },
          },
        ],
        edges: [],
      })
    );
    expect(() => assertDemoWorkflowTargetsAllowed(def)).toThrow(
      /allowed domains/
    );
  });

  it("all 3 starter templates parse and produce valid execution plans", () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(3);
    for (const tpl of WORKFLOW_TEMPLATES) {
      const def = parseWorkflowDefinition(tpl.definition);
      const plan = FlowToExecutionPlan(
        def.nodes as unknown as CustomNode[],
        def.edges as unknown as Edge[]
      );
      expect(plan.error).toBeUndefined();
      expect(plan.executionPlan?.length).toBeGreaterThanOrEqual(3);
    }
  });
});

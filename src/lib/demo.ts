import { WorkflowDefinition } from "@/schema/workflow";
import { TaskType } from "@/app/types/tasks";

export const DEMO_USER_EMAIL = "demo@flowcraft.dev";

export function getDemoDailyCreditCap(): number {
  return Number(process.env.DEMO_DAILY_CREDIT_CAP || 200);
}

export function getDemoAllowedDomains(): string[] {
  const raw =
    process.env.DEMO_ALLOWED_DOMAINS ||
    "books.toscrape.com,quotes.toscrape.com,example.com";
  return raw
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

export function isDemoTargetAllowed(rawUrl: string): boolean {
  try {
    const { hostname } = new URL(rawUrl);
    const host = hostname.toLowerCase();
    return getDemoAllowedDomains().some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

const URL_INPUT_BY_TASK: Partial<Record<TaskType, string>> = {
  [TaskType.LAUNCH_BROWSER]: "Website URL",
  [TaskType.NAVIGATE_TO_URL]: "URL",
  [TaskType.DELIVER_VIA_WEBHOOK]: "Target URL",
};

export function assertDemoTargetsAllowed(
  type: TaskType,
  inputs: Record<string, string>
): void {
  const inputName = URL_INPUT_BY_TASK[type];
  const url = inputName ? inputs[inputName] : undefined;
  if (url && !isDemoTargetAllowed(url)) {
    throw new Error(
      `Demo accounts can only use allowed domains (${getDemoAllowedDomains().join(", ")})`
    );
  }
}

export function assertDemoWorkflowTargetsAllowed(
  definition: WorkflowDefinition
): void {
  for (const node of definition.nodes) {
    assertDemoTargetsAllowed(node.data.type, node.data.inputs);
  }
}

import { ExecutionEnvironment } from "@/app/types/executor";
import { DeliverViaWebhook } from "../task/DeliverViaWebhook";
import { safeFetch } from "@/lib/ssrf";

export function normalizeWebhookBody(body: string): string {
  try {
    JSON.parse(body);
    return body;
  } catch {
    return JSON.stringify(body);
  }
}

export async function DeliverViaWebhookExecutor(
  environment: ExecutionEnvironment<typeof DeliverViaWebhook>
): Promise<boolean> {
  try {
    const targetUrl = environment.getInput("Target URL");
    if (!targetUrl) {
      environment.log.error("input->target URL not defined");
      return false;
    }

    const body = environment.getInput("Body");
    if (!body) {
      environment.log.error("input->body not defined");
      return false;
    }

    const response = await safeFetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: normalizeWebhookBody(body),
    });

    if (!response.ok) {
      environment.log.error(
        `Error occured with status code : ${response.status}`
      );
      return false;
    }

    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText);
      environment.log.info(JSON.stringify(parsed, null, 4));
    } catch {
      environment.log.info(rawText || `Webhook responded with ${response.status}`);
    }

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

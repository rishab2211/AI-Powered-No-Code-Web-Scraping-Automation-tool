import { isValidSecret } from "@/lib/apiAuth";
import { claimAndEnqueueDueWorkflows } from "@/worker/scheduler";

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const secret = authHeader.split(" ")[1];
  if (!isValidSecret(secret)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workflowsToRun = await claimAndEnqueueDueWorkflows();
  return Response.json({ workflowsToRun }, { status: 200 });
}

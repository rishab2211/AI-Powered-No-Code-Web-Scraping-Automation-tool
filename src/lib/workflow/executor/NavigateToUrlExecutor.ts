import { ExecutionEnvironment } from "@/app/types/executor";
import { NavigateToUrlTask } from "../task/NavigateToUrlTask";
import { validateExternalUrl } from "@/lib/ssrf";

export async function NavigateToUrlExecutor(
  environment: ExecutionEnvironment<typeof NavigateToUrlTask>
): Promise<boolean> {
  try {
    const url = environment.getInput("URL");
    if (!url) {
      environment.log.error("input->url name not found");
      return false;
    }

    await validateExternalUrl(url);

    const page = environment.getPage();
    if (!page) {
      environment.log.error("Browser page not initialized");
      return false;
    }

    await page.goto(url);

    environment.log.info(`Visited URL: ${url}`);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

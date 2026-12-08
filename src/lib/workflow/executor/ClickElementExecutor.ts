import { ExecutionEnvironment } from "@/app/types/executor";
import { ClickElementTask } from "../task/ClickElement";

export async function ClickElementExecutor(
  environment: ExecutionEnvironment<typeof ClickElementTask>
): Promise<boolean> {
  try {
    const selector = environment.getInput("Selector");
    if (!selector) {
      environment.log.error("input->selector not found");
      return false;
    }

    const page = environment.getPage();
    if (!page) {
      environment.log.error("Browser page not initialized");
      return false;
    }

    await page.click(selector);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

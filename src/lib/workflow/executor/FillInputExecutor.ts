import { ExecutionEnvironment } from "@/app/types/executor";
import { FillInputTask } from "../task/FillInput";

export async function FillInputExecutor(
  environment: ExecutionEnvironment<typeof FillInputTask>
): Promise<boolean> {
  try {
    const selector = environment.getInput("Selector");
    if (!selector) {
      environment.log.error("input->selector not found");
      return false;
    }

    const value = environment.getInput("Value");
    if (!value) {
      environment.log.error("input->value not found");
      return false;
    }

    const page = environment.getPage();
    if (!page) {
      environment.log.error("Browser page not initialized");
      return false;
    }

    await page.type(selector, value);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

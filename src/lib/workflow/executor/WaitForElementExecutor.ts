import { ExecutionEnvironment } from "@/app/types/executor";
import { WaitForElementTask } from "../task/WaitForElementTask";

export async function WaitForElementExecutor(
  environment: ExecutionEnvironment<typeof WaitForElementTask>
): Promise<boolean> {
  try {
    const selector = environment.getInput("Selector");
    if (!selector) {
      environment.log.error("input->selector not found");
      return false;
    }

    const visibility = environment.getInput("Visibility");
    if (!visibility) {
      environment.log.error("input->visibility not defined");
      return false;
    }

    const page = environment.getPage();
    if (!page) {
      environment.log.error("Browser page not initialized");
      return false;
    }

    await page.waitForSelector(selector, {
      visible: visibility === "visible",
      hidden: visibility === "hidden",
    });

    environment.log.info(`Element ${selector} became ${visibility}`);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

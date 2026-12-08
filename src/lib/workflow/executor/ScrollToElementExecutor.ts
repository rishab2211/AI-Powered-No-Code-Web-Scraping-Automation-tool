import { ExecutionEnvironment } from "@/app/types/executor";
import { ScrollToElementTask } from "../task/ScrollToElementTask";

export async function ScrollToElementExecutor(
  environment: ExecutionEnvironment<typeof ScrollToElementTask>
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

    await page.evaluate((sel) => {
      const element = document.querySelector(sel);
      if (!element) {
        throw new Error("Element not found");
      }
      const top = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo({ top });
    }, selector);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

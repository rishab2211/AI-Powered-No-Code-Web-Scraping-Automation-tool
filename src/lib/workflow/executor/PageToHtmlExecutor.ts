import { ExecutionEnvironment } from "@/app/types/executor";
import { PageToHtmlTask } from "../task/PageToHtml";

export async function PageToHtmlExecutor(
  environment: ExecutionEnvironment<typeof PageToHtmlTask>
): Promise<boolean> {
  try {
    const page = environment.getPage();
    if (!page) {
      environment.log.error("Browser page not initialized");
      return false;
    }

    const html = await page.content();
    if (html) {
      environment.log.info("Got HTML from the page successfully!");
    }

    environment.setOutput("HTML", html);

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

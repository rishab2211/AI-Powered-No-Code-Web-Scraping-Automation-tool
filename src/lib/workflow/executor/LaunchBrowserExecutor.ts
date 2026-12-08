import { ExecutionEnvironment } from "@/app/types/executor";
import puppeteer from "puppeteer";
import { LaunchBrowserTask } from "../task/LaunchBrowserTask";
import { validateExternalUrl } from "@/lib/ssrf";
import { isDemoTargetAllowed } from "@/lib/demo";

export async function LaunchBrowserExecutor(
  environment: ExecutionEnvironment<typeof LaunchBrowserTask>
): Promise<boolean> {
  try {
    const websiteUrl = environment.getInput("Website URL");
    if (!websiteUrl) {
      environment.log.error("input->websiteUrl not found");
      return false;
    }

    await validateExternalUrl(websiteUrl);

    // Chromium sandbox is enabled by default. In unprivileged containers without
    // user namespaces, set PUPPETEER_NO_SANDBOX=true and isolate the container.
    const args = ["--disable-dev-shm-usage", "--disable-gpu"];
    if (process.env.PUPPETEER_NO_SANDBOX === "true") {
      args.push("--no-sandbox", "--disable-setuid-sandbox");
    }

    const browser = await puppeteer.launch({
      headless: process.env.PUPPETEER_HEADLESS !== "false",
      args,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    });
    environment.setBrowser(browser);

    environment.log.info("Browser started successfully!");
    const page = await browser.newPage();

    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const reqUrl = request.url();
      if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
        await request.continue().catch(() => {});
        return;
      }
      try {
        if (
          environment.isDemo &&
          request.isNavigationRequest() &&
          !isDemoTargetAllowed(reqUrl)
        ) {
          throw new Error("Demo accounts cannot leave the allowed domains");
        }
        await validateExternalUrl(reqUrl);
        await request.continue().catch(() => {});
      } catch (err: any) {
        environment.log.error(`Blocked request to ${reqUrl}: ${err.message}`);
        await request.abort("blockedbyclient").catch(() => {});
      }
    });

    await page.goto(websiteUrl);

    environment.setPage(page);
    environment.log.info(`Opened page at ${websiteUrl}`);

    await page.waitForNetworkIdle({ timeout: 5000 }).catch(() => {});

    return true;
  } catch (err: any) {
    environment.log.error(err.message);
    return false;
  }
}

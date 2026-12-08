import { test, expect } from "@playwright/test";

test("sign up, load template, run, and see execution view", async ({ page }) => {
  const uniqueEmail = `e2e_${Date.now()}@example.com`;

  // 1. Sign up
  await page.goto("/sign-up");
  await page.getByLabel("Name").fill("E2E Tester");
  await page.getByLabel("Email").fill(uniqueEmail);
  await page.getByLabel("Password").fill("TestPassword123!");
  await page.getByRole("button", { name: /create account/i }).click();

  await expect(page).toHaveURL(/\/(dashboard|workflows)/, { timeout: 15_000 });

  // 2. Navigate to /workflows and load a starter template
  await page.goto("/workflows");
  await expect(page.getByText("Starter Templates")).toBeVisible();
  await page.getByRole("button", { name: "Use Template" }).first().click();

  await expect(page).toHaveURL(/\/workflow\/editor\//, { timeout: 15_000 });

  // 3. Execute workflow from the editor
  await page.getByRole("button", { name: /execute/i }).click();

  // 4. Verify navigation to the execution runs page and result/status visibility
  await expect(page).toHaveURL(/\/workflow\/runs\//, { timeout: 15_000 });
  await expect(page.getByText(/PENDING|RUNNING|COMPLETED/i)).toBeVisible({
    timeout: 15_000,
  });
});

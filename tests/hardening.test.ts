import { readFileSync } from "fs";
import { describe, it, expect, afterEach, vi } from "vitest";
import { validateEnv, getJwtSecret } from "@/lib/env";
import { assertDemoTargetsAllowed } from "@/lib/demo";
import { TaskType } from "@/app/types/tasks";

describe("secrets", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rejects an unedited .env.example", () => {
    for (const line of readFileSync(".env.example", "utf8").split("\n")) {
      const match = line.match(/^(\w+)="(.*)"$/);
      if (match) vi.stubEnv(match[1], match[2]);
    }
    expect(() => validateEnv()).toThrow(/JWT_SECRET/);
  });

  it("rejects a published placeholder even though it is long enough", () => {
    vi.stubEnv("JWT_SECRET", "replace-with-a-random-32-plus-character-jwt-secret");
    expect(() => getJwtSecret()).toThrow();
  });
});

describe("demo limits", () => {
  it("checks resolved inputs, including URLs fed in from another node", () => {
    expect(() =>
      assertDemoTargetsAllowed(TaskType.NAVIGATE_TO_URL, { URL: "https://evil.test" })
    ).toThrow(/Demo accounts/);
    expect(() =>
      assertDemoTargetsAllowed(TaskType.NAVIGATE_TO_URL, { URL: "https://books.toscrape.com/x" })
    ).not.toThrow();
  });
});

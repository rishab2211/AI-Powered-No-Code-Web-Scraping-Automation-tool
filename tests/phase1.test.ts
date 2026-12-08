import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { getJwtSecret, validateEnv } from "@/lib/env";
import { isBlockedIp, validateExternalUrl, safeFetch } from "@/lib/ssrf";
import { checkRateLimit, resetRateLimitStore } from "@/lib/rateLimit";
import { parseWorkflowDefinition } from "@/schema/workflow";
import { createCredentialSchema } from "@/schema/credential";
import { WaitForElementExecutor } from "@/lib/workflow/executor/WaitForElementExecutor";
import {
  DeliverViaWebhookExecutor,
  normalizeWebhookBody,
} from "@/lib/workflow/executor/DeliverViaWebhookExecutor";
import { TaskType } from "@/app/types/tasks";

describe("Phase 1: Environment validation", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("throws when JWT_SECRET is missing or too short (no fallback)", () => {
    delete process.env.JWT_SECRET;
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);

    process.env.JWT_SECRET = "short";
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it("returns encoded secret when JWT_SECRET is valid", () => {
    process.env.JWT_SECRET = "a".repeat(32);
    const secret = getJwtSecret();
    expect(secret).toBeInstanceOf(Uint8Array);
    expect(secret.length).toBe(32);
  });

  it("validateEnv throws on missing required variables", () => {
    delete process.env.DATABASE_URL;
    delete process.env.JWT_SECRET;
    expect(() => validateEnv()).toThrow(/Invalid environment variables/);
  });
});

describe("Phase 1: SSRF protection", () => {
  it("blocks private, loopback, link-local, and metadata IPs", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.1")).toBe(true);
    expect(isBlockedIp("172.16.0.1")).toBe(true);
    expect(isBlockedIp("192.168.1.1")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("0.0.0.0")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIp("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("fd00:ec2::254")).toBe(true);
  });

  it("allows public IPs", () => {
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("1.1.1.1")).toBe(false);
    expect(isBlockedIp("93.184.216.34")).toBe(false);
  });

  it("blocks localhost, metadata hostnames, and non-http protocols", async () => {
    await expect(validateExternalUrl("http://localhost:3000")).rejects.toThrow();
    await expect(
      validateExternalUrl("http://169.254.169.254/latest/meta-data")
    ).rejects.toThrow();
    await expect(
      validateExternalUrl("http://metadata.google.internal")
    ).rejects.toThrow();
    await expect(validateExternalUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(validateExternalUrl("ftp://example.com")).rejects.toThrow();
  });

  it("allows valid public IP URLs", async () => {
    const parsed = await validateExternalUrl("https://93.184.216.34/test");
    expect(parsed.hostname).toBe("93.184.216.34");
  });

  it("blocks redirects to private/metadata addresses in safeFetch", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data" },
        })
      );

    await expect(
      safeFetch("https://93.184.216.34/redirect")
    ).rejects.toThrow(/Blocked/);

    fetchSpy.mockRestore();
  });
});

describe("Phase 1: Rate limiting", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("allows up to limit and blocks subsequent requests", () => {
    expect(checkRateLimit("login:1.2.3.4", 2, 60000).allowed).toBe(true);
    expect(checkRateLimit("login:1.2.3.4", 2, 60000).allowed).toBe(true);
    const blocked = checkRateLimit("login:1.2.3.4", 2, 60000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });
});

describe("Phase 1: Schemas", () => {
  it("accepts credentials longer than 50 chars", () => {
    const res = createCredentialSchema.safeParse({
      name: "GEMINI_KEY",
      value: "AIzaSy" + "x".repeat(100),
    });
    expect(res.success).toBe(true);
  });

  it("validates workflow definitions with Zod", () => {
    const valid = parseWorkflowDefinition(
      JSON.stringify({
        nodes: [
          {
            id: "node-1",
            data: { type: TaskType.LAUNCH_BROWSER, inputs: {} },
          },
        ],
        edges: [],
      })
    );
    expect(valid.nodes).toHaveLength(1);

    expect(() => parseWorkflowDefinition("not-json")).toThrow();
    expect(() =>
      parseWorkflowDefinition(
        JSON.stringify({ nodes: [{ id: "1", data: { type: "FAKE" } }], edges: [] })
      )
    ).toThrow();
  });
});

describe("Phase 1: Executor fixes", () => {
  it("WaitForElementExecutor returns false on missing inputs and checks 'visible'", async () => {
    const logs: string[] = [];
    const waitForSelector = vi.fn().mockResolvedValue(undefined);
    const baseEnv = {
      getInput: (name: string): string =>
        name === "Selector" ? "" : "visible",
      setOutput: vi.fn(),
      getBrowser: vi.fn(),
      setBrowser: vi.fn(),
      getPage: () => ({ waitForSelector } as any),
      setPage: vi.fn(),
      userId: "user-1",
      log: {
        info: (m: string) => logs.push(m),
        error: (m: string) => logs.push(m),
        getAll: () => [],
      },
    };

    expect(await WaitForElementExecutor(baseEnv as any)).toBe(false);
    expect(waitForSelector).not.toHaveBeenCalled();

    baseEnv.getInput = (name: string) =>
      name === "Selector" ? "#btn" : "visible";
    expect(await WaitForElementExecutor(baseEnv as any)).toBe(true);
    expect(waitForSelector).toHaveBeenCalledWith("#btn", {
      visible: true,
      hidden: false,
    });
  });

  it("DeliverViaWebhookExecutor avoids double-stringify and accepts any 2xx + non-JSON", async () => {
    expect(normalizeWebhookBody('{"hello":"world"}')).toBe('{"hello":"world"}');
    expect(normalizeWebhookBody("plain text")).toBe('"plain text"');

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("Accepted", { status: 202 }));

    const logs: string[] = [];
    const env = {
      getInput: (name: string) =>
        name === "Target URL"
          ? "https://93.184.216.34/hook"
          : '{"ok":true}',
      setOutput: vi.fn(),
      getBrowser: vi.fn(),
      setBrowser: vi.fn(),
      getPage: vi.fn(),
      setPage: vi.fn(),
      userId: "user-1",
      log: {
        info: (m: string) => logs.push(m),
        error: (m: string) => logs.push(m),
        getAll: () => [],
      },
    };

    const ok = await DeliverViaWebhookExecutor(env as any);
    expect(ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://93.184.216.34/hook",
      expect.objectContaining({ body: '{"ok":true}' })
    );
    expect(logs).toContain("Accepted");

    fetchSpy.mockRestore();
  });
});

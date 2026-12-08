import dns from "dns/promises";
import net from "net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "100.100.100.200", // Alibaba Cloud metadata
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".").map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

function inCidr4(ip: string, base: string, maskBits: number): boolean {
  const ipInt = ipv4ToInt(ip);
  const baseInt = ipv4ToInt(base);
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isBlockedIp(mapped);
    }
    // Hex form e.g. ::ffff:7f00:0001
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIp(ipv4);
      }
    }
  }

  if (net.isIPv4(normalized)) {
    return (
      inCidr4(normalized, "0.0.0.0", 8) || // "This" network
      inCidr4(normalized, "10.0.0.0", 8) || // Private RFC 1918
      inCidr4(normalized, "100.64.0.0", 10) || // CGNAT / Shared Address Space
      inCidr4(normalized, "127.0.0.0", 8) || // Loopback
      inCidr4(normalized, "169.254.0.0", 16) || // Link-local & Cloud Metadata
      inCidr4(normalized, "172.16.0.0", 12) || // Private RFC 1918
      inCidr4(normalized, "192.0.0.0", 24) || // IETF Protocol Assignments
      inCidr4(normalized, "192.0.2.0", 24) || // TEST-NET-1
      inCidr4(normalized, "192.168.0.0", 16) || // Private RFC 1918
      inCidr4(normalized, "198.18.0.0", 15) || // Benchmarking
      inCidr4(normalized, "198.51.100.0", 24) || // TEST-NET-2
      inCidr4(normalized, "203.0.113.0", 24) || // TEST-NET-3
      inCidr4(normalized, "224.0.0.0", 4) || // Multicast
      inCidr4(normalized, "240.0.0.0", 4) // Reserved / Broadcast
    );
  }

  if (net.isIPv6(normalized)) {
    const clean = normalized.split("%")[0]; // Strip zone index
    if (clean === "::" || clean === "::1") return true;
    // Link-local fe80::/10 (fe80 - febf)
    if (/^fe[89ab][0-9a-f]:/i.test(clean) || /^fe[89ab][0-9a-f]$/i.test(clean)) {
      return true;
    }
    // Unique local fc00::/7 (fc00 - fdff)
    if (/^f[cd][0-9a-f]{2}:/i.test(clean)) {
      return true;
    }
    // Multicast ff00::/8
    if (/^ff[0-9a-f]{2}:/i.test(clean)) {
      return true;
    }
    return false;
  }

  return true;
}

export async function validateExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Blocked URL protocol: ${parsed.protocol}`);
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!hostname) {
    throw new Error("URL must include a hostname");
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error(`Blocked internal hostname: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Blocked private or reserved IP address: ${hostname}`);
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`DNS resolution failed for hostname: ${hostname}`);
  }

  if (addresses.length === 0) {
    throw new Error(`No DNS records found for hostname: ${hostname}`);
  }

  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new Error(
        `Blocked resolved IP address ${entry.address} for ${hostname}`
      );
    }
  }

  return parsed;
}

const MAX_REDIRECTS = 5;

export async function safeFetch(
  rawUrl: string,
  init: RequestInit = {}
): Promise<Response> {
  let currentUrl = rawUrl;

  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await validateExternalUrl(currentUrl);

    const response = await fetch(currentUrl, {
      ...init,
      redirect: "manual",
      signal: init.signal ?? AbortSignal.timeout(15000),
    });

    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.has("location")
    ) {
      const location = response.headers.get("location")!;
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = nextUrl;
      continue;
    }

    return response;
  }

  throw new Error(`Too many redirects (max ${MAX_REDIRECTS})`);
}

import { timingSafeEqual } from "crypto";
import { getApiSecret } from "./env";

export function isValidSecret(secret: string): boolean {
  let API_SECRET: string;
  try {
    API_SECRET = getApiSecret();
  } catch {
    return false;
  }
  if (!secret || secret.length !== API_SECRET.length) {
    return false;
  }
  try {
    return timingSafeEqual(Buffer.from(secret), Buffer.from(API_SECRET));
  } catch {
    return false;
  }
}

import { createHmac, timingSafeEqual } from "node:crypto";

function secret() {
  const value = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!value) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to sign mail webhooks.");
  }
  return value;
}

export function mailWebhookToken(userId: string) {
  const sig = createHmac("sha256", secret()).update(userId).digest("base64url");
  return `${userId}.${sig}`;
}

export function userIdFromWebhookToken(token: string) {
  const splitAt = token.lastIndexOf(".");
  if (splitAt <= 0) {
    return null;
  }
  const userId = token.slice(0, splitAt);
  const sig = token.slice(splitAt + 1);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return null;
  }
  const expected = createHmac("sha256", secret()).update(userId).digest("base64url");
  const left = Buffer.from(sig);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return null;
  }
  return userId;
}

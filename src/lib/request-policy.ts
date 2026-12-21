/** Browser mutation endpoints may be called only from their own public origin. */
export function isSameOrigin(request: Request) {
  const askedFrom = request.headers.get("origin");
  if (!askedFrom) return true; // authenticated non-browser clients omit Origin
  const url = new URL(request.url);
  if (askedFrom === url.origin) return true;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.slice(0, -1);
  return Boolean(host && /^https?$/.test(protocol) && askedFrom === `${protocol}://${host}`);
}

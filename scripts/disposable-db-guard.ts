// These integration tests insert/delete synthetic accounts and create/drop a
// fixture database. Refuse remote URLs BEFORE connecting or printing anything.
export function assertDisposableDatabase(raw: string, explicit: string | undefined): URL {
  const denied = () => new Error("Refusing database integration test: use an explicitly disposable local reminder_queue database (GROW_TRACK_DISPOSABLE_DB=true). Never use production DB credentials.");
  let url: URL;
  try { url = new URL(raw); } catch { throw denied(); }
  if (explicit !== "true" || !["postgres:", "postgresql:"].includes(url.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || url.pathname !== "/reminder_queue" || !url.port || !url.username || !url.password
    || url.search || url.hash) {
    throw denied();
  }
  return url;
}

export function requireFixtureContainerId(value: string | undefined): string {
  if (!value || !/^[a-f0-9]{12,64}$/.test(value)) {
    throw new Error("Fixture restart requires an explicitly selected disposable container ID.");
  }
  return value;
}

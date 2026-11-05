/**
 * Test-process watchdog (diagnostic). Loaded into every `node --test` child
 * via `--import`; arms only where NODE_TEST_CONTEXT marks a child. If the
 * process is still alive TEST_WATCHDOG_MS after loading (default 4 minutes,
 * longer than any single test file takes), it prints what keeps the event
 * loop open and exits non-zero, so a lingering handle fails the file
 * instead of hanging the runner until the job is cancelled.
 */
const DEFAULT_WATCHDOG_MS = 240_000;

interface HandleLike {
  constructor?: { name?: string };
  fd?: unknown;
  _type?: unknown;
  hasRef?: () => boolean;
}

function describeHandle(h: HandleLike): string {
  const name = h.constructor?.name ?? "unknown";
  const fd = typeof h.fd === "number" ? ` fd=${String(h.fd)}` : "";
  const type = typeof h._type === "string" ? ` type=${h._type}` : "";
  const ref = typeof h.hasRef === "function" ? ` ref=${String(h.hasRef())}` : "";
  return `${name}${fd}${type}${ref}`;
}

if (process.env.NODE_TEST_CONTEXT) {
  const ms = Number(process.env.TEST_WATCHDOG_MS ?? DEFAULT_WATCHDOG_MS);
  const timer = setTimeout(() => {
    const proc = process as unknown as { _getActiveHandles?: () => HandleLike[] };
    const handles = proc._getActiveHandles?.() ?? [];
    process.stderr.write(
      `[test-watchdog] ${process.argv[1] ?? "?"} still alive after ${String(ms)} ms\n` +
        `[test-watchdog] active resources: ${JSON.stringify(process.getActiveResourcesInfo())}\n` +
        handles.map((h) => `[test-watchdog] handle: ${describeHandle(h)}\n`).join(""),
    );
    process.exit(1);
  }, ms);
  timer.unref();
}

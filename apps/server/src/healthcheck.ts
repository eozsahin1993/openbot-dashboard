// The container's healthcheck: exits 0 when the app's /healthz answers 200, else 1.
// The slim Node image has no curl or wget, so this uses Node's own fetch.
const port = process.env.PORT?.trim() || "8080";

try {
  const response = await fetch(`http://127.0.0.1:${port}/healthz`, {
    signal: AbortSignal.timeout(4_000),
  });
  process.exit(response.ok ? 0 : 1);
} catch {
  process.exit(1);
}

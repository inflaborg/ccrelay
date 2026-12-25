/**
 * Chromium cannot fetch http://0.0.0.0 or http://[::]. The desktop dashboard
 * talks to the local proxy from the renderer, so rewrite unspecified bind
 * addresses to loopback.
 */

const UNSPECIFIED_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

export function toRendererApiOrigin(origin: string): string {
  const trimmed = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  try {
    const url = new URL(trimmed);
    if (UNSPECIFIED_HOSTS.has(url.hostname)) {
      url.hostname = "127.0.0.1";
    }
    return url.origin;
  } catch {
    return trimmed;
  }
}

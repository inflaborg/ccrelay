/** Per request or response body, independent from the database retention limit. */
export const DEFAULT_LOG_MAX_BODY_BYTES = 1_048_576;

/** A log preview is not a replayable copy of the request sent upstream. */
export const REQUEST_PREVIEW_KEY = "_ccrelayTruncated";
export const LEGACY_BODY_CUTOFF = /\r?\n…\[truncated \d+ bytes\]\s*$/;

export function isRequestPreview(raw: string): boolean {
  return raw.startsWith(`{"${REQUEST_PREVIEW_KEY}":true,`) || LEGACY_BODY_CUTOFF.test(raw);
}

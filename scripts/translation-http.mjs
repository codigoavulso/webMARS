export const DEFAULT_TRANSLATION_TIMEOUT_MS = 30_000;
export const MAX_RETRY_AFTER_MS = 60_000;

export function retryAfterDelayMs(value, now = Date.now()) {
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    if (seconds < 0) return 0;
    return Math.min(MAX_RETRY_AFTER_MS, Math.floor(seconds * 1_000));
  }

  // Retry-After also permits an HTTP date. Parse it relative to an injectable
  // clock so delayed retries are deterministic in tests and still bounded.
  const retryAt = typeof value === "string" ? Date.parse(value) : Number.NaN;
  if (!Number.isFinite(retryAt) || !Number.isFinite(now)) return 0;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, retryAt - now));
}

export function cancelResponseBody(response) {
  try {
    const cancellation = response?.body?.cancel?.();
    if (cancellation && typeof cancellation.catch === "function") {
      void cancellation.catch(() => {});
    }
  } catch {
    // Cleanup should not replace the HTTP status or retry decision.
  }
}

export function fetchWithTimeout(input, options = {}, timeoutMs = DEFAULT_TRANSLATION_TIMEOUT_MS, fetchImpl = globalThis.fetch) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000) {
    throw new TypeError("Translation request timeout must be between 1 and 300000 milliseconds.");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required.");
  if (options.signal) throw new TypeError("Translation fetch options cannot override the timeout signal.");
  const signal = AbortSignal.timeout(timeoutMs);
  return fetchImpl(input, { ...options, signal });
}

export const fetchTranslationWithTimeout = fetchWithTimeout;

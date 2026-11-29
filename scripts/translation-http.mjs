export const DEFAULT_TRANSLATION_TIMEOUT_MS = 30_000;
export const MAX_RETRY_AFTER_MS = 60_000;

export function retryAfterDelayMs(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.min(MAX_RETRY_AFTER_MS, Math.floor(seconds * 1_000));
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

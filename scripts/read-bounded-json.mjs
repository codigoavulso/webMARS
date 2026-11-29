const DEFAULT_RESPONSE_LIMIT = 256 * 1024;
const MAX_RESPONSE_CHUNKS = 65_536;

function oversizedError(limit) {
  const error = new RangeError(`JSON response exceeds the ${limit}-byte limit.`);
  error.code = "ERR_RESPONSE_TOO_LARGE";
  return error;
}

function excessiveChunkError() {
  const error = new RangeError(`JSON response exceeds the ${MAX_RESPONSE_CHUNKS}-chunk limit.`);
  error.code = "ERR_RESPONSE_TOO_LARGE";
  return error;
}

export async function readBoundedJson(response, maximumBytes = DEFAULT_RESPONSE_LIMIT) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new TypeError("JSON response limit must be a positive safe integer.");
  }

  const contentLength = response.headers?.get?.("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maximumBytes) {
    try { await response.body?.cancel(); } catch { /* preserve the size-limit error */ }
    throw oversizedError(maximumBytes);
  }

  if (!response.body || typeof response.body.getReader !== "function") {
    throw new TypeError("JSON response has no readable body.");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let chunkCount = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunkCount += 1;
      if (chunkCount > MAX_RESPONSE_CHUNKS) throw excessiveChunkError();
      if (!value || !Number.isSafeInteger(value.byteLength) || value.byteLength < 0) {
        throw new TypeError("JSON response stream yielded a non-byte chunk.");
      }
      if (size + value.byteLength > maximumBytes) throw oversizedError(maximumBytes);
      chunks.push(Buffer.from(value));
      size += value.byteLength;
    }
  } catch (error) {
    try { await reader.cancel(error); } catch { /* preserve the original read error */ }
    throw error;
  } finally {
    reader.releaseLock();
  }

  return JSON.parse(Buffer.concat(chunks, size).toString("utf8"));
}

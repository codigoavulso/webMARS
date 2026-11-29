import { createHash } from "node:crypto";
import {
  constants, closeSync, fstatSync, ftruncateSync, lstatSync, openSync, readSync, writeSync
} from "node:fs";

export const MAX_MUTATION_FILE_BYTES = 4 * 1024 * 1024;
const READ_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
const WRITE_FLAGS = constants.O_RDWR | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readDescriptor(descriptor, size, path) {
  const bytes = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const bytesRead = readSync(descriptor, bytes, offset, size - offset, offset);
    if (bytesRead === 0) throw new Error(`Mutation source changed while reading: ${path}`);
    offset += bytesRead;
  }
  return bytes;
}

function replaceDescriptorContents(descriptor, bytes, path) {
  ftruncateSync(descriptor, 0);
  let offset = 0;
  while (offset < bytes.length) {
    const written = writeSync(descriptor, bytes, offset, bytes.length - offset, offset);
    if (written === 0) throw new Error(`Could not finish writing mutation source: ${path}`);
    offset += written;
  }
  ftruncateSync(descriptor, bytes.length);
}

function inspectMutationFile(path) {
  const info = lstatSync(path);
  if (info.isSymbolicLink() || !info.isFile() || info.nlink !== 1) {
    throw new Error(`Refusing to mutate a linked or non-regular source file: ${path}`);
  }
  if (info.size < 0 || info.size > MAX_MUTATION_FILE_BYTES) {
    throw new Error(`Mutation source exceeds ${MAX_MUTATION_FILE_BYTES} bytes: ${path}`);
  }
  return info;
}

function assertSameFile(info, identity, path) {
  if (info.dev !== identity.dev || info.ino !== identity.ino) {
    throw new Error(`Mutation source changed while accessing it: ${path}`);
  }
}

export function readMutationFile(path) {
  const before = inspectMutationFile(path);
  const descriptor = openSync(path, READ_FLAGS);
  try {
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev
        || opened.ino !== before.ino || opened.size !== before.size) {
      throw new Error(`Mutation source changed while opening: ${path}`);
    }

    const chunks = [];
    let size = 0;
    while (true) {
      const buffer = Buffer.alloc(Math.min(64 * 1024, MAX_MUTATION_FILE_BYTES - size + 1));
      const bytesRead = readSync(descriptor, buffer, 0, buffer.length, size);
      if (bytesRead === 0) break;
      size += bytesRead;
      if (size > MAX_MUTATION_FILE_BYTES) {
        throw new Error(`Mutation source exceeds ${MAX_MUTATION_FILE_BYTES} bytes: ${path}`);
      }
      chunks.push(buffer.subarray(0, bytesRead));
    }

    const after = fstatSync(descriptor);
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
      throw new Error(`Mutation source changed while reading: ${path}`);
    }
    const current = inspectMutationFile(path);
    assertSameFile(current, opened, path);
    const contentBytes = Buffer.concat(chunks, size);
    return {
      content: contentBytes.toString("utf8"),
      identity: {
        dev: opened.dev,
        ino: opened.ino,
        size: opened.size,
        mtimeMs: opened.mtimeMs,
        ctimeMs: opened.ctimeMs,
        sha256: sha256(contentBytes)
      }
    };
  } finally {
    closeSync(descriptor);
  }
}

export function writeMutationFile(path, content, expectedIdentity) {
  if (!expectedIdentity || !Number.isFinite(expectedIdentity.dev) || !Number.isFinite(expectedIdentity.ino)
      || !Number.isSafeInteger(expectedIdentity.size) || expectedIdentity.size < 0
      || !Number.isFinite(expectedIdentity.mtimeMs) || !Number.isFinite(expectedIdentity.ctimeMs)
      || !/^[a-f0-9]{64}$/.test(expectedIdentity.sha256 || "")) {
    throw new TypeError("The original mutation file identity is required.");
  }
  const bytes = Buffer.from(String(content), "utf8");
  if (bytes.length > MAX_MUTATION_FILE_BYTES) {
    throw new Error(`Mutation source exceeds ${MAX_MUTATION_FILE_BYTES} bytes: ${path}`);
  }
  const before = inspectMutationFile(path);
  assertSameFile(before, expectedIdentity, path);
  const descriptor = openSync(path, WRITE_FLAGS);
  try {
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.nlink !== 1) {
      throw new Error(`Refusing to mutate a linked or non-regular source file: ${path}`);
    }
    assertSameFile(opened, expectedIdentity, path);
    if (opened.size !== expectedIdentity.size || opened.mtimeMs !== expectedIdentity.mtimeMs
        || opened.ctimeMs !== expectedIdentity.ctimeMs) {
      throw new Error(`Mutation source changed since it was read: ${path}`);
    }

    const previousBytes = readDescriptor(descriptor, opened.size, path);
    const afterRead = fstatSync(descriptor);
    if (afterRead.size !== opened.size || afterRead.mtimeMs !== opened.mtimeMs
        || afterRead.ctimeMs !== opened.ctimeMs || sha256(previousBytes) !== expectedIdentity.sha256) {
      throw new Error(`Mutation source content changed since it was read: ${path}`);
    }

    try {
      replaceDescriptorContents(descriptor, bytes, path);
      const writtenInfo = fstatSync(descriptor);
      if (writtenInfo.size !== bytes.length || !readDescriptor(descriptor, writtenInfo.size, path).equals(bytes)) {
        throw new Error(`Mutation source changed while writing: ${path}`);
      }
      expectedIdentity.size = writtenInfo.size;
      expectedIdentity.mtimeMs = writtenInfo.mtimeMs;
      expectedIdentity.ctimeMs = writtenInfo.ctimeMs;
      expectedIdentity.sha256 = sha256(bytes);
    } catch (writeError) {
      // If a local write failed part-way through, roll back only when the
      // current bytes are a prefix of our intended write. Otherwise leave a
      // concurrent edit untouched for the caller to inspect.
      try {
        const partialInfo = fstatSync(descriptor);
        if (partialInfo.size < 0 || partialInfo.size > MAX_MUTATION_FILE_BYTES) {
          throw new Error(`Mutation source exceeds ${MAX_MUTATION_FILE_BYTES} bytes: ${path}`);
        }
        const partial = readDescriptor(descriptor, partialInfo.size, path);
        const isOurPartialWrite = partial.length <= bytes.length
          && bytes.subarray(0, partial.length).equals(partial);
        if (isOurPartialWrite) {
          replaceDescriptorContents(descriptor, previousBytes, path);
          const restoredInfo = fstatSync(descriptor);
          const restored = readDescriptor(descriptor, restoredInfo.size, path);
          if (!restored.equals(previousBytes)) throw new Error(`Mutation rollback was incomplete: ${path}`);
          expectedIdentity.size = restoredInfo.size;
          expectedIdentity.mtimeMs = restoredInfo.mtimeMs;
          expectedIdentity.ctimeMs = restoredInfo.ctimeMs;
          expectedIdentity.sha256 = sha256(restored);
        }
      } catch (rollbackError) {
        throw new AggregateError([writeError, rollbackError],
          `Mutation write failed and its partial contents could not be safely rolled back: ${path}`);
      }
      throw writeError;
    }

  } finally {
    closeSync(descriptor);
  }
  const current = inspectMutationFile(path);
  assertSameFile(current, expectedIdentity, path);
  if (current.size !== expectedIdentity.size || current.mtimeMs !== expectedIdentity.mtimeMs
      || current.ctimeMs !== expectedIdentity.ctimeMs) {
    throw new Error(`Mutation source changed after writing: ${path}`);
  }
}

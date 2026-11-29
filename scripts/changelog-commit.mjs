export async function commitChangelogUpdates(updates, pending, operations) {
  if (Array.isArray(pending) && pending.length) {
    throw new Error("Refusing to write an incomplete changelog set.");
  }
  const readFile = operations?.readFile;
  const writeFile = operations?.writeFile;
  if (!(updates instanceof Map) || typeof readFile !== "function" || typeof writeFile !== "function") {
    throw new TypeError("Changelog updates, a reader and a writer are required.");
  }
  for (const [path, update] of updates) {
    if (typeof path !== "string" || typeof update?.original !== "string" || typeof update?.next !== "string") {
      throw new TypeError("Every changelog update must include a path, original text and next text.");
    }
  }

  // Translation can take minutes. Do not overwrite a changelog edited while
  // the remote service was working, and verify the entire set before writing.
  for (const [path, update] of updates) {
    if (await readFile(path, "utf8") !== update.original) {
      throw new Error(`Changelog changed after planning: ${path}`);
    }
  }

  const attempted = [];
  try {
    for (const [path, update] of updates) {
      // Close the time-of-check/time-of-use window for files later in the
      // batch: an edit made after the all-files preflight must not be replaced.
      if (await readFile(path, "utf8") !== update.original) {
        throw new Error(`Changelog changed while publishing: ${path}`);
      }
      attempted.push({ path, original: update.original, next: update.next });
      await writeFile(path, update.next, "utf8");
    }
  } catch (publicationError) {
    const rollbackErrors = [];
    for (const { path, original, next } of attempted.reverse()) {
      try {
        const current = await readFile(path, "utf8");
        // Restore only our own published value. If a writer failed before
        // changing the file, it is already original; if someone edited it
        // after our write, preserve that content and report incomplete rollback.
        if (current === original) continue;
        if (current !== next) {
          throw new Error(`Changelog changed during rollback; refusing to overwrite: ${path}`);
        }
        await writeFile(path, original, "utf8");
      } catch (error) {
        rollbackErrors.push(error);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError(
        [publicationError, ...rollbackErrors],
        `Changelog update failed and ${rollbackErrors.length} rollback operation(s) could not be safely completed.`
      );
    }
    throw publicationError;
  }
}

export function parseMutationTestArguments(args, mutantIds) {
  if (!Array.isArray(args) || !Array.isArray(mutantIds)) {
    throw new TypeError("Mutation-test arguments and mutant IDs must be arrays.");
  }

  const knownIds = new Set(mutantIds);
  let only = null;
  let write = true;
  let noWriteSeen = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--id") {
      if (only !== null) throw new TypeError("--id may be supplied only once.");
      const id = args[index + 1];
      if (typeof id !== "string" || !id || id.startsWith("-")) {
        throw new TypeError("--id requires a mutant ID.");
      }
      if (!knownIds.has(id)) throw new TypeError(`Unknown mutant ID: ${id}`);
      only = id;
      index += 1;
      continue;
    }

    if (argument === "--no-write") {
      if (noWriteSeen) throw new TypeError("--no-write may be supplied only once.");
      noWriteSeen = true;
      write = false;
      continue;
    }

    throw new TypeError(`Unknown mutation-test argument: ${argument}`);
  }

  return { only, write };
}

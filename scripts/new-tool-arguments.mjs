export const MAX_NEW_TOOL_ID_LENGTH = 64;

export function isValidNewToolId(id) {
  return typeof id === "string"
    && id.length <= MAX_NEW_TOOL_ID_LENGTH
    && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id);
}

export function toCamelToolId(id) {
  if (!isValidNewToolId(id)) throw new TypeError("A valid tool id is required.");
  return id.split("-").map((part, index) => index === 0
    ? part
    : part.charAt(0).toUpperCase() + part.slice(1)).join("");
}

export function toPascalToolId(id) {
  const camel = toCamelToolId(id);
  return camel.charAt(0).toUpperCase() + camel.slice(1);
}

export function parseNewToolArguments(argv) {
  const options = { id: null, label: null, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dry-run") {
      if (options.dryRun) throw new TypeError("--dry-run may only be specified once.");
      options.dryRun = true;
      continue;
    }
    if (argument === "--id" || argument === "--label") {
      const name = argument.slice(2);
      if (options[name] !== null) throw new TypeError(`${argument} may only be specified once.`);
      const value = argv[index + 1];
      if (typeof value !== "string" || !value || value.startsWith("--")) {
        throw new TypeError(`${argument} requires a value.`);
      }
      options[name] = value;
      index += 1;
      continue;
    }
    throw new TypeError(`Unknown argument: ${argument}`);
  }
  if (!options.id || !options.label) {
    throw new TypeError('Usage: node scripts/new-tool.mjs --id my-tool --label "My Tool" [--dry-run]');
  }
  return options;
}

// The review index records English presentation strings, never translated values.
// A label or C statement provides the location. The English text identifies
// the revision. Both must match before reusing a translation from the locale.
export function exampleMessageSites(source, extension) {
  const sites = new Map();
  function add(key, start, literal) {
    if (!sites.has(key)) sites.set(key, []);
    sites.get(key).push({ start, end: start + literal.length, literal });
  }
  if (extension === ".asm" || extension === ".s") {
    const declarations = /^([ \t]*([\w.$]+):[ \t]*\.(asciiz?)[ \t]+")((?:\\.|[^"\\\r\n])*)"(?=[ \t]*(?:#|\r?$))/gmi;
    for (const match of source.matchAll(declarations)) {
      const [, prefix, label, directive, literal] = match;
      add(label + "." + directive, match.index + prefix.length, literal);
    }
    return sites;
  }
  const tokens = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|^[ \t]*#(?:\\\r?\n|[^\n])*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_]\w*|[0-9]+|[^\s]/gm;
  let statement = [];
  let literals = [];
  let scope = "";
  let depth = 0;
  for (const match of source.matchAll(tokens)) {
    const token = match[0];
    if (token.startsWith("/*") || token.startsWith("//") || token.trimStart().startsWith("#")) continue;
    if (token === "{" || token === "}" || token === ";") {
      const key = scope + ":" + statement.join(" ");
      literals.forEach(([start, text], index) => add(key + "/" + index, start, text));
      if (token === "{") {
        if (depth === 0) scope = statement[statement.indexOf("(") - 1] || "";
        depth++;
      }
      if (token === "}") {
        depth--;
        if (depth === 0) scope = "";
      }
      statement = [];
      literals = [];
    } else if (token.startsWith('"')) {
      statement.push('""');
      literals.push([match.index + 1, token.slice(1, -1)]);
    } else {
      statement.push(token);
    }
  }
  return sites;
}

export function isExampleSourceFile(path) {
  return /\.(?:asm|s|c|c0|h)$/i.test(path);
}

function controls(literal, assembly) {
  const controlCodes = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11 };
  const pattern = /%(?:%|(?:\d+\$)?[-+ #0']*(?:\*(?:\d+\$)?|\d+)?(?:\.(?:\*(?:\d+\$)?|\d*))?(?:hh|ll|[hljztL])?[diuoxXfFeEgGaAcspn])|\\(?:[abfnrtv]|[0-7]{1,3}|x[0-9a-fA-F]+|.)/g;
  const required = [];
  const lineBreaks = new Set();
  for (const match of literal.matchAll(pattern)) {
    const sequence = match[0];
    if (sequence.startsWith("%")) {
      required.push(sequence);
      continue;
    }
    const escape = sequence.slice(1);
    const value = escape.startsWith("x") ? parseInt(escape.slice(1), 16)
      : /^[0-7]/.test(escape) ? parseInt(escape, 8) : controlCodes[escape];
    if (assembly && (value === 10 || value === 13)) {
      // Multi-line assembly help and sample documents can wrap differently in
      // translation. Their newline convention still belongs to the program.
      lineBreaks.add(value);
    } else if (value === 27) {
      const suffix = literal.slice(match.index + sequence.length);
      const csi = /^\[[0-?]*[ -/]*[@-~]/.exec(suffix);
      required.push(csi ? "ESC" + csi[0] : value);
    } else if (value < 32 || value === 127) {
      required.push(value);
    }
  }
  return JSON.stringify([required, [...lineBreaks].sort()]);
}

export function preserveExampleOutput(source, translatedSource, extension, reviewed, warn = () => {}) {
  if (!reviewed || !translatedSource) return source;
  const original = exampleMessageSites(source, extension);
  const translated = exampleMessageSites(translatedSource, extension);
  const edits = [];
  const assembly = extension === ".asm" || extension === ".s";
  for (const [key, versions] of Object.entries(reviewed)) {
    const rows = original.get(key);
    const previous = translated.get(key);
    if (!rows || !previous) continue;
    // A newly added English message can share a printf statement with existing
    // ones. It stays in English and takes no slot in the reviewed sequence.
    const additions = new Set(rows.map(row => row.literal).filter(text => !versions.includes(text)));
    let reviewedRows = rows.filter(row => !additions.has(row.literal));
    let oldRows = previous.filter(row => !additions.has(row.literal));
    if (reviewedRows.length !== versions.length || oldRows.length !== versions.length
        || reviewedRows.some((row, i) => row.literal !== versions[i])) {
      warn(key);
      // An edited message at an otherwise stable site takes the new English
      // text. A reorder or removal makes the repeated calls ambiguous.
      if (rows.length !== versions.length || previous.length !== versions.length
          || rows.some((row, i) => versions.includes(row.literal) && row.literal !== versions[i])) continue;
      reviewedRows = rows;
      oldRows = previous;
    }
    for (let i = 0; i < reviewedRows.length; i++) {
      const row = reviewedRows[i];
      const value = oldRows[i].literal;
      if (versions[i] === row.literal && value !== row.literal && !versions.includes(value)
          && controls(value, assembly) === controls(row.literal, assembly)) {
        edits.push({ ...row, value });
      }
    }
  }
  let result = source;
  for (const { start, end, value } of edits.sort((left, right) => right.start - left.start)) {
    result = result.slice(0, start) + value + result.slice(end);
  }
  return result;
}

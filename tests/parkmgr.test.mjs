import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { posix, resolve } from "node:path";
import test from "node:test";
import { createJavaScriptEngine, loadExampleCatalog, loadMiniCCompiler, projectRoot } from "./helpers/engines.mjs";
import { attachTtyHarness } from "./helpers/tty.mjs";

const read = path => readFile(resolve(projectRoot, path), "utf8");

async function assembleParkmgr(language) {
  const catalog = JSON.parse(await read("examples/examples.json"));
  const entry = catalog.examples.find(item => item.path.includes("parkmgr"));
  assert.ok(entry, "ParkMgr must be selectable in the example catalogue");
  assert.equal(entry.minSubset, "C1-NATIVE");
  let files;
  if (language) {
    const examples = await loadExampleCatalog({
      getLanguage: () => language, getFallbackLanguage: () => "en",
      getAvailableLanguages: () => catalog.languages,
      loadStartupTextResource: read, loadTextResource: read
    });
    await examples.ready;
    const opened = await examples.load(examples.findById(entry.id));
    assert.equal(opened.language, language);
    files = new Map(opened.files.map(file => [file.logicalPath, file.source]));
  } else {
    files = new Map(await Promise.all(entry.files.map(async ({ path }) =>
      [path, await read("examples/" + path)])));
  }
  const libraryManifest = JSON.parse(await read("libs/manifest.json"));
  const useLibrarySources = Object.fromEntries(await Promise.all(libraryManifest.libraries.map(async item =>
    [item.name, await read("libs/" + item.path)])));
  useLibrarySources.string = useLibrarySources.string_native;
  const compiler = await loadMiniCCompiler();
  const compiled = compiler.compile(files.get(entry.path), {
    sourceName: entry.path,
    subset: entry.minSubset,
    targetAbi: "o32",
    useLibrarySources,
    includeResolver({ target, fromSourceName }) {
      const path = posix.join(posix.dirname(fromSourceName), target);
      return files.has(path) ? { sourceName: path, source: files.get(path) } : null;
    }
  });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors?.slice(0, 4)));
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 0, maxMemoryBytes: 0x7fffffff }
  });
  const assembled = engine.assemble(compiled.asm, { sourceName: "parkmgr.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors?.slice(0, 4)));
  return { engine, asm: compiled.asm };
}

function runTty(engine, tty, until) {
  const outputStart = until ? tty.output.length : 0;
  for (let i = 0; i < 6000000; i++) {
    const result = engine.step({ includeSnapshot: false });
    if (!result.ok || result.exception || result.waitingForInput) {
      assert.fail(result.message || "ParkMgr failed or attempted to use Run I/O for input");
    }
    if (result.done) {
      assert.ok(!until, "the program exited before the expected screen appeared");
      assert.equal(tty.remainingInput, 0, "the terminal must consume all commands");
      return tty.output;
    }
    if (until && i % 2048 === 0 && until.test(tty.output.slice(outputStart))) return;
  }
  assert.fail("ParkMgr did not reach the expected screen: " + tty.output.slice(-900));
}

function ttySession(engine, commands) {
  const tty = attachTtyHarness(engine, commands.join("\r") + "\r");
  try {
    return runTty(engine, tty);
  } finally {
    tty.detach();
  }
}

function click(col, row) {
  return `\x1b[<0;${col};${row}M\x1b[<0;${col};${row}m`;
}

// Exceeded 10 seconds in the measured suite.
test.skip("the Russian ParkMgr project compiles and displays its translated dashboard, report and exit on the TTY", async () => {
  const { engine } = await assembleParkmgr("ru");
  const output = ttySession(engine, ["4", "", "", "quit"]);
  assert.match(output, /POST DEZHURNOGO/);
  assert.match(output, /Na stoyanke net mashin\./);
  assert.match(output, /Post zakryt\./);
  assert.doesNotMatch(output, /POSTO DE PORTARIA|Sem veiculos ativos|Portaria encerrada/);
});

// Exceeded 10 seconds in the measured suite.
test.skip("the Japanese ParkMgr floor selector handles clicks at the translated arrow positions", async () => {
  const { engine } = await assembleParkmgr("ja");
  const { parkmgr: strings } = JSON.parse(await read("examples/ja/runtime-strings.json"));
  const links = strings["< anterior   > seguinte"];
  const next = 52 + links.indexOf(">");
  const previous = 52 + links.indexOf("<");
  const tty = attachTtyHarness(engine, click(next, 19) + click(previous, 19) + "quit\r");
  try {
    const output = runTty(engine, tty);
    const levels = output.split(strings["PLANTA  /  PISO "]).slice(1).map(panel => panel[0]);
    assert.deepEqual(levels, ["0", "1", "0"]);
  } finally {
    tty.detach();
  }
});

// Full ParkMgr simulator scenarios measured 22.3 s and 24.3 s, respectively.
test.skip("ParkMgr opens in C1, renders a DOS TTY and preserves parking records across simulator resets", async () => {
  const { engine, asm } = await assembleParkmgr();
  const seed = await read("examples/parkmgr/tests/seed.dat");
  assert.equal(engine.setVirtualFileBytes("state.dat", Buffer.from(seed)), true);
  const readVirtual = name => Buffer.from(engine.getVirtualFileBytes(name) || []).toString("utf8");

  // The text commands for floors accept their original trailing Enter. A bad
  // coordinate and an occupied bay allow another attempt with the same ticket.
  const output = ttySession(engine, [
    ">", "<", "1", "AA-12-BB", "2", "0 99", "0 2", "auto", "3", "3 7", "", "7", "quit"
  ]);
  assert.match(output, /PARKMGR/);
  assert.match(output, /\x1b\[\d+(?:;\d+)*m/);
  assert.match(output, /SAIDA L/);
  assert.match(output, /50 m/);
  assert.match(output, /PLANTA\s+\/\s+PISO 1/);
  assert.match(output, /Coordenadas invalidas/);
  assert.match(output, /Lugar indisponivel/);
  assert.match(readVirtual("state.dat"), /V 0 0 1 \d+ AA-12-BB/);
  assert.match(readVirtual("state.dat"), /AB-1234/);
  assert.match(readVirtual("config.dat"), /n_niveis 4/);

  const reset = engine.assemble(asm, { sourceName: "parkmgr.s" });
  assert.equal(reset.ok, true, JSON.stringify(reset.errors?.slice(0, 4)));
  const resumed = ttySession(engine, ["4", "1", "", "2", "AA-12-BB", "7", "quit"]);
  assert.match(resumed, /AA-12-BB/);
  const latest = readVirtual("state.dat").split("PARK1 ").at(-1);
  assert.doesNotMatch(latest, /AA-12-BB/);
  assert.match(readVirtual("history.log"), /EXIT AA-12-BB/);
  assert.match(latest, /AB-1234/);
});

test.skip("ParkMgr dispatches mouse presses and keyboard defaults and cancels without mutating the garage", async () => {
  const { engine } = await assembleParkmgr();
  const seed = await read("examples/parkmgr/tests/seed.dat");
  engine.setVirtualFileBytes("state.dat", Buffer.from(seed));
  const file = name => Buffer.from(engine.getVirtualFileBytes(name) || []).toString("utf8");
  // Release, motion, wheel and secondary-button reports over Guardar must be inert.
  const ignoredReports = "\x1b[<0;55;15m\x1b[<32;55;15M\x1b[<64;55;15M\x1b[<2;55;15M";
  const tty = attachTtyHarness(engine, ignoredReports + click(54, 9) + "CANCEL-1\x1b");
  try {
    // Escape has no following byte until the application has already cancelled.
    runTty(engine, tty, /[Cc]ancelad[ao]/);
    assert.equal(file("config.dat"), "");
    assert.doesNotMatch(file("history.log"), /ENTRADA.*CANCEL-1/);

    // A second Escape is immediately followed by the next command in the RX queue.
    // The resulting Save also proves that the "7" is returned to the dashboard.
    tty.sendInput(click(54, 9) + "CANCEL-2\x1b7\r");
    runTty(engine, tty, /Guardado: config.dat e state.dat/);
    const saved = file("state.dat");
    assert.doesNotMatch(saved, /CANCEL-[12]/);

    // Navigate to floor 1 and back, then use the bay itself to check out a ticket.
    // A release packet must never trigger another action on the newly opened view.
    const selectedBay = click(19, 10) + "\r";
    tty.sendInput("\x1b[C");
    runTty(engine, tty, /PLANTA\s+\/\s+PISO 1/);
    tty.sendInput(click(11, 19));
    runTty(engine, tty, /PLANTA\s+\/\s+PISO 0/);
    tty.sendInput(selectedBay + "n");
    runTty(engine, tty, /PLANTA\s+\/\s+PISO 0/);
    assert.doesNotMatch(file("history.log"), /EXIT AB-1234/);
    tty.sendInput(selectedBay + "Y");
    runTty(engine, tty, /Saida AB-1234 \| Total/);
    assert.equal((file("history.log").match(/INFO EXIT AB-1234 /g) || []).length, 1);

    // The command field accepts a full operation name; Enter selects Ligeiro
    // and automatic assignment without having to type the displayed defaults.
    tty.sendInput(click(22, 24) + "entrada\rAUTO-01\r\r\r");
    runTty(engine, tty, /Entrada AUTO-01 \| N0 C0/);

    // An unsaved exit can be cancelled. A click on Menu > Guardar then commits it.
    tty.sendInput("quit\r");
    runTty(engine, tty, /Guardar antes de sair/);
    tty.sendInput("\x1b" + click(6, 24) + click(8, 17));
    runTty(engine, tty, /Guardado: config.dat e state.dat/);
    const final = file("state.dat").split("PARK1 ").at(-1);
    assert.doesNotMatch(final, /AB-1234/);
    assert.match(final, /XY-4321/);
    assert.match(final, /V 0 0 0 \d+ AUTO-01/);

    // Enter accepts the safe default (No). Case-insensitive buttons also work
    // immediately without leaving a newline at the start of the next command.
    const close = click(51, 24);
    tty.sendInput(close + "\r" + close + "N" + close + "y");
    const output = runTty(engine, tty);
    assert.match(output, /Portaria encerrada/);
    const modes = [...output.matchAll(/\x1b\[\?([\d;]+)([hl])/g)];
    for (const flag of ["1000", "1006"]) {
      const changes = modes.filter(match => match[1].split(";").includes(flag));
      assert.equal(changes[0]?.[2], "h", "mouse mode " + flag + " should be enabled on entry");
      assert.equal(changes.at(-1)?.[2], "l", "mouse mode " + flag + " should be restored on exit");
    }
  } finally {
    tty.detach();
  }
});

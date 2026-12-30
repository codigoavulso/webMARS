import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine, loadMiniCCompiler, loadMipsHistory, loadScripts } from "./helpers/engines.mjs";

test("runtime events and observers distinguish a delayed transfer from entry into its target", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, delayedBranching: true } });
  const result = engine.assemble(`.text
.globl main
main: jal callee
      addiu $sp, $sp, -4
      nop
callee: jr $ra
        addiu $sp, $sp, 4
`, { sourceName: "stack-delay.asm" });
  assert.equal(result.ok, true);
  const observed = [];
  engine.registerInstructionObserver((event) => observed.push(event));
  const step = () => engine.step({ includeSnapshot: false, includeRuntimeEvent: true }).runtimeEvent;
  const call = step();
  const callSlot = step();
  const ret = step();
  const returnSlot = step();
  assert.equal(call.controlTransferPending, true);
  assert.notEqual(call.pcAfter, call.controlTransferTarget);
  assert.equal(callSlot.pcAfter, call.controlTransferTarget);
  assert.equal(ret.controlTransferPending, true);
  assert.equal(returnSlot.pcAfter, ret.controlTransferTarget);
  assert.deepEqual(observed.map(({ controlTransferPending }) => controlTransferPending), [true, false, true, false]);
});

function registers(engine) {
  return engine.exportRuntimeState({ includeProgram: false }).registers;
}

test("signed add with a small immediate traps on overflow while addu wraps", async () => {
  for (const [initial, immediate] of [["0x7fffffff", 1], ["0x80000000", -1]]) {
    for (const opcode of ["add", "addu"]) {
      const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
      assert.equal(engine.assemble(`.text
.globl main
main: li $t0, ${initial}
      ${opcode} $t1, $t0, ${immediate}
      li $v0, 10
      syscall
`).ok, true);
      const result = engine.go(20);
      if (opcode === "add") {
        assert.equal(result.exception, true);
        assert.match(result.message, /overflow/i);
        assert.equal(engine.registers[9], 0);
      } else {
        assert.notEqual(result.exception, true);
        assert.equal(engine.registers[9], initial === "0x7fffffff" ? -2147483648 : 2147483647);
      }
    }
  }
});

test("reading zero bytes from standard input completes without requesting input", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(`.text
.globl main
main: li $v0, 14
      li $a0, 0
      la $a1, buffer
      li $a2, 0
      syscall
      li $v0, 10
      syscall
.data
buffer: .space 4
`);
  assert.equal(assembled.ok, true);
  let result = engine.step();
  assert.equal(engine.registers[2], 14);
  for (let index = 0; index < 8 && engine.registers[2] !== 0; index++) {
    result = engine.step();
    assert.notEqual(result.waitingForInput, true);
  }
  assert.equal(engine.registers[2], 0);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.registers[2], 14);
  assert.notEqual(engine.step().waitingForInput, true);
  assert.equal(engine.registers[2], 0);
});

test("cancelling standard input stops execution without reporting an empty read", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  engine.setRuntimeHooks({ readInput: () => ({ cancelled: true }) });
  assert.equal(engine.assemble(`.data
buffer: .space 4
.text
.globl main
main: li $v0, 14
      li $a0, 0
      la $a1, buffer
      li $a2, 4
      syscall
      li $t0, 1
`).ok, true);
  const result = engine.go(20);
  assert.equal(result.done, true);
  assert.equal(result.haltReason, "user");
  assert.equal(engine.registers[8], 0);
});

test("MIDI syscalls forward all voice parameters and preserve sync timing", async () => {
  const engine = await createJavaScriptEngine();
  const tones = [];
  engine.setRuntimeHooks({ midi: (tone) => tones.push({ ...tone }) });

  engine.registers[2] = 31;
  engine.registers[4] = 60;
  engine.registers[5] = 240;
  engine.registers[6] = 40;
  engine.registers[7] = 96;
  const asynchronous = engine.executeSyscall();
  assert.equal(asynchronous.sleepMs || 0, 0);
  assert.deepEqual(tones[0], {
    service: 31,
    pitch: 60,
    duration: 240,
    instrument: 40,
    volume: 96
  });

  engine.registers[2] = 33;
  engine.registers[4] = -1;
  engine.registers[5] = -1;
  engine.registers[6] = 128;
  engine.registers[7] = 128;
  const synchronous = engine.executeSyscall();
  assert.equal(synchronous.sleepMs, 1000);
  assert.deepEqual(tones[1], {
    service: 33,
    pitch: 60,
    duration: 1000,
    instrument: 0,
    volume: 100
  });
});

test("runtime snapshots identify each fresh machine lifecycle", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const initialRevision = engine.getSnapshot().runtimeRevision;
  const source = `
.text
main:
  nop
`;

  assert.equal(engine.assemble(source, { sourceName: "revision-one.s" }).ok, true);
  const firstAssemblyRevision = engine.getSnapshot().runtimeRevision;
  assert.notEqual(firstAssemblyRevision, initialRevision);

  assert.equal(engine.assemble(source, { sourceName: "revision-two.s" }).ok, true);
  const fullSnapshot = engine.getSnapshot();
  const secondAssemblyRevision = fullSnapshot.runtimeRevision;
  assert.notEqual(secondAssemblyRevision, firstAssemblyRevision);

  const compactSnapshot = engine.getSnapshot({
    includeTextRows: false,
    includeLabels: false
  });
  assert.equal(compactSnapshot.textRowsIncluded, false);
  assert.equal(compactSnapshot.textRowCount, fullSnapshot.textRows.length);
  assert.deepEqual(Array.from(compactSnapshot.textRows), []);
  assert.equal(compactSnapshot.labelsIncluded, false);
});

test("data directives, labels, and load instructions work together", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.data
value:   .word 0x12345678
message: .asciiz "OK"
.text
.globl main
main:
  la   $t0, value
  lw   $t1, 0($t0)
  la   $t2, message
  lbu  $t3, 0($t2)
  lbu  $t4, 1($t2)
  li   $v0, 10
  syscall
`;

  const assembled = engine.assemble(source, { sourceName: "data-labels.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const result = engine.go(100);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);

  const state = registers(engine);
  assert.equal(state[9] | 0, 0x12345678);
  assert.equal(state[11] | 0, "O".charCodeAt(0));
  assert.equal(state[12] | 0, "K".charCodeAt(0));
  assert.equal(engine.readWord(state[8] >>> 0) >>> 0, 0x12345678);
});

test("assembler separates string literals and comments after escaped backslashes", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(String.raw`
.data
message: .asciiz "C:\\", "a\"#b", "" # trailing comment
.text
main:
  la $t0, message
  li $v0, 10
  syscall
`);
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors));
  assert.equal(engine.go(20).done, true);
  const base = registers(engine)[8] >>> 0;
  const expected = Array.from('C:\\\0a"#b\0\0', value => value.charCodeAt(0));
  assert.deepEqual(expected.map((_, offset) => engine.readByte(base + offset)), expected);
});

test("assembler preserves punctuation in character operands and repeated data", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(String.raw`
.eqv HASH 35
.macro load_char (%char, %reg)
  li %reg, %char
.end_macro
.data
punctuation: .byte '_', ',', '(', ')', '#', ' ', '\\', HASH, ':' : 2
.text
main:
  la $t0, punctuation
  li $t1, '_'
  addiu $t2, $zero, ','
  load_char ('\\', $t3)
  li $v0, 10
  syscall
`);
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors));
  assert.equal(engine.go(30).done, true);
  const state = registers(engine);
  const expected = Array.from('_,()# \\#::', value => value.charCodeAt(0));
  assert.deepEqual(expected.map((_, offset) => engine.readByte((state[8] >>> 0) + offset)), expected);
  assert.deepEqual(Array.from(state.slice(9, 12)), [95, 44, 92]);
});

test("program arguments split after an even run of backslashes without decoding bytes", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(".text\nmain: nop", {
    programArgumentsEnabled: true,
    programArguments: String.raw`"two words" "C:\work\\" next 'say \'hello\'' tail`
  });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors));
  const [argc, argv] = registers(engine).slice(4, 6);
  const expected = ["two words", "C:\\work\\\\", "next", "say \\'hello\\'", "tail"];
  assert.equal(argc, expected.length);
  assert.deepEqual(expected.map((_, index) => (
    engine.readNullTerminatedString(engine.readWord((argv >>> 0) + index * 4) >>> 0)
  )), expected);
  assert.equal(engine.readWord((argv >>> 0) + argc * 4), 0);
});

test("print syscalls emit the expected run I/O stream", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.text
main:
  li $a0, 42
  li $v0, 1
  syscall
  li $a0, 10
  li $v0, 11
  syscall
  li $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "syscall-output.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  let output = "";
  for (let index = 0; index < 30 && !engine.getSnapshot().halted; index += 1) {
    const result = engine.step({ includeSnapshot: false });
    assert.equal(result.ok, true);
    if (result.runIo) output += result.message;
  }
  assert.equal(output, "42\n");
  assert.equal(engine.getSnapshot().halted, true);
});

test("backstep restores registers, memory, program counter, and step count", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 20 } });
  const source = `
.text
main:
  addi $t0, $zero, 1
  addi $t0, $t0, 2
  sw   $t0, 0($sp)
  li   $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "backstep.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const stackAddress = registers(engine)[29] >>> 0;

  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  const storePc = engine.getSnapshot().pc >>> 0;
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.readWord(stackAddress), 3);

  const undoStore = engine.backstep();
  assert.equal(undoStore.ok, true);
  assert.equal(engine.readWord(stackAddress), 0);
  assert.equal(engine.getSnapshot().pc >>> 0, storePc);
  assert.equal(engine.getSnapshot().steps, 2);
  assert.equal(registers(engine)[8], 3);

  const undoAdd = engine.backstep();
  assert.equal(undoAdd.ok, true);
  assert.equal(registers(engine)[8], 1);
  assert.equal(engine.getSnapshot().steps, 1);
});

test("backstep history retains inverse deltas instead of full machine snapshots", async () => {
  const engine = await createJavaScriptEngine({
    settings: {
      startAtMain: true,
      maxBacksteps: 100
    }
  });
  const source = `
.text
main:
  addiu $t0, $zero, 1
  addiu $t1, $zero, 2
  sw    $t1, 0($sp)
  nop
`;
  const assembled = engine.assemble(source, { sourceName: "delta-history.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  const first = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(first.ok, true);
  assert.equal(first.runtimeEvent.type, "instruction");
  assert.equal(first.runtimeEvent.opcode, "addiu");
  assert.deepEqual(Array.from(first.runtimeEvent.instructionTokens), ["addiu", "$8", "$0", "1"]);
  assert.deepEqual(Array.from(first.runtimeEvent.instructionOperands), ["$8", "$0", "1"]);
  assert.equal(Object.isFrozen(first.runtimeEvent.instructionTokens), true);
  assert.equal(Object.isFrozen(first.runtimeEvent.instructionOperands), true);
  assert.deepEqual(Array.from(first.runtimeEvent.registerChanges), [8, 0, 1]);

  const firstJournal = engine.executionHistory.at(0);
  assert.equal(Object.hasOwn(firstJournal, "registers"), false);
  assert.equal(Object.hasOwn(firstJournal, "registerBaseline"), false);
  assert.equal(Object.hasOwn(firstJournal, "cop0Registers"), false);
  assert.equal(Object.hasOwn(firstJournal, "cop1Registers"), false);
  assert.deepEqual(Array.from(firstJournal.r), [8, 0]);
  assert.equal(Object.hasOwn(firstJournal, "c0"), false);
  assert.equal(Object.hasOwn(firstJournal, "c1"), false);
  assert.equal(Object.hasOwn(firstJournal, "ff"), false);
  assert.equal(Object.hasOwn(firstJournal, "m"), false);

  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  const store = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
  assert.equal(store.ok, true);
  assert.equal(store.runtimeEvent.memoryAccesses.some((access) => access.kind === "write"), true);
  const storeJournal = engine.executionHistory.at(2);
  assert.equal(storeJournal.m.length, 2);
  assert.equal(storeJournal.m[0], registers(engine)[29] >>> 0);
  assert.equal(storeJournal.m[1]?.constructor?.name, "Uint8Array");
  assert.equal(storeJournal.m[1].length, 1);

  const snapshot = engine.getSnapshot();
  assert.equal(snapshot.backstepHistoryStartStep, 0);
  assert.equal(snapshot.backstepDepth, 3);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.backstep().ok, true);
  assert.equal(registers(engine)[9], 0);
});

test("backstep deltas preserve the first register value and compact bytes across address wraparound", async () => {
  const { recordIndexedUndo, applyUndoPairs, recordMemoryByte, finishMemoryJournal } = await loadMipsHistory();
  const journal = { captureResources: true, estimatedBytes: 128 };
  const registers = Int32Array.of(0, 18);
  recordIndexedUndo(journal, "r", registers, 1);
  registers[1] = -5;
  recordIndexedUndo(journal, "r", registers, 1);
  assert.deepEqual(Array.from(journal.r), [1, 18]);
  applyUndoPairs(registers, journal.r);
  assert.equal(registers[1], 18);

  recordMemoryByte(journal, 0xffffffff, 23);
  recordMemoryByte(journal, 0, 42);
  recordMemoryByte(journal, 15, 7);
  recordMemoryByte(journal, 0, 9);
  finishMemoryJournal(journal);
  assert.deepEqual([journal.m[0], ...journal.m[1], journal.m[2], ...journal.m[3]], [0xffffffff, 23, 42, 15, 7]);
  assert.equal(journal.memoryChanges, null);
});

test("overlapping memory runs retain the first byte once per address across wraparound", async () => {
  const { recordMemoryByte, finishMemoryJournal } = await loadMipsHistory();
  for (const start of [0x10010000, 0xffffffff]) {
    const journal = { captureResources: true, estimatedBytes: 128 };
    recordMemoryByte(journal, (start + 1) >>> 0, 11);
    recordMemoryByte(journal, start, 5);
    recordMemoryByte(journal, (start + 1) >>> 0, 22);
    recordMemoryByte(journal, (start + 2) >>> 0, 33);
    finishMemoryJournal(journal);

    const saved = new Map();
    for (let index = 0; index < journal.m.length; index += 2) {
      const runStart = journal.m[index];
      journal.m[index + 1].forEach((byte, offset) => {
        const address = (runStart + offset) >>> 0;
        assert.equal(saved.has(address), false);
        saved.set(address, byte);
      });
    }
    assert.deepEqual(saved, new Map([[(start + 1) >>> 0, 11], [start, 5], [(start + 2) >>> 0, 33]]));
  }
});

test("backstep and failing syscalls restore both bytes after overlapping writes", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 4 } });
  assert.equal(engine.assemble(`
.data
bytes: .byte 5, 11
.text
main: li $v0, 5
      syscall
`).ok, true);
  const start = engine.resolveLabelAddress("bytes");
  const read = () => [engine.readByte(start), engine.readByte(start + 1)];
  let fail = false;
  engine.setRuntimeHooks({
    readInput() {
      engine.writeByte(start + 1, 22);
      engine.writeByte(start, 44);
      engine.writeByte(start + 1, 33);
      if (fail) throw new Error("test syscall failure");
      return { value: "42" };
    }
  });

  assert.equal(engine.step().ok, true);
  assert.equal(engine.step().ok, true);
  assert.deepEqual(read(), [44, 33]);
  assert.equal(engine.backstep().ok, true);
  assert.deepEqual(read(), [5, 11]);

  fail = true;
  const result = engine.step();
  assert.equal(result.exception, true);
  assert.match(String(result.message), /test syscall failure/);
  assert.equal((engine.getSnapshot().cop0[13] >>> 2) & 0x1f, 8);
  assert.deepEqual(read(), [5, 11]);
});

test("history accounts for old journals across eviction, shrinking and replay beyond 32-bit step counts", async () => {
  const { ExecutionHistory } = await loadMipsHistory();
  const history = new ExecutionHistory();
  const firstStep = 2 ** 40;
  const oldest = { s: firstStep, r: [1, 5] };
  history.record(oldest, 2);
  assert.ok(oldest.estimatedBytes >= 112);
  history.record({ s: firstStep + 1, estimatedBytes: 10 }, 2);
  assert.equal(history.bytes, oldest.estimatedBytes + 10);
  history.record({ s: firstStep + 2, estimatedBytes: 14 }, 2);
  assert.equal(history.bytes, 24);
  assert.equal(history.startStep(firstStep + 3), firstStep + 1);
  assert.equal(history.pop().s, firstStep + 2);
  assert.equal(history.bytes, 10);
  history.record({ s: firstStep + 2, estimatedBytes: 7 }, 2);
  history.trim(1);
  assert.equal(history.bytes, 7);
  assert.equal(history.record({ s: firstStep + 3 }, 0), false);
  assert.equal(history.bytes, 0);
  assert.equal(history.startStep(firstStep + 4), firstStep + 4);
});

test("inspecting and discarding engine history updates the backstep boundary and byte totals", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 3 } });
  const program = ".text\nmain:\naddiu $t0,$zero,9\nsw $t0,0($sp)\naddiu $t0,$t0,1";
  assert.equal(engine.assemble(program).ok, true);
  for (let step = 0; step < 3; step++) assert.equal(engine.step({ includeSnapshot: false }).ok, true);

  const retained = engine.executionHistory.at(1);
  const total = engine.executionHistoryBytes;
  const removed = engine.discardOldestExecutionHistory();
  assert.equal(engine.executionHistoryBytes, total - removed.estimatedBytes);
  assert.equal(engine.getSnapshot().backstepHistoryStartStep, 1);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.executionHistoryBytes, retained.estimatedBytes);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.backstep().ok, false);
  assert.equal(engine.getSnapshot().steps, 1);

  // A client can reinsert an older compact memory journal that carries no byte estimate.
  const address = engine.registers[29] >>> 0;
  const originalWord = engine.readWord(address);
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  assert.equal(engine.readWord(address), 9);
  engine.clearExecutionHistory();
  const legacy = { ...retained };
  delete legacy.estimatedBytes;
  assert.equal(engine.pushExecutionHistory(legacy), true);
  assert.equal(engine.executionHistoryBytes, engine.estimateCapturedStateBytes(legacy));
  assert.ok(engine.executionHistoryBytes >= legacy.m[1].byteLength);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.readWord(address), originalWord);
  assert.equal(engine.discardOldestExecutionHistory(), null);
  assert.equal(engine.getSnapshot().backstepDepth, 0);
  assert.equal(engine.getBackstepHistoryUsageBytes(), 0);
});

test("long ALU histories remain sparse and bounded per instruction", async () => {
  const engine = await createJavaScriptEngine({
    settings: {
      startAtMain: true,
      maxBacksteps: 20000,
      maxBackstepHistoryBytes: 8 * 1024 * 1024
    }
  });
  const source = `
.text
main:
  li    $t0, 3000
loop:
  addiu $t0, $t0, -1
  bgtz  $t0, loop
  nop
`;
  const assembled = engine.assemble(source, { sourceName: "sparse-history.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const result = engine.go(12000);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);

  assert.ok(engine.executionHistory.length >= 6000);
  assert.ok(engine.getBackstepHistoryUsageBytes() < 2 * 1024 * 1024);
  engine.executionHistory.forEach((journal) => {
    assert.equal(Object.hasOwn(journal, "registerBaseline"), false);
    assert.equal(Object.hasOwn(journal, "registers"), false);
    assert.ok((journal.r?.length ?? 0) <= 2);
  });
});

test.skip("the last 100 instructions remain backsteppable when one journal exceeds the history budget", async () => {
  const input = "x".repeat(72 * 1024);
  const engine = await createJavaScriptEngine({
    settings: {
      startAtMain: true,
      maxBacksteps: 100,
      maxBackstepHistoryBytes: 64 * 1024
    }
  });
  engine.setRuntimeHooks({
    readInput() {
      return input;
    }
  });
  const source = `
.data
buffer: .space 131072
.text
main:
  la   $a0, buffer
  li   $a1, 131072
  li   $v0, 8
  syscall
${Array.from({ length: 99 }, () => "  nop").join("\n")}
`;
  const assembled = engine.assemble(source, { sourceName: "bounded-large-journal.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

  let syscallResult = null;
  for (let index = 0; index < 20; index += 1) {
    const result = engine.step({ includeSnapshot: false, includeRuntimeEvent: true });
    assert.equal(result.ok, true);
    if (result.executedInstruction === "syscall") {
      syscallResult = result;
      break;
    }
  }

  assert.ok(syscallResult);
  const snapshot = engine.getSnapshot();
  assert.equal(snapshot.backstepDepth, snapshot.steps);
  assert.ok(engine.getBackstepHistoryUsageBytes() > 64 * 1024);
  assert.equal(engine.getBackstepHistoryBudgetBytes(), 64 * 1024);
  const bufferAddress = registers(engine)[4] >>> 0;
  assert.equal(engine.readByte(bufferAddress, false), "x".charCodeAt(0));
  assert.equal(engine.readByte(bufferAddress + input.length - 1, false), "x".charCodeAt(0));
  assert.equal(syscallResult.runtimeEvent.memoryAccesses.length, 1);
  assert.ok(syscallResult.runtimeEvent.memoryAccesses[0].accessCount > 68 * 1024);

  for (let index = 0; index < 99; index += 1) {
    assert.equal(engine.step({ includeSnapshot: false, includeMessage: false }).ok, true);
  }
  const fullWindow = engine.getSnapshot();
  assert.equal(fullWindow.backstepDepth, 100);
  assert.equal(fullWindow.backstepHistoryStartStep, snapshot.steps - 1);
  assert.ok(engine.getBackstepHistoryUsageBytes() > 64 * 1024);

  for (let index = 0; index < 100; index += 1) {
    assert.equal(engine.backstep().ok, true);
  }
  assert.equal(engine.readByte(bufferAddress, false), 0);
  assert.equal(engine.readByte(bufferAddress + input.length - 1, false), 0);
  assert.equal(engine.getSnapshot().backstepDepth, 0);
});

test("backstep journal evicts in constant-time order and reports the shared history window", async () => {
  const engine = await createJavaScriptEngine({
    settings: {
      startAtMain: true,
      maxBacksteps: 3,
      maxBackstepHistoryBytes: 1024 * 1024
    }
  });
  const source = `
.text
main:
  addiu $t0, $zero, 1
  addiu $t0, $t0, 1
  addiu $t0, $t0, 1
  addiu $t0, $t0, 1
  addiu $t0, $t0, 1
  nop
`;
  const assembled = engine.assemble(source, { sourceName: "journal-window.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  for (let index = 0; index < 5; index += 1) {
    assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  }

  const snapshot = engine.getSnapshot();
  assert.equal(snapshot.steps, 5);
  assert.equal(snapshot.backstepDepth, 3);
  assert.equal(snapshot.backstepHistoryStartStep, 2);
  assert.equal(engine.executionHistory.peekOldest().s, 2);

  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.getSnapshot().steps, 2);
  assert.equal(engine.backstep().ok, false);
});

test("breakpoints stop before the selected instruction and resume cleanly", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.text
main:
  addi $t0, $zero, 1
  addi $t1, $zero, 2
  li   $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "breakpoint.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const secondInstruction = engine.getSnapshot().textRows[1].address >>> 0;
  assert.equal(engine.toggleBreakpoint(secondInstruction), true);

  const paused = engine.go(20);
  assert.equal(paused.ok, true);
  assert.equal(paused.stoppedOnBreakpoint, true);
  assert.equal(engine.getSnapshot().pc >>> 0, secondInstruction);
  assert.equal(registers(engine)[8], 1);
  assert.equal(registers(engine)[9], 0);

  assert.equal(engine.toggleBreakpoint(secondInstruction), false);
  const resumed = engine.go(20);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.done, true);
  assert.equal(registers(engine)[9], 2);
});

test("delayed branching executes exactly one delay-slot instruction", async () => {
  const source = `
.text
main:
  addi $t0, $zero, 1
  beq  $t0, $t0, target
  addi $t1, $zero, 7
  addi $t1, $zero, 99
target:
  addi $t2, $zero, 3
  li   $v0, 10
  syscall
`;
  const normal = await createJavaScriptEngine({ settings: { startAtMain: true, delayedBranching: false } });
  const delayed = await createJavaScriptEngine({ settings: { startAtMain: true, delayedBranching: true } });
  assert.equal(normal.assemble(source, { sourceName: "branch-normal.s" }).ok, true);
  assert.equal(delayed.assemble(source, { sourceName: "branch-delayed.s" }).ok, true);
  assert.equal(normal.go(50).done, true);
  assert.equal(delayed.go(50).done, true);
  assert.equal(registers(normal)[9], 0);
  assert.equal(registers(delayed)[9], 7);
  assert.equal(registers(delayed)[10], 3);
});

test("memory alignment, text protection, and configured capacity are enforced", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxMemoryBytes: 4, selfModifyingCode: false } });
  assert.throws(() => engine.writeWord(0x10010001, 1), /aligned|alignment/i);
  assert.throws(() => engine.writeWord(0x00400000, 1), /self-modifying/i);

  engine.writeWord(0x10010000, 0x01020304);
  assert.equal(engine.readWord(0x10010000) >>> 0, 0x01020304);
  assert.throws(() => engine.writeByte(0x10010004, 1), /memory limit exceeded/i);
});

test("reserved heap and sparse memory share one global capacity limit", async () => {
  const engine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 8, selfModifyingCode: false }
  });
  const state = engine.exportRuntimeState({ includeProgram: false });
  const heapBase = state.memoryMap.heapBase >>> 0;
  const dataBase = state.memoryMap.dataBase >>> 0;

  assert.equal(engine.reserveHeapBytes(8, 1), heapBase);
  assert.equal(engine.getAccountedMemoryUsageBytes(), 8);
  engine.writeDoubleWords(heapBase, 0x04030201, 0x08070605);
  assert.equal(engine.getAccountedMemoryUsageBytes(), 8);
  assert.throws(() => engine.writeByte(dataBase, 1), /memory limit exceeded/i);
  assert.equal(engine.readByte(dataBase, false), 0);
  assert.equal(engine.getAccountedMemoryUsageBytes(), 8);

  const restoredEngine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 8, selfModifyingCode: false }
  });
  restoredEngine.importRuntimeState(engine.exportRuntimeState());
  assert.equal(restoredEngine.getAccountedMemoryUsageBytes(), 8);
  assert.throws(() => restoredEngine.writeByte(dataBase, 1), /memory limit exceeded/i);

  const overlappingEngine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 1, selfModifyingCode: false }
  });
  const overlappingHeapBase = overlappingEngine
    .exportRuntimeState({ includeProgram: false })
    .memoryMap.heapBase >>> 0;
  overlappingEngine.writeByte(overlappingHeapBase, 0xaa);
  assert.equal(overlappingEngine.reserveHeapBytes(1, 1), overlappingHeapBase);
  assert.equal(overlappingEngine.getAccountedMemoryUsageBytes(), 1);
});

test("backstep restores heap memory accounting after undoing a store", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 20, selfModifyingCode: false }
  });
  const source = `
.text
main:
  li   $v0, 9
  li   $a0, 4
  syscall
  move $t0, $v0
  li   $t1, 0x01020304
  sw   $t1, 0($t0)
  li   $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "heap-backstep-accounting.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const initialState = engine.exportRuntimeState({ includeProgram: false });
  const heapBase = initialState.memoryMap.heapBase >>> 0;
  const dataBase = initialState.memoryMap.dataBase >>> 0;
  const initialUsage = engine.getAccountedMemoryUsageBytes();
  engine.setSettings({ maxMemoryBytes: initialUsage + 4 });

  for (let index = 0; index < 20 && engine.readWord(heapBase) === 0; index += 1) {
    assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  }
  assert.equal(engine.readWord(heapBase) >>> 0, 0x01020304);
  assert.equal(engine.getAccountedMemoryUsageBytes(), initialUsage + 4);

  const undone = engine.backstep();
  assert.equal(undone.ok, true);
  assert.equal(engine.readWord(heapBase) >>> 0, 0);
  assert.equal(engine.getAccountedMemoryUsageBytes(), initialUsage + 4);
  assert.throws(() => engine.writeByte(dataBase, 1), /memory limit exceeded/i);
});

test("failed multi-byte stores are atomic at the memory limit", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxMemoryBytes: 3, selfModifyingCode: false } });
  let observedWrites = 0;
  engine.registerMemoryObserver({
    start: 0x10010000,
    end: 0x10010003,
    onWrite() {
      observedWrites += 1;
    }
  });

  assert.throws(() => engine.writeWord(0x10010000, 0x01020304), /memory limit exceeded/i);
  assert.equal(engine.readWord(0x10010000) >>> 0, 0);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 0);
  assert.equal(engine.getSnapshot().lastMemoryWriteAddress, null);
  assert.equal(observedWrites, 0);

  engine.writeWord(0x10010000, 0x00030201);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 3);
  engine.writeWord(0x10010000, 0x03020100);
  assert.equal(engine.readWord(0x10010000) >>> 0, 0x03020100);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 3);
  engine.writeWord(0x10010000, 0x00030201);
  assert.equal(engine.readWord(0x10010000) >>> 0, 0x00030201);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 3);

  const halfEngine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 1, selfModifyingCode: false }
  });
  assert.throws(() => halfEngine.writeHalf(0x10010000, 0x0102), /memory limit exceeded/i);
  assert.equal(halfEngine.readHalf(0x10010000), 0);
  assert.equal(halfEngine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 0);

  const doubleEngine = await createJavaScriptEngine({
    settings: { maxMemoryBytes: 7, selfModifyingCode: false }
  });
  assert.throws(
    () => doubleEngine.writeDoubleWords(0x10010000, 0x04030201, 0x08070605),
    /memory limit exceeded/i
  );
  assert.equal(doubleEngine.readWord(0x10010000) >>> 0, 0);
  assert.equal(doubleEngine.readWord(0x10010004) >>> 0, 0);
  assert.equal(doubleEngine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 0);
});

test("unaligned SWL and SWR stores are atomic when capacity is exhausted", async () => {
  for (const opcode of ["swl", "swr"]) {
    for (let offset = 0; offset < 4; offset += 1) {
      const storeWidth = opcode === "swl" ? offset + 1 : 4 - offset;
      const engine = await createJavaScriptEngine({
        settings: { startAtMain: true, selfModifyingCode: false }
      });
      const source = `
.text
main:
  li $t0, 0x10010000
  li $t1, 0x01020304
  ${opcode} $t1, ${offset}($t0)
  li $v0, 10
  syscall
`;
      const assembled = engine.assemble(source, { sourceName: `${opcode}-atomic.s` });
      assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
      const initialMemoryUsage = engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes;
      engine.setSettings({
        maxMemoryBytes: engine.getAccountedMemoryUsageBytes() + storeWidth - 1
      });

      const result = engine.go(30);
      assert.equal(result.ok, true);
      assert.equal(result.done, true);
      assert.equal(result.exception, true);
      assert.match(result.message, /memory limit exceeded/i);
      assert.equal(engine.readWord(0x10010000) >>> 0, 0);
      assert.equal(
        engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes,
        initialMemoryUsage
      );
    }
  }
});

test("unaligned stores preserve byte layout and notify observers after the full store", async () => {
  const baseAddress = 0x10010000;
  const cases = [
    ["swl", 0, 0x00000001, [[baseAddress, 1]]],
    ["swl", 1, 0x00000102, [[baseAddress + 1, 1], [baseAddress, 2]]],
    ["swl", 2, 0x00010203, [[baseAddress + 2, 1], [baseAddress + 1, 2], [baseAddress, 3]]],
    ["swl", 3, 0x01020304, [[baseAddress + 3, 1], [baseAddress + 2, 2], [baseAddress + 1, 3], [baseAddress, 4]]],
    ["swr", 0, 0x01020304, [[baseAddress, 4], [baseAddress + 1, 3], [baseAddress + 2, 2], [baseAddress + 3, 1]]],
    ["swr", 1, 0x02030400, [[baseAddress + 1, 4], [baseAddress + 2, 3], [baseAddress + 3, 2]]],
    ["swr", 2, 0x03040000, [[baseAddress + 2, 4], [baseAddress + 3, 3]]],
    ["swr", 3, 0x04000000, [[baseAddress + 3, 4]]]
  ];

  for (const [opcode, offset, expectedWord, expectedWrites] of cases) {
    const engine = await createJavaScriptEngine({
      settings: { startAtMain: true, selfModifyingCode: false }
    });
    const source = `
.text
main:
  li $t0, 0x10010000
  li $t1, 0x01020304
  ${opcode} $t1, ${offset}($t0)
  li $v0, 10
  syscall
`;
    const assembled = engine.assemble(source, { sourceName: `${opcode}-${offset}-layout.s` });
    assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));

    const observedWrites = [];
    engine.registerMemoryObserver({
      start: baseAddress,
      end: baseAddress + 3,
      onWrite(event) {
        observedWrites.push([
          event.address >>> 0,
          event.value & 0xff,
          engine.readWord(baseAddress) >>> 0
        ]);
      }
    });

    const result = engine.go(30);
    assert.equal(result.done, true);
    assert.equal(result.exception, false);
    assert.equal(engine.readWord(baseAddress) >>> 0, expectedWord);
    assert.deepEqual(
      observedWrites,
      expectedWrites.map(([address, value]) => [address, value, expectedWord])
    );
  }
});

test("synchronous instruction observers participate in the same atomic backstep journal", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxBacksteps: 16 } });
  const source = `
.text
.globl main
main:
  lui $t0, 0x1001
  ori $t1, $zero, 1
  sw $t1, 0($t0)
  nop
`;
  const assembled = engine.assemble(source);
  assert.equal(assembled.ok, true);

  const base = 0x10010000;
  const detach = engine.registerInstructionObserver((detail) => {
    if (String(detail.executedInstruction).trim().startsWith("sw ")) {
      engine.writeByte(base + 4, 0x7f);
    }
  });

  let storeResult = null;
  while (!engine.halted) {
    const result = engine.step({ includeSnapshot: false });
    if (String(result.executedInstruction).trim().startsWith("sw ")) {
      storeResult = result;
      break;
    }
  }

  assert.ok(storeResult);
  assert.equal(engine.readWord(base) >>> 0, 1);
  assert.equal(engine.readByte(base + 4, false), 0x7f);
  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.readWord(base) >>> 0, 0);
  assert.equal(engine.readByte(base + 4, false), 0);
  detach();
});

test("LDC1 and SDC1 preserve little-endian double word order", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.data
.align 3
input:  .double 1.0
result: .space 8
.text
main:
  la    $t0, input
  ldc1  $f0, 0($t0)
  add.d $f2, $f0, $f0
  la    $t1, result
  sdc1  $f2, 0($t1)
  li    $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "cop1-double-word-order.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const labels = new Map(
    engine.exportRuntimeState().labels.map((entry) => [entry.label, entry.address >>> 0])
  );
  const resultAddress = labels.get("result");
  assert.equal(Number.isFinite(resultAddress), true);

  const result = engine.go(30);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(result.exception, false);
  assert.equal(engine.readWord(resultAddress) >>> 0, 0x00000000);
  assert.equal(engine.readWord((resultAddress + 4) >>> 0) >>> 0, 0x40000000);
});

test("SDC1 stores the even FPR as the low word", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.data
.align 3
result: .space 8
.text
main:
  la    $t0, result
  li    $t1, 0x55667788
  mtc1  $t1, $f0
  li    $t1, 0x11223344
  mtc1  $t1, $f1
  sdc1  $f0, 0($t0)
  li    $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "cop1-sdc1-word-order.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const labels = new Map(
    engine.exportRuntimeState().labels.map((entry) => [entry.label, entry.address >>> 0])
  );
  const resultAddress = labels.get("result");
  assert.equal(Number.isFinite(resultAddress), true);

  const result = engine.go(30);
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(result.exception, false);
  assert.equal(engine.readWord(resultAddress) >>> 0, 0x55667788);
  assert.equal(engine.readWord((resultAddress + 4) >>> 0) >>> 0, 0x11223344);
});

test("sbrk cannot bypass the configured memory limit through signed overflow", async () => {
  const engine = await createJavaScriptEngine({
    settings: {
      startAtMain: true,
      maxMemoryBytes: 1024
    }
  });
  const source = `
.text
main:
  li $v0, 9
  li $a0, 1
  syscall
  move $s0, $v0
  li $v0, 9
  li $a0, 0x7fffffff
  syscall
  li $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "sbrk-limit-overflow.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const initialState = engine.exportRuntimeState({ includeProgram: false });
  const heapBase = initialState.memoryMap.heapBase >>> 0;

  const result = engine.go(30);
  const finalState = engine.exportRuntimeState({ includeProgram: false });
  assert.equal(result.ok, true);
  assert.equal(result.done, true);
  assert.equal(result.exception, true);
  assert.match(result.message, /memory limit exceeded|heap address space exceeded/i);
  assert.equal(registers(engine)[16] >>> 0, heapBase);
  assert.equal(finalState.heapPointer >>> 0, (heapBase + 1) >>> 0);
  assert.ok(finalState.memoryUsageBytes <= finalState.maxMemoryBytes);
  assert.ok(engine.getAccountedMemoryUsageBytes() <= engine.getMaxMemoryBytes());
});

test("go respects its execution budget without falsely halting the program", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.text
main:
  addi $t0, $t0, 1
  j main
`;
  const assembled = engine.assemble(source, { sourceName: "execution-budget.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const result = engine.go(5);
  assert.equal(result.ok, true);
  assert.equal(result.done, false);
  assert.equal(result.stepLimitReached, true);
  assert.equal(result.waitingForInput, false);
  assert.equal(result.exception, false);
  assert.equal(result.haltReason, null);
  assert.equal(result.stepsExecuted, 5);
  assert.equal(engine.getSnapshot().steps, 5);
  assert.equal(registers(engine)[8], 3);
});

test("go reports waiting, exception, and halt reasons without ambiguity", async () => {
  const waitingEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  waitingEngine.setRuntimeHooks({
    readInput: () => ({ wait: true, message: "Waiting in regression test." })
  });
  const waitingSource = `
.text
main:
  li $v0, 5
  syscall
  li $v0, 10
  syscall
`;
  assert.equal(waitingEngine.assemble(waitingSource, { sourceName: "waiting.s" }).ok, true);
  const waiting = waitingEngine.go(20);
  assert.equal(waiting.ok, true);
  assert.equal(waiting.done, false);
  assert.equal(waiting.waitingForInput, true);
  assert.equal(waiting.exception, false);
  assert.equal(waiting.haltReason, null);
  assert.equal(waiting.stepLimitReached, false);
  assert.equal(waiting.stepsExecuted, 1);

  const exceptionEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const exceptionSource = `
.text
main:
  lw $t0, 1($zero)
  li $v0, 10
  syscall
`;
  assert.equal(exceptionEngine.assemble(exceptionSource, { sourceName: "exception.s" }).ok, true);
  const exception = exceptionEngine.go(20);
  assert.equal(exception.ok, true);
  assert.equal(exception.done, true);
  assert.equal(exception.exception, true);
  assert.equal(exception.waitingForInput, false);
  assert.equal(exception.haltReason, null);
  assert.equal(exception.stepLimitReached, false);
  assert.equal(exception.stepsExecuted, 1);

  const exitEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const exitSource = `
.text
main:
  li $v0, 10
  syscall
`;
  assert.equal(exitEngine.assemble(exitSource, { sourceName: "exit.s" }).ok, true);
  const exited = exitEngine.go(20);
  assert.equal(exited.ok, true);
  assert.equal(exited.done, true);
  assert.equal(exited.exception, false);
  assert.equal(exited.haltReason, "exit");
  assert.equal(exited.stepLimitReached, false);
  assert.equal(exited.stepsExecuted, 2);
});

test("preparing saved state counts sparse heap and non-heap bytes without changing the machine", async () => {
  const map = { textBase: 0x400000, heapBase: 0x10040000, stackPointer: 0x7fffeffc };
  const { WebMarsModules } = await loadScripts(["assets/js/app-modules/00-mips-runtime-state.js"], { Map });
  const codec = WebMarsModules.createMipsRuntimeState({ memoryMapFields: Object.keys(map) });
  const machine = {
    memoryMap: map, registers: new Int32Array(34), cop0Registers: new Int32Array(32),
    cop1Registers: new Int32Array(32), fpuConditionFlags: new Uint8Array(8)
  };
  const snapshot = {
    assembled: true, halted: false, pc: map.textBase, steps: 0, heapPointer: map.heapBase + 8,
    registers: Array(34).fill(0), textRows: [],
    memoryWords: [[map.heapBase, -1], [map.heapBase, 0x02000100], [0xfffffffc, 0x80000000]]
  };
  const prepared = codec.prepareImport(snapshot, {}, machine);
  assert.deepEqual(Array.from(prepared.memoryBytes, ([address, byte]) => [address, byte]), [
    [map.heapBase + 1, 1], [map.heapBase + 3, 2], [0xffffffff, 128]
  ]);
  assert.equal(prepared.heapMappedBytes, 2);
  assert.equal(prepared.accountedBytes, 9);
  assert.equal(machine.registers[29], 0);
  assert.equal(machine.memoryMap, map);

  const inMemory = { ...snapshot, memoryWords: new Map(snapshot.memoryWords) };
  assert.deepEqual(Array.from(codec.prepareImport(inMemory, {}, machine).memoryBytes), Array.from(prepared.memoryBytes));
  for (const patch of [
    { memoryWords: [[map.heapBase + 1, 1]] }, { memoryMap: { heapBase: -1 } },
    { cop0: [0] }, { fpuFlags: Array(8).fill(2) }, { openFiles: {} }, { labels: {} }
  ]) {
    assert.equal(codec.prepareImport({ ...snapshot, ...patch }, {}, machine), null);
  }
});

test("partial imports can retain the running program, its breakpoints and its memory map", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(engine.assemble(".text\nmain: addiu $t0, $zero, 7\nnop").ok, true);
  const initial = engine.exportRuntimeState();
  engine.toggleBreakpoint(initial.pc);
  const saved = engine.exportRuntimeState({ includeProgram: false, includeBreakpoints: false });
  delete saved.textRows;
  saved.memoryMap = { textBase: 0x2000 };
  saved.breakpoints = [];
  saved.breakpointsEnabled = false;
  saved.registers[0] = 123;
  saved.registers[9] = 0xffffffff;
  saved.fpuFlags = [true, false, 1, 0, true, 0, 0, 1];
  saved.randomStreams = [[1, -1], [2, 0x1000000000000], [3, 42]];
  assert.equal(engine.importRuntimeState(saved), false);
  assert.equal(engine.importRuntimeState(saved, {
    preserveProgram: true, preserveBreakpoints: true, preserveMemoryMap: true
  }), true);
  const restored = engine.exportRuntimeState({ includeExecutionPlan: true });
  assert.equal(restored.source, initial.source);
  assert.deepEqual(restored.textRows, initial.textRows);
  assert.equal(restored.executionPlan.length, 2);
  assert.deepEqual(restored.memoryMap, initial.memoryMap);
  assert.deepEqual(Array.from(restored.breakpoints), [initial.pc]);
  assert.equal(restored.breakpointsEnabled, true);
  assert.equal(restored.registers[0], 0);
  assert.equal(restored.registers[9], -1);
  assert.deepEqual(Array.from(restored.fpuFlags), [1, 0, 1, 0, 1, 0, 0, 1]);
  assert.deepEqual(Array.from(restored.randomStreams, (entry) => Array.from(entry)), [[3, 42]]);
  assert.equal(engine.toggleBreakpoint(initial.pc), false);
  engine.step();
  assert.equal(engine.exportRuntimeState().registers[8], 7);
});

test("restoring HI and LO resumes signed and unsigned arithmetic and starts a new backstep window", async () => {
  const original = await createJavaScriptEngine();
  const source = `
.text
  addiu $t0, $zero, -3
  addiu $t1, $zero, 4
  mult  $t0, $t1
  madd  $t0, $t1
  multu $t0, $t1
  divu  $t0, $t1
  div   $t0, $t1
  nop
`;
  const assembly = original.assemble(source);
  assert.equal(assembly.ok, true, JSON.stringify(assembly.errors));
  for (let i = 0; i < 3; i += 1) assert.equal(original.step().ok, true);
  const saved = JSON.parse(JSON.stringify(original.exportRuntimeState()));
  assert.deepEqual(saved.registers.slice(32), [-1, -12]);

  const restored = await createJavaScriptEngine();
  assert.equal(restored.importRuntimeState(saved), true);
  assert.equal(restored.exportRuntimeState().backstepDepth, 0);
  for (const expected of [[-1, -24], [3, -12], [1, 1073741823], [-3, 0]]) {
    assert.equal(restored.step().ok, true);
    assert.deepEqual(Array.from(restored.exportRuntimeState().registers.slice(32)), expected);
  }
  for (let i = 0; i < 4; i += 1) assert.equal(restored.backstep().ok, true);
  const rewound = restored.exportRuntimeState();
  assert.equal(rewound.pc, saved.pc);
  assert.equal(rewound.steps, saved.steps);
  assert.deepEqual(Array.from(rewound.registers), saved.registers);
});

test("runtime state can be exported, changed, and restored", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const source = `
.text
main:
  addi $t0, $zero, 5
  addi $t0, $t0, 6
  li   $v0, 10
  syscall
`;
  const assembled = engine.assemble(source, { sourceName: "state-roundtrip.s" });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  assert.equal(engine.step({ includeSnapshot: false }).ok, true);
  const saved = engine.exportRuntimeState();
  const savedPc = engine.getSnapshot().pc >>> 0;
  assert.equal(registers(engine)[8], 5);

  assert.equal(engine.go(20).done, true);
  assert.equal(registers(engine)[8], 11);
  engine.importRuntimeState(saved);
  assert.equal(engine.getSnapshot().pc >>> 0, savedPc);
  assert.equal(engine.getSnapshot().halted, false);
  assert.equal(registers(engine)[8], 5);
  assert.equal(engine.go(20).done, true);
  assert.equal(registers(engine)[8], 11);
});

test("runtime state JSON roundtrip preserves services, files, arguments, images, and breakpoints", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, selfModifyingCode: true } });
  const source = `
.text
main:
  nop
`;
  assert.equal(engine.assemble(source, { sourceName: "complete-runtime-state.s" }).ok, true);
  const mainAddress = engine.getSnapshot().pc >>> 0;
  assert.equal(engine.toggleBreakpoint(mainAddress), true);
  const dynamicAddress = mainAddress + 4;
  engine.writeWord(dynamicAddress, 0);

  engine.randomStreams.set(7, 0x12345678);
  engine.openFiles.set(3, {
    fd: 3,
    name: "cursor.txt",
    flag: 0,
    cursor: 2,
    stdio: false,
    data: Uint8Array.from([97, 98, 99, 100, 101, 102])
  });
  engine.virtualFileSystem.set("cursor.txt", Uint8Array.from([97, 98, 99, 100, 101, 102]));
  engine.stdinClosed = true;
  engine.argsRegistry = [{ kind: "int", name: "count", address: 0x10010000 }];
  engine.lastProgramArguments = ["-count", "12", "tail"];
  const firstImageHandle = engine.createImageHandle(2, 3, 0x10011000, "image.json");

  const saved = JSON.parse(JSON.stringify(engine.exportRuntimeState()));
  assert.deepEqual(saved.breakpoints, [mainAddress]);
  assert.deepEqual(saved.zeroTextWords, [dynamicAddress]);
  assert.equal(saved.openFiles.find(([fd]) => fd === 3)[1].cursor, 2);
  assert.deepEqual(saved.openFiles.find(([fd]) => fd === 3)[1].data, [97, 98, 99, 100, 101, 102]);

  engine.randomStreams.set(7, 0);
  engine.openFiles.get(3).cursor = 6;
  engine.virtualFileSystem.set("cursor.txt", Uint8Array.from([120]));
  engine.stdinClosed = false;
  engine.argsRegistry = [];
  engine.lastProgramArguments = [];
  engine.imageHandles.clear();
  assert.equal(engine.toggleBreakpoint(mainAddress), false);
  engine.writeWord(dynamicAddress, 1);

  assert.equal(engine.importRuntimeState(saved), true);
  assert.deepEqual(Array.from(engine.exportRuntimeState().zeroTextWords), [dynamicAddress]);
  assert.equal(engine.readWord(dynamicAddress), 0);
  assert.equal(engine.randomStreams.get(7) >>> 0, 0x12345678);
  assert.equal(engine.openFiles.get(3).cursor, 2);
  assert.deepEqual(Array.from(engine.openFiles.get(3).data), [97, 98, 99, 100, 101, 102]);
  assert.deepEqual(Array.from(engine.getVirtualFileBytes("cursor.txt")), [97, 98, 99, 100, 101, 102]);
  assert.equal(engine.stdinClosed, true);
  assert.equal(engine.argsRegistry[0].name, "count");
  assert.deepEqual(Array.from(engine.lastProgramArguments), ["-count", "12", "tail"]);
  assert.equal(engine.getImageHandle(firstImageHandle).width, 2);
  assert.equal(engine.getImageHandle(firstImageHandle).height, 3);
  assert.notEqual(engine.createImageHandle(1, 1, 0x10012000), firstImageHandle);
  assert.equal(
    engine.getSnapshot().textRows.find((row) => (row.address >>> 0) === mainAddress)?.breakpoint,
    true
  );

  const withoutBreakpoints = engine.exportRuntimeState({ includeBreakpoints: false });
  assert.equal(Object.hasOwn(withoutBreakpoints, "breakpoints"), false);
  engine.importRuntimeState(withoutBreakpoints);
  assert.equal(engine.getSnapshot().textRows[0].breakpoint, true);
  engine.importRuntimeState({ ...withoutBreakpoints, breakpoints: [] });
  assert.equal(engine.getSnapshot().textRows[0].breakpoint, false);

  engine.randomStreams.set(1, 1);
  engine.openFiles.set(3, {
    fd: 3,
    name: "legacy.txt",
    flag: 0,
    cursor: 1,
    stdio: false,
    data: Uint8Array.from([1])
  });
  engine.stdinClosed = true;
  engine.argsRegistry = [{ kind: "flag", name: "legacy", address: 1 }];
  engine.imageHandles.set(firstImageHandle, {
    id: firstImageHandle,
    width: 1,
    height: 1,
    dataAddress: 0,
    path: ""
  });
  const legacySnapshot = { ...withoutBreakpoints };
  delete legacySnapshot.randomStreams;
  delete legacySnapshot.openFiles;
  delete legacySnapshot.stdinClosed;
  delete legacySnapshot.argsRegistry;
  delete legacySnapshot.lastProgramArguments;
  delete legacySnapshot.imageHandles;
  delete legacySnapshot.nextImageHandleId;
  delete legacySnapshot.zeroTextWords;
  assert.equal(engine.importRuntimeState(legacySnapshot), true);
  assert.equal(engine.exportRuntimeState().zeroTextWords, undefined);
  assert.equal(engine.randomStreams.size, 0);
  assert.deepEqual(Array.from(engine.openFiles.keys()), [0, 1, 2]);
  assert.equal(engine.stdinClosed, false);
  assert.equal(engine.argsRegistry.length, 0);
  assert.equal(engine.lastProgramArguments.length, 0);
  assert.equal(engine.imageHandles.size, 0);
  assert.equal(engine.nextImageHandleId, 1);
});

test("random streams resume from the exact exported state", async () => {
  const engine = await createJavaScriptEngine();
  engine.registers[4] = 7;
  engine.registers[5] = 12345;
  engine.registers[2] = 40;
  assert.equal(engine.executeSyscall().exception, undefined);

  engine.registers[2] = 41;
  assert.equal(engine.executeSyscall().exception, undefined);
  const saved = JSON.parse(JSON.stringify(engine.exportRuntimeState()));

  engine.registers[2] = 41;
  assert.equal(engine.executeSyscall().exception, undefined);
  const expectedNextValue = engine.registers[4] | 0;

  engine.importRuntimeState(saved);
  engine.registers[2] = 41;
  assert.equal(engine.executeSyscall().exception, undefined);
  assert.equal(engine.registers[4] | 0, expectedNextValue);
});

test("float and double input syscalls require the whole value to be valid", async () => {
  for (const service of [6, 7]) {
    const invalid = await createJavaScriptEngine({ settings: { startAtMain: true } });
    invalid.setRuntimeHooks({ readInput: () => "1.25garbage" });
    const invalidSource = `
.text
main:
  li $v0, ${service}
  syscall
`;
    assert.equal(invalid.assemble(invalidSource, { sourceName: `invalid-float-${service}.s` }).ok, true);
    const invalidResult = invalid.go(10);
    const invalidState = invalid.exportRuntimeState({ includeProgram: false });
    assert.equal(invalidResult.done, true);
    assert.equal(invalidResult.exception, true);
    assert.equal(((invalidState.cop0[13] >>> 2) & 0x1f), 8);
    assert.match(invalidResult.message, service === 6 ? /invalid float input/i : /invalid double input/i);

    const valid = await createJavaScriptEngine({ settings: { startAtMain: true } });
    valid.setRuntimeHooks({ readInput: () => " -1.25e+2 " });
    assert.equal(valid.assemble(invalidSource, { sourceName: `valid-float-${service}.s` }).ok, true);
    const validResult = valid.go(10);
    assert.equal(validResult.exception, false);
    assert.equal(validResult.haltReason, "cliff");
    assert.equal(service === 6 ? valid.getFloat32(0) : valid.getFloat64(0), -125);
  }

  for (const service of [52, 53]) {
    const dialog = await createJavaScriptEngine({ settings: { startAtMain: true } });
    dialog.setRuntimeHooks({ readInput: () => "1.25garbage" });
    const source = `
.text
main:
  li $v0, ${service}
  syscall
  li $v0, 10
  syscall
`;
    assert.equal(dialog.assemble(source, { sourceName: `invalid-dialog-${service}.s` }).ok, true);
    const result = dialog.go(20);
    assert.equal(result.done, true);
    assert.equal(result.exception, false);
    assert.equal(registers(dialog)[5], -1);
    assert.equal(service === 52 ? dialog.getFloat32(0) : dialog.getFloat64(0), 0);
  }
});

test("falling off the final instruction reports cliff through Step and Go", async () => {
  const source = `
.text
main:
  nop
`;
  const stepEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(stepEngine.assemble(source, { sourceName: "cliff-step.s" }).ok, true);
  const initialPc = stepEngine.getSnapshot().pc >>> 0;
  const stepped = stepEngine.step({ includeSnapshot: false });
  assert.equal(stepped.done, true);
  assert.equal(stepped.exception, false);
  assert.equal(stepped.haltReason, "cliff");
  assert.match(stepped.message, /program completed/i);
  assert.equal(stepEngine.getSnapshot().pc >>> 0, (initialPc + 4) >>> 0);
  assert.equal(stepEngine.getSnapshot().steps, 1);

  const goEngine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  assert.equal(goEngine.assemble(source, { sourceName: "cliff-go.s" }).ok, true);
  const result = goEngine.go(10);
  assert.equal(result.done, true);
  assert.equal(result.haltReason, "cliff");
  assert.equal(result.stepLimitReached, false);
  assert.equal(result.stepsExecuted, 1);
  assert.match(result.message, /program completed/i);
});

function createVfsStorage(entries = []) {
  const values = new Map(entries);
  const storageState = { failWrites: false };
  const localStorage = {
    getItem(key) {
      return values.has(String(key)) ? values.get(String(key)) : null;
    },
    setItem(key, value) {
      if (storageState.failWrites) throw new Error("quota exceeded");
      values.set(String(key), String(value));
    },
    removeItem(key) {
      values.delete(String(key));
    }
  };
  return { values, storageState, localStorage };
}

test("persistent VFS writes report storage failure and roll back file and image state", async () => {
  const { values, storageState, localStorage } = createVfsStorage();
  const engine = await createJavaScriptEngine({}, { localStorage });

  assert.equal(engine.setVirtualFileBytes("stable.bin", Uint8Array.from([1, 2])), true);
  engine.openFiles.set(3, {
    fd: 3,
    name: "stable.bin",
    flag: 1,
    cursor: 2,
    stdio: false,
    data: Uint8Array.from([1, 2])
  });
  const bufferAddress = 0x10011000;
  engine.writeBytesAtomic(bufferAddress, [3, 4, 5]);

  engine.registers[2] = 15;
  engine.registers[4] = 3;
  engine.registers[5] = bufferAddress;
  engine.registers[6] = 1;
  const successfulWrite = engine.executeSyscall();
  assert.equal(successfulWrite.exception, undefined);
  assert.equal(engine.registers[2], 1);
  assert.deepEqual(Array.from(engine.getVirtualFileBytes("stable.bin")), [1, 2, 3]);
  assert.deepEqual(Array.from(engine.openFiles.get(3).data), [1, 2, 3]);
  assert.equal(engine.openFiles.get(3).cursor, 3);
  const persistedBeforeFailure = values.get("webmars-vfs-v1");

  storageState.failWrites = true;
  engine.registers[2] = 15;
  engine.registers[4] = 3;
  engine.registers[5] = bufferAddress + 1;
  engine.registers[6] = 2;
  const failedWrite = engine.executeSyscall();

  assert.equal(failedWrite.exception, undefined);
  assert.equal(engine.registers[2], -1);
  assert.deepEqual(Array.from(engine.getVirtualFileBytes("stable.bin")), [1, 2, 3]);
  assert.deepEqual(Array.from(engine.openFiles.get(3).data), [1, 2, 3]);
  assert.equal(engine.openFiles.get(3).cursor, 3);
  assert.equal(values.get("webmars-vfs-v1"), persistedBeforeFailure);
  assert.equal(engine.setVirtualFileBytes("lost.bin", [9]), false);
  assert.equal(engine.getVirtualFileBytes("lost.bin"), null);

  const newFilePath = engine.allocateCString("cannot-open.bin");
  engine.registers[2] = 13;
  engine.registers[4] = newFilePath;
  engine.registers[5] = 1;
  const failedOpen = engine.executeSyscall();
  assert.equal(failedOpen.exception, undefined);
  assert.equal(engine.registers[2], -1);
  assert.equal(engine.getVirtualFileBytes("cannot-open.bin"), null);
  assert.equal(engine.openFiles.size, 4);

  const pixelAddress = engine.allocateWordArray([0xff112233]);
  const imageHandle = engine.createImageHandle(1, 1, pixelAddress);
  const pathAddress = engine.allocateCString("failed-image.json");
  engine.registers[2] = 99;
  engine.registers[4] = imageHandle;
  engine.registers[5] = pathAddress;
  const failedImageSave = engine.executeSyscall();

  assert.equal(failedImageSave.exception, true);
  assert.match(failedImageSave.message, /could not persist/i);
  assert.equal(engine.getVirtualFileBytes("failed-image.json"), null);
  assert.equal(engine.getImageHandle(imageHandle).path, "");
  assert.equal(values.get("webmars-vfs-v1"), persistedBeforeFailure);
});

test("VFS filenames are exact across storage roundtrips", async () => {
  const { localStorage, values } = createVfsStorage([["webmars-vfs-v1", '{"legacy.dat":"4142"}']]);
  const engine = await createJavaScriptEngine({}, { localStorage });
  assert.deepEqual(Array.from(engine.getVirtualFileBytes("legacy.dat")), [65, 66]);

  const files = [["__proto__", 1], [" spaced ", 2], ["spaced", 3]];
  for (const [name, byte] of files) {
    assert.equal(engine.assemble(`
.data
file: .asciiz ${JSON.stringify(name)}
payload: .byte ${byte}
.text
main: la $a0, file
  li $a1, 1
  li $v0, 13
  syscall
  move $s0, $v0
  move $a0, $s0
  la $a1, payload
  li $a2, 1
  li $v0, 15
  syscall
  move $s1, $v0
  move $a0, $s0
  li $v0, 16
  syscall
  li $v0, 10
  syscall
`).ok, true);
    assert.equal(engine.go(30).haltReason, "exit");
    assert.equal(registers(engine)[17], 1);
  }

  const stored = JSON.parse(values.get("webmars-vfs-v1"));
  const reloaded = await createJavaScriptEngine({}, { localStorage });
  assert.equal(
    JSON.stringify(reloaded.exportRuntimeState().virtualFileSystem),
    JSON.stringify(engine.exportRuntimeState().virtualFileSystem)
  );
  for (const [name, byte] of files) {
    assert.equal(Object.hasOwn(stored, name), true);
    assert.deepEqual(Array.from(reloaded.getVirtualFileBytes(name)), [byte]);
  }
});

test("VFS write and backstep both preserve the last committed state when storage fails", async () => {
  const { localStorage, storageState, values } = createVfsStorage();
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 64 } }, { localStorage });
  const file = "image.dat";
  assert.equal(engine.setVirtualFileBytes(file, new TextEncoder().encode("old }")), true);
  assert.equal(engine.assemble(`
.data
path: .asciiz "image.dat"
.text
main: li $a0, 1
  li $a1, 1
  li $v0, 95
  syscall
  move $a0, $v0
  la $a1, path
  li $v0, 99
save_image:
  syscall
  nop
`).ok, true);
  const address = engine.resolveLabelAddress("save_image");
  for (let step = 0; step < 12 && engine.pc !== address; step += 1) assert.equal(engine.step().ok, true);
  assert.equal(engine.pc, address);
  const beforeSave = engine.exportRuntimeState();
  const oldStored = values.get("webmars-vfs-v1");

  storageState.failWrites = true;
  assert.equal(engine.step().exception, true);
  assert.equal(values.get("webmars-vfs-v1"), oldStored);
  storageState.failWrites = false;
  assert.equal(engine.backstep().ok, true);
  assert.deepEqual(engine.exportRuntimeState(), beforeSave);
  assert.equal(values.get("webmars-vfs-v1"), oldStored);

  assert.equal(engine.step().exception, false);
  const afterSave = engine.exportRuntimeState();
  const newStored = values.get("webmars-vfs-v1");
  assert.notEqual(newStored, oldStored);
  storageState.failWrites = true;
  const blocked = engine.backstep();
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /browser storage/i);
  assert.deepEqual(engine.exportRuntimeState(), afterSave);
  assert.equal(values.get("webmars-vfs-v1"), newStored);
  storageState.failWrites = false;
  assert.equal(engine.backstep().ok, true);
  assert.deepEqual(engine.exportRuntimeState(), beforeSave);
  assert.equal(values.get("webmars-vfs-v1"), oldStored);
});

test("invalid saved resources or blocked VFS storage leave the active runtime intact", async () => {
  const { localStorage, storageState, values } = createVfsStorage();
  const engine = await createJavaScriptEngine({}, { localStorage });
  assert.equal(engine.setVirtualFileBytes("keep.dat", [65]), true);
  assert.equal(engine.assemble(".text\naddiu $t0, $zero, 5\nnop\nnop").ok, true);
  assert.equal(engine.step().ok, true);
  const before = engine.exportRuntimeState();
  const stored = values.get("webmars-vfs-v1");
  const replacement = JSON.parse(JSON.stringify(before));
  replacement.steps = 42;
  replacement.pc += 4;
  replacement.registers[8] = 999;
  replacement.virtualFileSystem = [["replacement.dat", [66]]];
  for (const malformed of [
    { randomStreams: [[{ valueOf: null, toString: null }, 42]] },
    { lastProgramArguments: [{ valueOf: null, toString: null }] },
    { pendingExternalInterrupt: "256" },
    { zeroTextWords: null },
    { zeroTextWords: [replacement.memoryMap.dataBase] }
  ]) {
    assert.equal(engine.importRuntimeState({ ...replacement, ...malformed }), false);
    assert.deepEqual(engine.exportRuntimeState(), before);
    assert.equal(values.get("webmars-vfs-v1"), stored);
  }
  storageState.failWrites = true;
  assert.equal(engine.importRuntimeState(replacement), false);
  assert.deepEqual(engine.exportRuntimeState(), before);
  assert.equal(values.get("webmars-vfs-v1"), stored);
  storageState.failWrites = false;
  assert.equal(engine.importRuntimeState(replacement), true);
  assert.equal(engine.exportRuntimeState().registers[8], 999);
  assert.deepEqual(Array.from(engine.getVirtualFileBytes("replacement.dat")), [66]);
});

test("args_parse only commits bindings and allocations after all arguments validate", async () => {
  for (const argument of ["-verbose -name Ada -limit broken", "-verbose -name Ada -limit", "-verbose -name Ada -limit 12"]) {
    const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
    assert.equal(engine.assemble(`
.data
verbose_option: .asciiz "verbose"
name_option: .asciiz "name"
limit_option: .asciiz "limit"
verbose_slot: .word 0
name_slot: .word 0
limit_slot: .word 0
.text
main: la $a0, verbose_option
  la $a1, verbose_slot
  li $v0, 70
  syscall
  la $a0, name_option
  la $a1, name_slot
  li $v0, 72
  syscall
  la $a0, limit_option
  la $a1, limit_slot
  li $v0, 71
  syscall
  li $v0, 73
parse_args:
  syscall
  nop
`, { programArgumentsEnabled: true, programArguments: argument }).ok, true);
    const address = engine.resolveLabelAddress("parse_args");
    for (let step = 0; step < 25 && engine.pc !== address; step += 1) assert.equal(engine.step().ok, true);
    assert.equal(engine.pc, address);
    const slot = (name) => engine.readWord(engine.resolveLabelAddress(name));
    const heap = engine.heapPointer;

    assert.equal(engine.step().exception, false);
    if (argument.endsWith("12")) {
      assert.notEqual(registers(engine)[2], 0);
      assert.equal(slot("verbose_slot"), 1);
      assert.equal(engine.readNullTerminatedString(slot("name_slot")), "Ada");
      assert.equal(slot("limit_slot"), 12);
      assert.ok(engine.heapPointer > heap);
    } else {
      assert.equal(registers(engine)[2], 0);
      assert.equal(slot("verbose_slot"), 0);
      assert.equal(slot("name_slot"), 0);
      assert.equal(slot("limit_slot"), 0);
      assert.equal(engine.heapPointer, heap);
    }
  }
});

test("buffer, string, array, and image syscalls reject enormous sizes before work", async () => {
  const huge = 0x7fffffff;

  {
    const engine = await createJavaScriptEngine();
    let inputRequests = 0;
    engine.setRuntimeHooks({
      readInput() {
        inputRequests += 1;
        return "unused";
      }
    });
    engine.registers[2] = 8;
    engine.registers[4] = 0x10011000;
    engine.registers[5] = huge;
    const startedAt = Date.now();
    const result = engine.executeSyscall();
    assert.equal(result.exception, true);
    assert.match(result.message, /limit/i);
    assert.equal(inputRequests, 0);
    assert.ok(Date.now() - startedAt < 1000);
  }

  {
    const engine = await createJavaScriptEngine();
    engine.openFiles.set(3, {
      fd: 3,
      name: "bounded.bin",
      flag: 1,
      cursor: 0,
      stdio: false,
      data: new Uint8Array(0)
    });
    engine.registers[2] = 15;
    engine.registers[4] = 3;
    engine.registers[5] = 0x10011000;
    engine.registers[6] = huge;
    const result = engine.executeSyscall();
    assert.equal(result.exception, true);
    assert.match(result.message, /limit/i);
    assert.equal(engine.openFiles.get(3).cursor, 0);
    assert.equal(engine.openFiles.get(3).data.length, 0);
  }

  {
    const engine = await createJavaScriptEngine();
    engine.registers[2] = 82;
    engine.registers[4] = 0x10011000;
    engine.registers[5] = huge;
    const result = engine.executeSyscall();
    assert.equal(result.exception, true);
    assert.match(result.message, /limit/i);
  }

  {
    const engine = await createJavaScriptEngine();
    const arrayAddress = 0x10011004;
    engine.writeWord(arrayAddress - 4, huge);
    const heapBefore = engine.heapPointer;
    engine.registers[2] = 84;
    engine.registers[4] = arrayAddress;
    const result = engine.executeSyscall();
    assert.equal(result.exception, true);
    assert.match(result.message, /limit/i);
    assert.equal(engine.heapPointer, heapBefore);
  }

  {
    const engine = await createJavaScriptEngine();
    const heapBefore = engine.heapPointer;
    engine.registers[2] = 95;
    engine.registers[4] = huge;
    engine.registers[5] = 2;
    const result = engine.executeSyscall();
    assert.equal(result.exception, true);
    assert.match(result.message, /limit|dimensions/i);
    assert.equal(engine.heapPointer, heapBefore);
    assert.equal(engine.imageHandles.size, 0);
  }
});

test("step counts remain non-negative and exact beyond the signed 32-bit boundary", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 10 }
  });
  assert.equal(engine.assemble(`
.text
main:
  nop
  nop
`, { sourceName: "large-step-counter.s" }).ok, true);

  engine.steps = 0x80000000;
  const stepped = engine.step({ includeSnapshot: false });
  assert.equal(stepped.ok, true);
  assert.equal(engine.getSnapshot().steps, 0x80000001);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).steps, 0x80000001);

  const backed = engine.backstep();
  assert.equal(backed.ok, true);
  assert.equal(engine.getSnapshot().steps, 0x80000000);
  assert.equal(backed.runtimeEvent.stepBefore, 0x80000001);
  assert.equal(backed.runtimeEvent.stepAfter, 0x80000000);
});

test("oversized data reservations cannot wrap or overlap the address space", async () => {
  for (const source of [
    `.data
before: .word 1
gap: .space 4294967296
after: .word 2
`,
    `.data
.extern giant, 4294967296
.extern next, 4
`
  ]) {
    const engine = await createJavaScriptEngine({
      settings: { strictMarsCompatibility: false }
    });
    const assembled = engine.assemble(source, { sourceName: "oversized-data.s" });
    assert.equal(assembled.ok, false);
    assert.ok(assembled.errors.length > 0);
  }

  const strict = await createJavaScriptEngine({
    settings: { strictMarsCompatibility: true }
  });
  const strictResult = strict.assemble(`
.data
.space 2147483648
`, { sourceName: "strict-oversized-space.s" });
  assert.equal(strictResult.ok, false);
});

test("floating-point directives reject trailing non-numeric text", async () => {
  for (const directive of [".float", ".double"]) {
    const engine = await createJavaScriptEngine();
    const result = engine.assemble(`
.data
value: ${directive} 1.25garbage
`, { sourceName: `invalid-${directive.slice(1)}.s` });
    assert.equal(result.ok, false);
    assert.match(result.errors[0]?.message || "", /invalid/i);
  }
});

test("break codes must fit the encoded 20-bit field", async () => {
  for (const code of [-1, 0x100000, 0x100000000]) {
    const engine = await createJavaScriptEngine();
    const result = engine.assemble(`
.text
main:
  break ${code}
`, { sourceName: "invalid-break-code.s" });
    assert.equal(result.ok, false);
    assert.match(result.errors[0]?.message || "", /range/i);
  }

  const valid = await createJavaScriptEngine();
  assert.equal(valid.assemble(`
.text
main:
  break 1048575
`, { sourceName: "valid-break-code.s" }).ok, true);
});

test("random syscalls reproduce java.util.Random sequences used by MARS", async () => {
  const engine = await createJavaScriptEngine();
  const seed = () => {
    engine.registers[2] = 40;
    engine.registers[4] = 7;
    engine.registers[5] = 1;
    assert.equal(engine.executeSyscall().exception, undefined);
  };

  seed();
  engine.registers[2] = 41;
  engine.executeSyscall();
  assert.equal(engine.registers[4] | 0, -1155869325);

  seed();
  engine.registers[2] = 42;
  engine.registers[5] = 100;
  engine.executeSyscall();
  assert.equal(engine.registers[4] | 0, 85);

  seed();
  engine.registers[2] = 43;
  engine.executeSyscall();
  assert.equal(engine.getFloat32(0), 0.7308781743049622);

  seed();
  engine.registers[2] = 44;
  engine.executeSyscall();
  assert.equal(engine.getFloat64(0), 0.7308781907032909);
});

test("InputDialogString leaves a zero-length buffer untouched", async () => {
  const engine = await createJavaScriptEngine();
  engine.setRuntimeHooks({ readInput: () => "abc" });
  const messageAddress = engine.allocateCString("Value");
  const bufferAddress = engine.allocateCString("z");

  engine.registers[2] = 54;
  engine.registers[4] = messageAddress;
  engine.registers[5] = bufferAddress;
  engine.registers[6] = 0;
  const result = engine.executeSyscall();

  assert.equal(result.exception, undefined);
  assert.equal(engine.getByte(bufferAddress), "z".charCodeAt(0));
  assert.equal(engine.registers[5] | 0, -4);
});

test("backstep restores image metadata changed by image_save", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 10 }
  });
  assert.equal(engine.assemble(`
.text
main:
  syscall
  nop
`, { sourceName: "image-save-backstep.s" }).ok, true);

  const pixels = engine.allocateWordArray([0xff112233]);
  const handle = engine.createImageHandle(1, 1, pixels, "old-image.json");
  const pathAddress = engine.allocateCString("new-image.json");
  engine.registers[2] = 99;
  engine.registers[4] = handle;
  engine.registers[5] = pathAddress;

  assert.equal(engine.step({ includeSnapshot: false }).exception, false);
  assert.equal(engine.getImageHandle(handle).path, "new-image.json");
  assert.notEqual(engine.getVirtualFileBytes("new-image.json"), null);

  assert.equal(engine.backstep().ok, true);
  assert.equal(engine.getImageHandle(handle).path, "old-image.json");
  assert.equal(engine.getVirtualFileBytes("new-image.json"), null);
});

async function compileAndRunMiniC(source, sourceName = "runtime-guard.c", maxSteps = 500) {
  const compiler = await loadMiniCCompiler();
  const compiled = compiler.compile(source, {
    sourceName,
    subset: "C0",
    targetAbi: "o32"
  });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.errors || []));
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  const assembled = engine.assemble(compiled.asm, { sourceName: `${sourceName}.s` });
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  return { engine, result: engine.go(maxSteps), asm: compiled.asm };
}

test("Mini-C rejects overflowing allocations before multiplication or zero-fill", async () => {
  for (const length of [1073741823, 1073741825]) {
    const { engine, result } = await compileAndRunMiniC(
      `int main(void) { int* values = alloc_array(int, ${length}); return 0; }`,
      `alloc-overflow-${length}.c`,
      100
    );
    assert.equal(result.done, true);
    assert.equal(result.exception, true);
    assert.match(result.message, /code = 8/);
    assert.equal(engine.exportRuntimeState({ includeProgram: false }).heapPointer >>> 0, 0x10040000);
  }
});

test("Mini-C invalid shifts and safety guards raise runtime exceptions", async () => {
  const cases = [
    ["shift-high.c", "int main(void) { return 1 << 32; }", 11],
    ["shift-negative.c", "int main(void) { return 8 >> -1; }", 11],
    ["assert.c", "int main(void) { assert(false); return 0; }", 1],
    ["null.c", "int main(void) { int* value = NULL; return *value; }", 3],
    ["bounds.c", "int main(void) { int* values = alloc_array(int, 1); return values[1]; }", 5]
  ];
  for (const [sourceName, source, breakCode] of cases) {
    const { result } = await compileAndRunMiniC(source, sourceName, 200);
    assert.equal(result.done, true, sourceName);
    assert.equal(result.exception, true, sourceName);
    assert.match(result.message, new RegExp(`code = ${breakCode}$`), sourceName);
  }
});

test("data repetition factors are bounded before either assembly pass", async () => {
  const engine = await createJavaScriptEngine();
  const result = engine.assemble(`
.data
values: .word 0:1073741824
`, { sourceName: "oversized-repetition.s" });
  assert.equal(result.ok, false);
  assert.match(result.errors[0]?.message || "", /repetition factor/i);
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).memoryUsageBytes, 0);
});

test("not-taken branches still identify exceptions in their delay slot", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, delayedBranching: true }
  });
  assert.equal(engine.assemble(`
.text
main:
  li $t0, 1
branch:
  beq $t0, $zero, target
  lw $t1, 1($zero)
target:
  nop
.ktext 0x80000180
handler:
  li $v0, 10
  syscall
`, { sourceName: "not-taken-delay-exception.s" }).ok, true);
  assert.equal(engine.go(50).done, true);
  const state = engine.exportRuntimeState({ includeProgram: false });
  assert.equal((state.cop0[13] >>> 31) & 1, 1);
  assert.equal(state.cop0[14] >>> 0, 0x00400004);
});

test("file and VFS backstep history stores byte-range deltas", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxBacksteps: 100, maxMemoryBytes: 64 * 1024 * 1024 }
  });
  const initialLength = 64 * 1024;
  assert.equal(engine.setVirtualFileBytes("delta.bin", new Uint8Array(initialLength)), true);
  assert.equal(engine.assemble(`
.data
name: .asciiz "delta.bin"
one: .byte 1
.text
main:
  la $a0, name
  li $a1, 9
  li $v0, 13
  syscall
  move $s0, $v0
  li $t0, 10
loop:
  move $a0, $s0
  la $a1, one
  li $a2, 1
  li $v0, 15
  syscall
  addiu $t0, $t0, -1
  bnez $t0, loop
  nop
  move $a0, $s0
  li $v0, 16
  syscall
  li $v0, 10
  syscall
`, { sourceName: "resource-deltas.s" }).ok, true);
  assert.equal(engine.go(500).done, true);
  const finalState = engine.exportRuntimeState({ includeProgram: false });
  assert.equal(engine.getVirtualFileBytes("delta.bin").length, initialLength + 10);
  assert.ok(finalState.backstepHistoryBytes < 64 * 1024, finalState.backstepHistoryBytes);

  while (engine.exportRuntimeState({ includeProgram: false }).backstepDepth > 0) {
    assert.equal(engine.backstep().ok, true);
  }
  assert.equal(engine.getVirtualFileBytes("delta.bin").length, initialLength);
  assert.equal(
    Array.from(engine.exportRuntimeState({ includeProgram: false }).openFiles, ([fd]) => fd).join(","),
    "0,1,2"
  );
});

test("backstep restores a closed descriptor even after its virtual file changed", async () => {
  for (const [openService, closeService] of [[13, 16], [65, 67]]) {
    const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps: 64 } });
    assert.equal(engine.setVirtualFileBytes("same.dat", new TextEncoder().encode("OLD")), true);
    assert.equal(engine.assemble(`
.data
name: .asciiz "same.dat"
.text
main:
  la $a0, name
  li $a1, 0
  li $v0, ${openService}
  syscall
  move $s0, $v0
  li $a0, 1
  li $a1, 1
  li $v0, 95
  syscall
  move $a0, $v0
  la $a1, name
  li $v0, 99
  syscall
  move $a0, $s0
  li $v0, ${closeService}
close_file:
  syscall
  nop
`, { sourceName: `close-rewind-${closeService}.s` }).ok, true);
    const closeAddress = engine.resolveLabelAddress("close_file");
    for (let step = 0; step < 20 && engine.pc !== closeAddress; step += 1) {
      assert.equal(engine.step({ includeSnapshot: false }).exception, false);
    }
    assert.equal(engine.pc, closeAddress);
    const fd = engine.registers[16];
    const readDescriptor = () => engine.exportRuntimeState({ includeProgram: false })
      .openFiles.find(([id]) => id === fd)?.[1];
    const original = readDescriptor();
    assert.equal(String.fromCharCode(...original.data), "OLD");
    const savedImage = Array.from(engine.getVirtualFileBytes("same.dat"));
    assert.equal(JSON.parse(String.fromCharCode(...savedImage)).kind, "webmars-image-v1");

    assert.equal(engine.step({ includeSnapshot: false }).exception, false);
    assert.equal(readDescriptor(), undefined);
    assert.equal(engine.backstep().ok, true);
    assert.deepEqual(readDescriptor(), original);
    assert.deepEqual(Array.from(engine.getVirtualFileBytes("same.dat")), savedImage);
  }
});

test("waiting for syscall input keeps the last memory write address", async () => {
  for (const maxBacksteps of [0, 4]) {
    const engine = await createJavaScriptEngine({ settings: { startAtMain: true, maxBacksteps } });
    assert.equal(engine.assemble(`
.data
cell: .word 0
.text
main:
  la $t0, cell
  li $t1, 7
  li $v0, 5
  sw $t1, 0($t0)
wait_input:
  syscall
  nop
`, { sourceName: "memory-write-while-waiting.s" }).ok, true);
    const inputAddress = engine.resolveLabelAddress("wait_input");
    for (let step = 0; step < 8 && engine.pc !== inputAddress; step += 1) {
      assert.equal(engine.step({ includeSnapshot: false }).exception, false);
    }
    assert.equal(engine.pc, inputAddress);
    const previousStep = engine.steps;
    const dataAddress = engine.resolveLabelAddress("cell");
    assert.equal(engine.getSnapshot().lastMemoryWriteAddress, dataAddress);

    engine.setRuntimeHooks({ readInput: () => ({ wait: true }) });
    assert.equal(engine.step({ includeSnapshot: false }).waitingForInput, true);
    assert.equal(engine.step({ includeSnapshot: false }).waitingForInput, true);
    assert.equal(engine.getSnapshot().lastMemoryWriteAddress, dataAddress);
    assert.equal(engine.steps, previousStep);
    assert.equal(engine.pc, inputAddress);

    engine.setRuntimeHooks({ readInput: () => ({ value: "3" }) });
    assert.equal(engine.step({ includeSnapshot: false }).exception, false);
    assert.equal(engine.getSnapshot().lastMemoryWriteAddress, null);
    if (maxBacksteps > 0) {
      assert.equal(engine.backstep().ok, true);
      assert.equal(engine.getSnapshot().lastMemoryWriteAddress, dataAddress);
    }
  }
});

test("failed allocating syscalls roll back resources and raise Syscall exceptions", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, maxMemoryBytes: 256 }
  });
  assert.equal(
    engine.setVirtualFileBytes("f", new TextEncoder().encode(`${"x".repeat(300)}\n`)),
    true
  );
  assert.equal(engine.assemble(`
.data
name: .asciiz "f"
.text
main:
  la $a0, name
  li $a1, 0
  li $v0, 13
  syscall
  move $a0, $v0
  li $v0, 69
  syscall
  li $v0, 10
  syscall
.ktext 0x80000180
handler:
  li $v0, 10
  syscall
`, { sourceName: "atomic-file-readline.s" }).ok, true);
  assert.equal(engine.go(100).done, true);
  const state = engine.exportRuntimeState({ includeProgram: false });
  const file = state.openFiles.find(([fd]) => fd === 3)?.[1];
  assert.equal((state.cop0[13] >>> 2) & 0x1f, 8);
  assert.equal(file?.cursor, 0);
  assert.equal(state.heapPointer >>> 0, 0x10040000);
});

test("self-modifying code executes words written into empty text addresses", async () => {
  const engine = await createJavaScriptEngine({
    settings: { startAtMain: true, selfModifyingCode: true }
  });
  assert.equal(engine.assemble(`
.text
.globl main
main:
  la $t0, generated
  li $t1, 0x0000000c
  sw $t1, 0($t0)
  li $v0, 10
  jr $t0
  nop
generated:
`, { sourceName: "self-modifying-empty-text.s" }).ok, true);

  const result = engine.go(30);
  assert.equal(result.done, true);
  assert.equal(result.exception, false);
  assert.equal(result.haltReason, "exit");
  assert.equal(engine.exportRuntimeState({ includeProgram: false }).steps, 7);
});

test("null-terminated strings beyond 16 KiB are complete and bounded scans fail explicitly", async () => {
  const engine = await createJavaScriptEngine({ settings: { maxMemoryBytes: 1024 * 1024 } });
  const address = 0x10010000;
  const textLength = 20000;
  const bytes = new Uint8Array(textLength + 1);
  bytes.fill("a".charCodeAt(0), 0, textLength);
  engine.writeBytesAtomic(address, bytes);

  engine.registers[2] = 4;
  engine.registers[4] = address;
  const result = engine.executeSyscall();
  assert.equal(result.runIo, true);
  assert.equal(result.message.length, textLength);
  assert.equal(result.message, "a".repeat(textLength));
  assert.throws(
    () => engine.readNullTerminatedString(address, 1024),
    /maximum supported length/i
  );
});

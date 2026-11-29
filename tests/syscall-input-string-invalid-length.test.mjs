import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("input-string syscall rejects a zero-length buffer before requesting input", async () => {
  const engine = await createJavaScriptEngine({ settings: { startAtMain: true } });
  let inputRequests = 0;
  engine.setRuntimeHooks({
    readInput() {
      inputRequests += 1;
      return { wait: true, message: "This should not be requested." };
    }
  });
  assert.equal(engine.assemble(`.data
prompt: .asciiz "Input"
buffer: .space 1
.text
main: nop
`).ok, true);

  engine.registers[2] = 54;
  engine.registers[4] = engine.program.labels.get("prompt");
  engine.registers[5] = engine.program.labels.get("buffer");
  engine.registers[6] = 0;
  const result = engine.executeSyscall();

  assert.equal(inputRequests, 0);
  assert.notEqual(result.waitForInput, true);
  assert.equal(engine.registers[5], -4);
});

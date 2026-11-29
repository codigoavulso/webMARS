import assert from "node:assert/strict";
import test from "node:test";
import { createJavaScriptEngine } from "./helpers/engines.mjs";

test("repeated data operands keep diagnostics and unresolved fixups compact", async () => {
  const warningsEngine = await createJavaScriptEngine({ settings: { maxErrors: 0 } });
  const warnings = warningsEngine.assemble(".data\n.byte 256:4096\n.text\nmain: nop\n");
  assert.equal(warnings.ok, true, JSON.stringify(warnings.errors || []));
  assert.equal(warnings.warnings.filter((entry) => /out-of-range/.test(entry.message)).length, 1);

  const invalidFloatEngine = await createJavaScriptEngine({ settings: { maxErrors: 0 } });
  const invalidFloat = invalidFloatEngine.assemble(".data\n.float invalid:4096\n");
  assert.equal(invalidFloat.ok, false);
  assert.equal(invalidFloat.errors.filter((entry) => /Invalid \.float value/.test(entry.message)).length, 1);

  const missingLabelEngine = await createJavaScriptEngine({ settings: { maxErrors: 0 } });
  const missingLabel = missingLabelEngine.assemble(".data\n.word absent:4096\n");
  assert.equal(missingLabel.ok, false);
  assert.equal(missingLabel.errors.filter((entry) => /Cannot resolve 'absent'/.test(entry.message)).length, 1);

  const fixupEngine = await createJavaScriptEngine({ settings: { maxErrors: 0 } });
  const assembled = fixupEngine.assemble(".data\nvalues: .word target:3\ntarget: .word 17\n.text\nmain: nop\n");
  assert.equal(assembled.ok, true, JSON.stringify(assembled.errors || []));
  const targetAddress = fixupEngine.program.labels.get("target") >>> 0;
  const valuesAddress = fixupEngine.program.labels.get("values") >>> 0;
  for (let index = 0; index < 3; index += 1) {
    assert.equal(fixupEngine.readWord(valuesAddress + index * 4) >>> 0, targetAddress);
  }
});

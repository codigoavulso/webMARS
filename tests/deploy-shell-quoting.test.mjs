import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { quotePosixShellArgument } from "../scripts/quote-shell-arg.mjs";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

test("deployment serializes embedded scripts with POSIX-safe shell quoting", async () => {
  const escapedApostrophe = "'" + "\\" + "''";
  assert.equal(quotePosixShellArgument("a'b"), "'a" + escapedApostrophe + "b'");
  const multiline = "line one\n$HOME ; $(id)";
  assert.equal(quotePosixShellArgument(multiline), "'" + multiline + "'");

  const deployScript = await readFile(resolve(projectRoot, "scripts/deploy-release.sh"), "utf8");
  assert.match(deployScript, /quote-shell-arg\.mjs/);
  assert.doesNotMatch(deployScript, /printf -v .*%q/);

  const remote = deployScript.match(/remote_script=\$\(cat <<'REMOTE'\n([\s\S]*?)\nREMOTE\n\)/)?.[1];
  assert.ok(remote, "expected the embedded remote deployment script");
  const rootGuard = remote.indexOf("if [[ -L $root");
  const ancestorGuard = remote.indexOf("if [[ -L /var ||");
  const releaseCreation = remote.indexOf('mkdir -p -- "$releases"');
  assert.ok(ancestorGuard >= 0 && ancestorGuard < rootGuard,
    "physical ancestors of /var/www/webmars-deploy must be checked before its root");
  assert.ok(rootGuard >= 0 && rootGuard < releaseCreation,
    "the deployment root must be checked before creating releases");
  assert.match(remote, /exec 9>>"\$lock"/);
  assert.doesNotMatch(remote, /exec 9>"\$root\/deploy\.lock"/);
});

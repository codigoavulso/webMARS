import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { loadScripts, projectRoot } from "./helpers/engines.mjs";

const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-user-messaging.js"], { crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob });
const api = WebMarsModules.userMessaging;

const plain = (value) => JSON.parse(JSON.stringify(value));

test("parseRecipientInput supports numeric IDs, #IDs, unique usernames, and @usernames", () => {
  assert.deepEqual(plain(api.parseRecipientInput("42")), { kind: "id", id: 42, query: "42" });
  assert.deepEqual(plain(api.parseRecipientInput("#42")), { kind: "id", id: 42, query: "42" });
  assert.equal(api.parseRecipientInput("42", { allowId: false }), null);
  assert.equal(api.parseRecipientInput("#42", { allowId: false }), null);
  assert.deepEqual(plain(api.parseRecipientInput("alice", { allowId: false })), { kind: "username", username: "alice", query: "alice" });
  assert.deepEqual(plain(api.parseRecipientInput("alice")), { kind: "username", username: "alice", query: "alice" });
  assert.deepEqual(plain(api.parseRecipientInput(" @bob_1 ")), { kind: "username", username: "bob_1", query: "bob_1" });
  assert.equal(api.parseRecipientInput(""), null);
  assert.equal(api.parseRecipientInput("#0"), null);
  assert.equal(api.parseRecipientInput("has space"), null);
  assert.equal(api.parseRecipientInput("a".repeat(65)), null);

  assert.equal(api.validateMessageDraft({ recipient: "42", allowId: false, body: "hi" }).ok, false);
  assert.equal(api.validateMessageDraft({ recipient: "alice", allowId: false, body: "hi" }).ok, true);
});

test("meetsUsernameSuggestThreshold enforces exact 60% prefix rule", () => {
  assert.equal(api.meetsUsernameSuggestThreshold("al", "alice"), false);
  assert.equal(api.meetsUsernameSuggestThreshold("ali", "alice"), true);
  assert.equal(api.meetsUsernameSuggestThreshold("@ALI", "alice"), true);
  assert.equal(api.meetsUsernameSuggestThreshold("b", "bob"), false);
  assert.equal(api.meetsUsernameSuggestThreshold("bo", "bob"), true);
  assert.equal(api.meetsUsernameSuggestThreshold("nene", "nenepbl"), false);
  assert.equal(api.meetsUsernameSuggestThreshold("nenep", "nenepbl"), true);
  assert.equal(api.meetsUsernameSuggestThreshold("ice", "alice"), false);
  assert.equal(api.meetsUsernameSuggestThreshold("", "alice"), false);
});

test("countMessageCharacters and validateMessageDraft enforce 1000 Unicode chars and dual optional retention", () => {
  assert.equal(api.countMessageCharacters("a\r\nb"), 3);
  assert.equal(api.countMessageCharacters("🚀".repeat(1000)), 1000);
  assert.equal(api.countMessageCharacters("🚀".repeat(1001)), 1001);

  // Empty body without attachment rejected
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "   " }).ok, false);

  // 1000 chars accepted, 1001 rejected
  assert.equal(api.validateMessageDraft({
    peerId: 2,
    body: "🚀".repeat(1000),
    expireEnabled: true,
    expireAfterDays: 7,
    deleteAfterReadEnabled: true,
    deleteAfterReadMinutes: 60
  }).ok, true);
  assert.equal(api.validateMessageDraft({
    peerId: 2,
    body: "🚀".repeat(1001),
    expireEnabled: true,
    expireAfterDays: 7,
    deleteAfterReadEnabled: true,
    deleteAfterReadMinutes: 60
  }).ok, false);

  // Both timers can be individually disabled or both disabled
  const noSend = api.validateMessageDraft({
    peerId: 2,
    body: "ok",
    expireEnabled: false,
    deleteAfterReadEnabled: true,
    deleteAfterReadMinutes: 1440
  });
  assert.equal(noSend.ok, true);
  assert.equal(noSend.value.expireAfterDays, null);
  assert.equal(noSend.value.deleteAfterReadMinutes, 1440);

  const noRead = api.validateMessageDraft({
    peerId: 2,
    body: "ok",
    expireEnabled: true,
    expireAfterDays: 90,
    deleteAfterReadEnabled: false
  });
  assert.equal(noRead.ok, true);
  assert.equal(noRead.value.expireAfterDays, 90);
  assert.equal(noRead.value.deleteAfterReadMinutes, null);

  const noTimers = api.validateMessageDraft({
    recipient: "alice",
    body: "forever",
    expireEnabled: false,
    deleteAfterReadEnabled: false
  });
  assert.equal(noTimers.ok, true);
  assert.equal(noTimers.value.expireAfterDays, null);
  assert.equal(noTimers.value.deleteAfterReadMinutes, null);

  // Bounds rejected
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "x", expireEnabled: true, expireAfterDays: 0 }).ok, false);
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "x", expireEnabled: true, expireAfterDays: 91 }).ok, false);
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "x", deleteAfterReadEnabled: true, deleteAfterReadMinutes: 0 }).ok, false);
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "x", deleteAfterReadEnabled: true, deleteAfterReadMinutes: 1441 }).ok, false);
});

test("validateAttachment supports symbolic public/example links and full private project copies", () => {
  const pub = api.validateAttachment({ kind: "public", slug: "mips-sort", revision: 3, title: "MIPS Sort" });
  assert.equal(pub.ok, true);
  assert.deepEqual(plain(pub.value), { kind: "public", slug: "mips-sort", revision: 3, title: "MIPS Sort" });

  const ex = api.validateAttachment({ kind: "example", exampleId: "factorial", title: "Factorial" });
  assert.equal(ex.ok, true);
  assert.deepEqual(plain(ex.value), { kind: "example", exampleId: "factorial", title: "Factorial" });

  const priv = api.validateAttachment({
    kind: "private",
    name: "lab1",
    project: {
      kind: "webmars-public-project",
      version: 1,
      name: "lab1",
      files: [{ path: "main.s", source: ".text\nmain:\n jr $ra\n" }]
    }
  });
  assert.equal(priv.ok, true);
  assert.equal(priv.value.fileCount, 1);
  assert.ok(priv.value.sizeBytes > 0);

  // Attachment-only message is allowed
  assert.equal(api.validateMessageDraft({ peerId: 2, body: "", attachment: ex.value }).ok, true);

  // Reject invalid attachments
  assert.equal(api.validateAttachment({ kind: "public", slug: "../bad" }).ok, false);
  assert.equal(api.validateAttachment({ kind: "private", name: "empty", project: { files: [] } }).ok, false);
  assert.equal(api.validateAttachment({ kind: "unknown" }).ok, false);
});

test("isMessageExpired and formatRetentionSummary reflect live deadlines accurately", () => {
  const now = Date.parse("2026-12-28T14:00:00Z");
  assert.equal(api.isMessageExpired({ expiresAt: "2026-12-28T13:59:59Z" }, now), true);
  assert.equal(api.isMessageExpired({ expiresAt: "2026-12-28T14:05:00Z" }, now), false);
  assert.equal(api.isMessageExpired({ expiresAt: null }, now), false);

  const unreadParts = api.formatRetentionSummary({
    expiresAt: "2026-12-30T14:00:00Z",
    readAt: null,
    deleteAfterReadMinutes: 60
  }, now);
  assert.deepEqual(plain(unreadParts), ["Expires in 2d", "Deletes 60 min after read"]);

  const noneParts = api.formatRetentionSummary({ expiresAt: null, readAt: null, deleteAfterReadMinutes: null }, now);
  assert.deepEqual(plain(noneParts), ["No auto-delete"]);
});

test("E2EE ECDH P-256 + HKDF-SHA-256 + AES-256-GCM and optional 4-digit PIN layer work end-to-end", async () => {
  const alice = await api.generateUserKeyPair();
  const bob = await api.generateUserKeyPair();
  assert.equal(alice.publicJwk.d, undefined);
  assert.equal(bob.publicJwk.d, undefined);

  // Symmetric safety number
  const s1 = await api.computeSafetyNumber(alice.publicJwk, bob.publicJwk);
  const s2 = await api.computeSafetyNumber(bob.publicJwk, alice.publicJwk);
  assert.equal(s1, s2);
  assert.ok(s1.length >= 24);

  // Standard E2EE message
  const secretText = "Segredo MIPS ponta-a-ponta!";
  const env = await api.encryptMessageEnvelope({
    senderId: 1,
    recipientId: 2,
    senderKeyPair: alice,
    recipientPublicJwk: bob.publicJwk,
    plaintext: secretText
  });
  assert.equal(env.pinLocked, false);
  assert.equal(JSON.stringify(env).includes(secretText), false);

  const bobDec = await api.decryptMessageEnvelope({
    envelope: env, myUserId: 2, myKeyPair: bob, senderId: 1, recipientId: 2
  });
  assert.equal(bobDec.pinLocked, false);
  assert.equal(bobDec.text, secretText);

  // Sender can also read their own sent message
  const aliceDec = await api.decryptMessageEnvelope({
    envelope: env, myUserId: 1, myKeyPair: alice, senderId: 1, recipientId: 2
  });
  assert.equal(aliceDec.text, secretText);

  // Tampered AAD (wrong senderId) must fail authentication
  await assert.rejects(() => api.decryptMessageEnvelope({
    envelope: env, myUserId: 2, myKeyPair: bob, senderId: 99, recipientId: 2
  }));

  // Double-encrypted E2EE + 4-digit PIN message
  const pinSecret = "Só abre com o PIN!";
  const pinEnv = await api.encryptMessageEnvelope({
    senderId: 1,
    recipientId: 2,
    senderKeyPair: alice,
    recipientPublicJwk: bob.publicJwk,
    plaintext: pinSecret,
    pin: "2026"
  });
  assert.equal(pinEnv.pinLocked, true);
  assert.equal(JSON.stringify(pinEnv).includes("2026"), false);
  assert.equal(JSON.stringify(pinEnv).includes(pinSecret), false);

  const locked = await api.decryptMessageEnvelope({
    envelope: pinEnv, myUserId: 2, myKeyPair: bob, senderId: 1, recipientId: 2
  });
  assert.equal(locked.pinLocked, true);
  assert.equal(await api.unlockPinPayload({ ...locked, pin: "2026" }), pinSecret);
  await assert.rejects(() => api.unlockPinPayload({ ...locked, pin: "0000" }));
  await assert.rejects(() => api.encryptMessageEnvelope({
    senderId: 1, recipientId: 2, senderKeyPair: alice, recipientPublicJwk: bob.publicJwk, plaintext: "x", pin: "12ab"
  }));

  // Standalone PIN-only encrypted envelope works even when recipient has not published an E2EE key yet
  const pinOnlyEnv = await api.encryptPinOnlyEnvelope({
    senderId: 1, recipientId: 2, plaintext: "Combinado por fora!", pin: "4321"
  });
  assert.equal(pinOnlyEnv.pinOnly, true);
  assert.equal(JSON.stringify(pinOnlyEnv).includes("Combinado por fora!"), false);
  const pinOnlyLocked = await api.decryptMessageEnvelope({
    envelope: pinOnlyEnv, myUserId: 2, myKeyPair: null, senderId: 1, recipientId: 2
  });
  assert.equal(pinOnlyLocked.pinLocked, true);
  assert.equal(await api.unlockPinPayload({ ...pinOnlyLocked, pin: "4321" }), "Combinado por fora!");
  await assert.rejects(() => api.unlockPinPayload({ ...pinOnlyLocked, pin: "1111" }));
});

test("E2EE generates non-extractable CryptoKey by default and migrates legacy privateJwk", async () => {
  const modern = await api.generateUserKeyPair();
  assert.equal(modern.privateKey?.extractable, false);
  assert.equal(modern.privateJwk, undefined);

  const legacy = await api.generateUserKeyPair({ extractable: true });
  assert.ok(legacy.privateJwk && typeof legacy.privateJwk === "object");

  const env = await api.encryptMessageEnvelope({
    senderId: 10,
    recipientId: 20,
    senderKeyPair: { publicJwk: legacy.publicJwk, privateJwk: legacy.privateJwk },
    recipientPublicJwk: modern.publicJwk,
    plaintext: "Legacy to non-extractable OK"
  });
  const dec = await api.decryptMessageEnvelope({
    envelope: env, myUserId: 20, myKeyPair: modern, senderId: 10, recipientId: 20
  });
  assert.equal(dec.text, "Legacy to non-extractable OK");

  const messagingSource = await readFile(resolve(projectRoot, "assets/js/app-modules/19-user-messaging.js"), "utf8");
  assert.match(messagingSource, /req\.onblocked\s*=\s*\(\)\s*=>\s*finish\(null\)/);
  assert.match(messagingSource, /if\s*\(!db\)\s*dbPromise\s*=\s*null;/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { loadScripts } from "./helpers/engines.mjs";

const { WebMarsModules } = await loadScripts(["assets/js/app-modules/19-user-messaging.js"]);
const api = WebMarsModules.userMessaging;

const plain = (value) => JSON.parse(JSON.stringify(value));

test("parseRecipientInput supports numeric IDs, #IDs, unique usernames, and @usernames", () => {
  assert.deepEqual(plain(api.parseRecipientInput("42")), { kind: "id", id: 42, query: "42" });
  assert.deepEqual(plain(api.parseRecipientInput("#42")), { kind: "id", id: 42, query: "42" });
  assert.deepEqual(plain(api.parseRecipientInput("alice")), { kind: "username", username: "alice", query: "alice" });
  assert.deepEqual(plain(api.parseRecipientInput(" @bob_1 ")), { kind: "username", username: "bob_1", query: "bob_1" });
  assert.equal(api.parseRecipientInput(""), null);
  assert.equal(api.parseRecipientInput("#0"), null);
  assert.equal(api.parseRecipientInput("has space"), null);
  assert.equal(api.parseRecipientInput("a".repeat(65)), null);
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

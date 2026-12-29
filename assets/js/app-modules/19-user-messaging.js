// Direct user-to-user messaging window with Web Crypto E2EE (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM),
// optional per-message / per-contact 4-digit PIN double-encryption (PBKDF2-HMAC-SHA-256),
// symbolic project links (public/example), full private project copies, and dual auto-expiration.
(function registerUserMessaging(rootScope) {
  "use strict";
  const scope = rootScope || (typeof window !== "undefined" ? window : globalThis);
  const registry = scope.WebMarsModules || (scope.WebMarsModules = {});

  const MAX_MESSAGE_LENGTH = 1000;
  const MIN_EXPIRE_DAYS = 1;
  const MAX_EXPIRE_DAYS = 90;
  const DEFAULT_EXPIRE_DAYS = 7;
  const MIN_READ_DELETE_MINUTES = 1;
  const MAX_READ_DELETE_MINUTES = 1440;
  const DEFAULT_READ_DELETE_MINUTES = 60;
  const READ_DELETE_PRESETS = Object.freeze([5, 30, 60, 1440]);
  const MAX_PRIVATE_FILES = 128;
  const MAX_PRIVATE_PROJECT_BYTES = 1024 * 1024;
  const POLL_INTERVAL_MS = 15000;
  const EXPIRY_TICK_MS = 15000;
  const PIN_PBKDF2_ITERATIONS = 310000;
  const E2EE_VERSION = 1;
  const E2EE_ALG = "ECDH-P256+HKDF-SHA-256+AES-256-GCM";
  const E2EE_DB_NAME = "webmars-e2ee-v1";
  const E2EE_KEYS_STORE = "keys";
  const E2EE_PINS_STORE = "pins";

  const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const EXAMPLE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
  const PIN_PATTERN = /^\d{4}$/;

  const encoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
  const decoder = typeof TextDecoder === "function" ? new TextDecoder() : null;

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getSubtleCrypto() {
    return scope.crypto?.subtle || globalThis.crypto?.subtle || null;
  }

  function getRandomValues(arr) {
    const cryptoObj = scope.crypto || globalThis.crypto;
    return cryptoObj.getRandomValues(arr);
  }

  function bytesToBase64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (typeof Buffer === "function" && typeof btoa !== "function") {
      return Buffer.from(u8).toString("base64");
    }
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      binary += String.fromCharCode(...u8.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer === "function" && typeof atob !== "function") {
      return new Uint8Array(Buffer.from(String(b64 || ""), "base64"));
    }
    const binary = atob(String(b64 || ""));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }

  function canonicalPublicJwk(jwk) {
    return {
      kty: "EC",
      crv: "P-256",
      x: String(jwk?.x || ""),
      y: String(jwk?.y || ""),
      ext: true
    };
  }

  async function computeKeyFingerprint(publicJwk) {
    const subtle = getSubtleCrypto();
    if (!subtle) return "";
    const canonical = JSON.stringify(canonicalPublicJwk(publicJwk));
    const digest = await subtle.digest("SHA-256", encoder.encode(canonical));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    return hex.slice(0, 24).match(/.{1,4}/g).join(" ");
  }

  async function computeSafetyNumber(jwkA, jwkB) {
    const subtle = getSubtleCrypto();
    if (!subtle || !jwkA || !jwkB) return "";
    const list = [
      JSON.stringify(canonicalPublicJwk(jwkA)),
      JSON.stringify(canonicalPublicJwk(jwkB))
    ].sort();
    const digest = await subtle.digest("SHA-256", encoder.encode(list.join("|")));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    return hex.slice(0, 32).match(/.{1,4}/g).join(" ");
  }

  async function generateUserKeyPair(options = {}) {
    const subtle = getSubtleCrypto();
    if (!subtle) throw new Error("Web Crypto API is unavailable in this browser.");
    const extractable = options?.extractable === true;
    const pair = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      extractable,
      ["deriveBits"]
    );
    const publicJwk = canonicalPublicJwk(await subtle.exportKey("jwk", pair.publicKey));
    const fingerprint = await computeKeyFingerprint(publicJwk);
    if (extractable) {
      const privateJwk = await subtle.exportKey("jwk", pair.privateKey);
      return { publicJwk, privateKey: pair.privateKey, privateJwk, fingerprint };
    }
    return { publicJwk, privateKey: pair.privateKey, fingerprint };
  }

  async function importPrivateKey(privateJwk) {
    const subtle = getSubtleCrypto();
    return subtle.importKey(
      "jwk",
      privateJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      ["deriveBits"]
    );
  }

  async function resolvePrivateKey(keyPair) {
    if (keyPair?.privateKey) return keyPair.privateKey;
    if (keyPair?.privateJwk) return importPrivateKey(keyPair.privateJwk);
    throw new Error("Missing encryption key.");
  }

  async function importPublicKey(publicJwk) {
    const subtle = getSubtleCrypto();
    return subtle.importKey(
      "jwk",
      canonicalPublicJwk(publicJwk),
      { name: "ECDH", namedCurve: "P-256" },
      true,
      []
    );
  }

  async function deriveSharedAesKey(privateKey, publicKey, senderId, recipientId, saltBytes) {
    const subtle = getSubtleCrypto();
    const bits = await subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
    const hkdfKey = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
    const minId = Math.min(Number(senderId), Number(recipientId));
    const maxId = Math.max(Number(senderId), Number(recipientId));
    const info = encoder.encode(`webmars-dm-e2ee-v${E2EE_VERSION}:${minId}:${maxId}`);
    return subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: saltBytes, info },
      hkdfKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function derivePinAesKey(pin, saltBytes, iterations = PIN_PBKDF2_ITERATIONS) {
    const subtle = getSubtleCrypto();
    const safeIterations = Number.isInteger(iterations) && iterations >= 10000 && iterations <= 1000000
      ? iterations
      : PIN_PBKDF2_ITERATIONS;
    const baseKey = await subtle.importKey("raw", encoder.encode(String(pin)), "PBKDF2", false, ["deriveKey"]);
    return subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: safeIterations, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  function isValidPin(pin) {
    return PIN_PATTERN.test(String(pin ?? "").trim());
  }

  async function encryptMessageEnvelope({
    senderId, recipientId, senderKeyPair, recipientPublicJwk, plaintext, pin = null
  }) {
    const subtle = getSubtleCrypto();
    if (!subtle) throw new Error("Web Crypto API is unavailable in this browser.");
    const pinLocked = pin !== null && pin !== undefined && String(pin) !== "";
    if (pinLocked && !isValidPin(pin)) {
      throw new Error("PIN must be exactly 4 digits.");
    }

    let innerBytes = encoder.encode(String(plaintext ?? ""));
    let pinMeta = null;
    if (pinLocked) {
      const pinSalt = getRandomValues(new Uint8Array(16));
      const pinIv = getRandomValues(new Uint8Array(12));
      const pinKey = await derivePinAesKey(String(pin).trim(), pinSalt);
      const pinAad = encoder.encode(`webmars-pin-v1:${senderId}:${recipientId}`);
      const pinCipher = await subtle.encrypt(
        { name: "AES-GCM", iv: pinIv, additionalData: pinAad },
        pinKey,
        innerBytes
      );
      pinMeta = {
        kdf: "PBKDF2-SHA256",
        iter: PIN_PBKDF2_ITERATIONS,
        salt: bytesToBase64(pinSalt),
        iv: bytesToBase64(pinIv)
      };
      innerBytes = new Uint8Array(pinCipher);
    }

    const salt = getRandomValues(new Uint8Array(16));
    const iv = getRandomValues(new Uint8Array(12));
    const privKey = await resolvePrivateKey(senderKeyPair);
    const pubKey = await importPublicKey(recipientPublicJwk);
    const aesKey = await deriveSharedAesKey(privKey, pubKey, senderId, recipientId, salt);
    const aad = encoder.encode(`webmars-dm-v${E2EE_VERSION}:${senderId}:${recipientId}:${pinLocked ? 1 : 0}`);
    const ct = await subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      aesKey,
      innerBytes
    );
    return {
      v: E2EE_VERSION,
      alg: E2EE_ALG,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(ct)),
      senderPub: canonicalPublicJwk(senderKeyPair.publicJwk),
      recipientPub: canonicalPublicJwk(recipientPublicJwk),
      pinLocked,
      pin: pinMeta
    };
  }

  async function encryptPinOnlyEnvelope({ senderId, recipientId, plaintext, pin }) {
    const subtle = getSubtleCrypto();
    if (!subtle) throw new Error("Web Crypto API is unavailable in this browser.");
    if (!isValidPin(pin)) throw new Error("PIN must be exactly 4 digits.");
    const pinSalt = getRandomValues(new Uint8Array(16));
    const pinIv = getRandomValues(new Uint8Array(12));
    const pinKey = await derivePinAesKey(String(pin).trim(), pinSalt);
    const pinAad = encoder.encode(`webmars-pin-v1:${senderId}:${recipientId}`);
    const pinCipher = await subtle.encrypt(
      { name: "AES-GCM", iv: pinIv, additionalData: pinAad },
      pinKey,
      encoder.encode(String(plaintext ?? ""))
    );
    return {
      v: E2EE_VERSION,
      alg: "PBKDF2-SHA256+AES-256-GCM",
      pinOnly: true,
      pinLocked: true,
      ct: bytesToBase64(new Uint8Array(pinCipher)),
      pin: {
        kdf: "PBKDF2-SHA256",
        iter: PIN_PBKDF2_ITERATIONS,
        salt: bytesToBase64(pinSalt),
        iv: bytesToBase64(pinIv)
      }
    };
  }

  async function decryptMessageEnvelope({
    envelope, myUserId, myKeyPair, senderId, recipientId, expectedPeerPublicJwk = null
  }) {
    const data = typeof envelope === "string" ? JSON.parse(envelope) : envelope;
    if (!data || typeof data !== "object" || data.v !== E2EE_VERSION) {
      throw new Error("Unsupported encrypted message format.");
    }
    if (data.pinOnly === true) {
      if (expectedPeerPublicJwk) {
        throw new Error("Refusing PIN-only envelope in an encrypted conversation.");
      }
      return {
        pinLocked: true,
        pinOnly: true,
        innerCipherBytes: base64ToBytes(data.ct),
        pinMeta: data.pin,
        senderId,
        recipientId
      };
    }
    const isSender = Number(myUserId) === Number(senderId);
    const peerPub = isSender ? data.recipientPub : data.senderPub;
    if (!peerPub || (!myKeyPair?.privateKey && !myKeyPair?.privateJwk)) {
      throw new Error("Missing encryption key.");
    }
    if (expectedPeerPublicJwk) {
      const expected = JSON.stringify(canonicalPublicJwk(expectedPeerPublicJwk));
      const actual = JSON.stringify(canonicalPublicJwk(peerPub));
      if (expected !== actual) {
        throw new Error("Sender public key does not match the verified contact key.");
      }
    }
    const privKey = await resolvePrivateKey(myKeyPair);
    const pubKey = await importPublicKey(peerPub);
    const salt = base64ToBytes(data.salt);
    const iv = base64ToBytes(data.iv);
    const ct = base64ToBytes(data.ct);
    const aesKey = await deriveSharedAesKey(privKey, pubKey, senderId, recipientId, salt);
    const pinFlag = data.pinLocked ? 1 : 0;
    const aad = encoder.encode(`webmars-dm-v${E2EE_VERSION}:${senderId}:${recipientId}:${pinFlag}`);
    const innerBuf = await getSubtleCrypto().decrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      aesKey,
      ct
    );
    if (data.pinLocked) {
      return {
        pinLocked: true,
        innerCipherBytes: new Uint8Array(innerBuf),
        pinMeta: data.pin,
        senderId,
        recipientId
      };
    }
    return {
      pinLocked: false,
      text: decoder.decode(innerBuf)
    };
  }

  async function unlockPinPayload({ innerCipherBytes, pinMeta, senderId, recipientId, pin }) {
    if (!isValidPin(pin)) throw new Error("PIN must be exactly 4 digits.");
    const pinSalt = base64ToBytes(pinMeta.salt);
    const pinIv = base64ToBytes(pinMeta.iv);
    const pinKey = await derivePinAesKey(String(pin).trim(), pinSalt, pinMeta?.iter);
    const pinAad = encoder.encode(`webmars-pin-v1:${senderId}:${recipientId}`);
    const plainBuf = await getSubtleCrypto().decrypt(
      { name: "AES-GCM", iv: pinIv, additionalData: pinAad },
      pinKey,
      innerCipherBytes
    );
    return decoder.decode(plainBuf);
  }

  // Local IndexedDB storage for private E2EE keys and per-contact 4-digit PINs (with memory fallback).
  const memoryStore = new Map();
  let dbPromise = null;

  function openE2eeDb() {
    if (typeof indexedDB === "undefined") return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (db) => {
        if (settled) return;
        settled = true;
        if (!db) dbPromise = null;
        resolve(db);
      };
      try {
        const req = indexedDB.open(E2EE_DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(E2EE_KEYS_STORE)) db.createObjectStore(E2EE_KEYS_STORE);
          if (!db.objectStoreNames.contains(E2EE_PINS_STORE)) db.createObjectStore(E2EE_PINS_STORE);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch { /* ignore */ }
            dbPromise = null;
          };
          finish(db);
        };
        req.onerror = () => finish(null);
        req.onblocked = () => finish(null);
      } catch {
        finish(null);
      }
    });
    return dbPromise;
  }

  async function idbGet(storeName, key, options = {}) {
    const strict = options?.strict === true;
    const db = await openE2eeDb();
    if (!db) return memoryStore.get(`${storeName}:${key}`) ?? null;
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => (strict ? reject(req.error || new Error("IndexedDB read failed.")) : resolve(null));
      } catch (error) {
        if (strict) reject(error);
        else resolve(null);
      }
    });
  }

  async function idbSet(storeName, key, value, options = {}) {
    const strict = options?.strict === true;
    const db = await openE2eeDb();
    if (!db) {
      if (strict) throw new Error("IndexedDB unavailable.");
      memoryStore.set(`${storeName}:${key}`, value);
      return;
    }
    await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(value, key);
        tx.oncomplete = () => {
          memoryStore.set(`${storeName}:${key}`, value);
          resolve();
        };
        tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed."));
        tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted."));
      } catch (error) {
        reject(error);
      }
    });
  }

  function countMessageCharacters(text) {
    const normalized = String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    return Array.from(normalized).length;
  }

  const USERNAME_SUGGEST_MIN_RATIO_NUM = 3;
  const USERNAME_SUGGEST_MIN_RATIO_DEN = 5;
  const SUGGEST_DEBOUNCE_MS = 180;

  function meetsUsernameSuggestThreshold(query, username) {
    const prefix = String(query ?? "").trim().replace(/^@/, "").toLowerCase();
    const candidate = String(username ?? "").trim().toLowerCase();
    if (!prefix || !candidate || !candidate.startsWith(prefix)) return false;
    return prefix.length * USERNAME_SUGGEST_MIN_RATIO_DEN >= candidate.length * USERNAME_SUGGEST_MIN_RATIO_NUM;
  }

  function parseRecipientInput(raw, options = {}) {
    const cleaned = String(raw ?? "").trim();
    if (!cleaned) return null;
    const allowId = options?.allowId !== false;
    const idMatch = /^#?(\d+)$/.exec(cleaned);
    if (idMatch) {
      if (!allowId) return null;
      const id = Number.parseInt(idMatch[1], 10);
      if (!Number.isSafeInteger(id) || id < 1) return null;
      return { kind: "id", id, query: String(id) };
    }
    const username = cleaned.startsWith("@") ? cleaned.slice(1).trim() : cleaned;
    if (!username || username.length > 64 || /[\s\u0000-\u001f\u007f]/.test(username)) {
      return null;
    }
    return { kind: "username", username, query: username };
  }

  function validateAttachment(attachment) {
    if (attachment === null || attachment === undefined) return { ok: true, value: null };
    if (typeof attachment !== "object" || Array.isArray(attachment)) {
      return { ok: false, error: "Invalid attachment." };
    }
    const kind = String(attachment.kind || "").trim().toLowerCase();
    if (kind === "public") {
      const slug = String(attachment.slug || "").trim().toLowerCase();
      if (!slug || slug.length > 64 || !SLUG_PATTERN.test(slug)) {
        return { ok: false, error: "Invalid public project link." };
      }
      const rawRevision = attachment.revision;
      let revision = null;
      if (rawRevision !== null && rawRevision !== undefined && rawRevision !== "") {
        const parsed = Number.parseInt(String(rawRevision), 10);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
          return { ok: false, error: "Invalid public project revision." };
        }
        revision = parsed;
      }
      const title = String(attachment.title || slug).trim().slice(0, 120);
      return { ok: true, value: { kind: "public", slug, revision, title } };
    }
    if (kind === "example") {
      const exampleId = String(attachment.exampleId || "").trim().toLowerCase();
      if (!exampleId || !EXAMPLE_ID_PATTERN.test(exampleId)) {
        return { ok: false, error: "Invalid built-in example." };
      }
      const title = String(attachment.title || exampleId).trim().slice(0, 120);
      return { ok: true, value: { kind: "example", exampleId, title } };
    }
    if (kind === "private") {
      const project = attachment.project;
      if (!project || typeof project !== "object" || Array.isArray(project)) {
        return { ok: false, error: "Invalid private project attachment." };
      }
      const files = project.files;
      const fileCount = Array.isArray(files)
        ? files.length
        : (files && typeof files === "object" ? Object.keys(files).length : 0);
      if (fileCount < 1 || fileCount > MAX_PRIVATE_FILES) {
        return { ok: false, error: "The private project attachment must contain between 1 and 128 files." };
      }
      const serialized = JSON.stringify(project);
      const sizeBytes = encoder ? encoder.encode(serialized).byteLength : serialized.length;
      if (sizeBytes > MAX_PRIVATE_PROJECT_BYTES) {
        return { ok: false, error: "The project attachment exceeds 1 MB." };
      }
      const name = String(attachment.name || project.name || "project").trim().slice(0, 120) || "project";
      const description = String(attachment.description || project.description || "").trim().slice(0, 500);
      return {
        ok: true,
        value: { kind: "private", name, description, fileCount, sizeBytes, project }
      };
    }
    return { ok: false, error: "Unsupported attachment type." };
  }

  function validateMessageDraft(draft = {}) {
    const hasPeer = Number.isSafeInteger(Number(draft.peerId)) && Number(draft.peerId) >= 1;
    let recipient = null;
    const allowId = draft.allowId !== false;
    if (!hasPeer) {
      recipient = parseRecipientInput(draft.recipient, { allowId });
      if (!recipient) {
        return {
          ok: false,
          error: allowId ? "Enter a valid user ID or unique username." : "Enter a valid unique username."
        };
      }
    }

    const bodyNormalized = String(draft.body ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const charCount = countMessageCharacters(bodyNormalized);
    if (charCount > MAX_MESSAGE_LENGTH) {
      return { ok: false, error: "Messages can contain at most 1000 characters." };
    }

    const attResult = validateAttachment(draft.attachment ?? null);
    if (!attResult.ok) return attResult;

    const bodyTrimmed = bodyNormalized.trim();
    if (!bodyTrimmed && !attResult.value) {
      return { ok: false, error: "Write a message or attach a project before sending." };
    }

    let expireAfterDays = null;
    if (draft.expireEnabled !== false) {
      const rawDays = draft.expireAfterDays === undefined ? DEFAULT_EXPIRE_DAYS : draft.expireAfterDays;
      const days = typeof rawDays === "number" ? rawDays : Number.parseInt(String(rawDays ?? ""), 10);
      if (!Number.isInteger(days) || days < MIN_EXPIRE_DAYS || days > MAX_EXPIRE_DAYS) {
        return { ok: false, error: "Expiration after sending must be between 1 and 90 days." };
      }
      expireAfterDays = days;
    }

    let deleteAfterReadMinutes = null;
    if (draft.deleteAfterReadEnabled !== false) {
      const rawMins = draft.deleteAfterReadMinutes === undefined ? DEFAULT_READ_DELETE_MINUTES : draft.deleteAfterReadMinutes;
      const mins = typeof rawMins === "number" ? rawMins : Number.parseInt(String(rawMins ?? ""), 10);
      if (!Number.isInteger(mins) || mins < MIN_READ_DELETE_MINUTES || mins > MAX_READ_DELETE_MINUTES) {
        return { ok: false, error: "Expiration after reading must be between 1 and 1440 minutes." };
      }
      deleteAfterReadMinutes = mins;
    }

    return {
      ok: true,
      value: {
        peerId: hasPeer ? Number(draft.peerId) : null,
        recipient,
        body: bodyTrimmed,
        charCount,
        attachment: attResult.value,
        expireAfterDays,
        deleteAfterReadMinutes
      }
    };
  }

  function parseIsoMs(value) {
    if (!value) return null;
    const ms = Date.parse(String(value));
    return Number.isFinite(ms) ? ms : null;
  }

  function isMessageExpired(message, nowMs = Date.now()) {
    const expiresMs = parseIsoMs(message?.expiresAt);
    return expiresMs !== null && expiresMs <= nowMs;
  }

  function formatRemainingDuration(remainingMs, translate) {
    const t = typeof translate === "function" ? translate : (k, vars) => (
      String(k).replace(/\{(\w+)\}/g, (m, key) => (vars && hasOwn(vars, key) ? String(vars[key]) : m))
    );
    if (remainingMs <= 0) return t("Expired");
    const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    if (totalMinutes < 60) {
      return t("Expires in {count}m", { count: totalMinutes });
    }
    const totalHours = Math.ceil(totalMinutes / 60);
    if (totalHours < 48) {
      return t("Expires in {count}h", { count: totalHours });
    }
    const totalDays = Math.ceil(totalHours / 24);
    return t("Expires in {count}d", { count: totalDays });
  }

  function formatRetentionSummary(message, nowMs = Date.now(), translate) {
    const t = typeof translate === "function" ? translate : (k, vars) => (
      String(k).replace(/\{(\w+)\}/g, (m, key) => (vars && hasOwn(vars, key) ? String(vars[key]) : m))
    );
    const parts = [];
    const expiresMs = parseIsoMs(message?.expiresAt);
    if (expiresMs !== null) {
      parts.push(formatRemainingDuration(expiresMs - nowMs, t));
    }
    const readMinutes = Number(message?.deleteAfterReadMinutes);
    if (!message?.readAt && Number.isInteger(readMinutes) && readMinutes >= 1) {
      parts.push(t("Deletes {minutes} min after read", { minutes: readMinutes }));
    }
    if (!parts.length) {
      parts.push(t("No auto-delete"));
    }
    return parts;
  }

  function formatBytesCompact(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  }

  function formatMessageTimestamp(isoString) {
    const ms = parseIsoMs(isoString);
    if (ms === null) return "";
    try {
      const locale = scope.WebMarsI18n?.getLanguage?.() || undefined;
      return new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit"
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(11, 16);
    }
  }

  function formatPresetLabel(minutes) {
    return minutes === 1440 ? "24h" : (minutes === 60 ? "1h" : `${minutes}m`);
  }

  function avatarInitial(name) {
    const cleaned = String(name || "?").replace(/^@/, "").trim();
    return (cleaned[0] || "?").toUpperCase();
  }

  function avatarToneIndex(id) {
    const n = Math.abs(Number(id) || 0);
    return n % 4;
  }

  const ICONS = Object.freeze({
    copy: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    paperclip: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
    timer: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/></svg>',
    lock: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    shield: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
  });

  function formatDayKey(isoString) {
    const ms = parseIsoMs(isoString);
    if (ms === null) return "";
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function formatDayLabel(isoString, t) {
    const ms = parseIsoMs(isoString);
    if (ms === null) return "";
    const d = new Date(ms);
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, "0")}-${String(yest.getDate()).padStart(2, "0")}`;
    const key = formatDayKey(isoString);
    if (key === todayKey) return t("Today");
    if (key === yestKey) return t("Yesterday");
    try {
      const locale = scope.WebMarsI18n?.getLanguage?.() || undefined;
      return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" }).format(d);
    } catch {
      return key;
    }
  }

  function createUserMessagingWindow(deps) {
    const {
      refs, windowManager, translate, runDialogForm, runDialogConfirm,
      announceActionStatus, postMarsMessage, cloudRequestJson, publicLibrary,
      getCurrentUser, getExamples, listPrivateProjects, loadPrivateProject,
      serializePrivateProject, openPublicProject, openExample, importPrivateProject
    } = deps;
    const t = typeof translate === "function" ? translate : (k) => String(k ?? "");

    const win = document.createElement("section");
    win.id = "window-user-chat";
    win.className = "desktop-window window-hidden tool-window dialog-window mobile-panel-window chat-window";
    Object.assign(win.style, {
      left: "100px",
      top: "52px",
      width: "960px",
      height: "620px",
      minWidth: "300px",
      minHeight: "340px"
    });

    win.innerHTML = `
      <div class="window-titlebar">
        <span class="window-title" data-chat-i18n="Messages"></span>
        <div class="window-controls">
          <button class="win-btn" data-win-action="min" type="button">_</button>
          <button class="win-btn" data-win-action="max" type="button">[]</button>
          <button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>
        </div>
      </div>
      <div class="window-content chat-content" data-chat-pane="list">
        <div class="chat-body">
          <aside class="chat-sidebar" data-chat-aria="Conversations">
            <div class="chat-sidebar-head">
              <div class="chat-me-card">
                <span class="chat-avatar chat-avatar-me" data-chat="me-avatar" aria-hidden="true">?</span>
                <div class="chat-me-meta">
                  <strong class="chat-me-name" data-chat="identity"></strong>
                  <span class="chat-me-sub" data-chat="e2ee-me-status"></span>
                </div>
              </div>
              <div class="chat-head-actions">
                <button class="chat-icon-btn" type="button" data-chat="copy-id" data-chat-title="Copy ID" aria-label="Copy ID">${ICONS.copy}</button>
                <button class="chat-icon-btn" type="button" data-chat="refresh" data-chat-title="Refresh" aria-label="Refresh">${ICONS.refresh}</button>
              </div>
            </div>
            <form class="chat-search-form" data-chat="lookup-form">
              <div class="chat-search-box">
                <label for="chat-recipient-input" class="chat-sr-only" data-chat="recipient-label"></label>
                <div class="chat-search-pill">
                  <span class="chat-search-icon" aria-hidden="true">${ICONS.search}</span>
                  <input id="chat-recipient-input" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="chat-recipient-listbox" autocomplete="off" spellcheck="false" data-chat="recipient-input" />
                  <button class="chat-icon-btn chat-clear-search" type="button" data-chat="clear-search" data-chat-title="Clear" aria-label="Clear" hidden>×</button>
                  <button class="chat-icon-btn chat-search-submit" type="submit" data-chat="lookup-submit" data-chat-title="Find" aria-label="Find">→</button>
                </div>
                <ul id="chat-recipient-listbox" class="chat-suggest-listbox" role="listbox" data-chat="suggest-listbox" hidden></ul>
              </div>
            </form>
            <div class="chat-conv-list" data-chat="conv-list"></div>
          </aside>
          <section class="chat-main">
            <header class="chat-thread-header">
              <button class="chat-icon-btn chat-back-btn" type="button" data-chat="back" data-chat-title="Back" aria-label="Back">${ICONS.back}</button>
              <span class="chat-avatar chat-avatar-peer" data-chat="peer-avatar" data-tone="0" aria-hidden="true" hidden>?</span>
              <div class="chat-peer-heading">
                <div class="chat-peer-line">
                  <strong data-chat="peer-name"></strong>
                  <span class="chat-peer-id" data-chat="peer-id"></span>
                </div>
                <button type="button" class="chat-e2ee-pill" data-chat="e2ee-badge" hidden>
                  ${ICONS.shield}<span data-chat="e2ee-label"></span>
                </button>
              </div>
              <div class="chat-thread-actions">
                <button class="chat-icon-btn" type="button" data-chat="pin-settings" data-chat-title="Contact PIN" aria-label="Contact PIN" hidden>${ICONS.lock}</button>
                <button class="chat-icon-btn" type="button" data-chat="thread-refresh" data-chat-title="Refresh" aria-label="Refresh">${ICONS.refresh}</button>
              </div>
            </header>
            <p class="chat-status" data-chat="status" role="status" aria-live="polite"></p>
            <div class="chat-messages-wrap">
              <div class="chat-messages" data-chat="messages" role="log" aria-live="polite"></div>
              <button type="button" class="chat-scroll-bottom-btn" data-chat="scroll-bottom" data-chat-title="Jump to latest" aria-label="Jump to latest" hidden>${ICONS.down}</button>
            </div>
            <form class="chat-composer" data-chat="composer">
              <div class="chat-attachment-chip" data-chat="attachment-chip" hidden></div>
              <div class="chat-popover" data-chat="attach-popover" hidden>
                <button type="button" class="chat-popover-item" data-chat="attach-public" data-chat-i18n="Attach Public Project"></button>
                <button type="button" class="chat-popover-item" data-chat="attach-example" data-chat-i18n="Attach Example"></button>
                <button type="button" class="chat-popover-item" data-chat="attach-private" data-chat-i18n="Attach Private Project"></button>
              </div>
              <div class="chat-popover chat-timer-popover" data-chat="timer-popover" hidden>
                <div class="chat-retention-row">
                  <label class="chat-retention-check">
                    <input type="checkbox" checked data-chat="expire-enabled" />
                    <span data-chat-i18n="Delete after sending"></span>
                  </label>
                  <input type="number" class="chat-retention-num" min="${MIN_EXPIRE_DAYS}" max="${MAX_EXPIRE_DAYS}" step="1" value="${DEFAULT_EXPIRE_DAYS}" data-chat="expire-days" />
                  <span class="chat-retention-unit" data-chat-i18n="days"></span>
                </div>
                <div class="chat-retention-row">
                  <label class="chat-retention-check">
                    <input type="checkbox" checked data-chat="read-delete-enabled" />
                    <span data-chat-i18n="Delete after read"></span>
                  </label>
                  <input type="number" class="chat-retention-num" min="${MIN_READ_DELETE_MINUTES}" max="${MAX_READ_DELETE_MINUTES}" step="1" value="${DEFAULT_READ_DELETE_MINUTES}" data-chat="read-delete-minutes" />
                  <span class="chat-retention-unit" data-chat-i18n="min"></span>
                </div>
                <div class="chat-presets">
                  ${READ_DELETE_PRESETS.map((minutes) => (
                    `<button type="button" class="tool-btn chat-preset-btn" data-chat-preset="${minutes}">${formatPresetLabel(minutes)}</button>`
                  )).join("")}
                </div>
              </div>
              <div class="chat-composer-bar">
                <div class="chat-composer-tools">
                  <button class="chat-icon-btn" type="button" data-chat="toggle-attach" data-chat-title="Attach" aria-label="Attach">${ICONS.paperclip}</button>
                  <button class="chat-icon-btn chat-timer-toggle" type="button" data-chat="toggle-timer" data-chat-title="Auto-delete" aria-label="Auto-delete">
                    ${ICONS.timer}<span class="chat-mini-badge" data-chat="timer-badge"></span>
                  </button>
                  <button class="chat-icon-btn chat-pin-toggle" type="button" data-chat="toggle-pin" data-chat-title="Protect with 4-digit PIN" aria-label="Protect with 4-digit PIN" aria-pressed="false">${ICONS.lock}</button>
                </div>
                <label for="chat-compose-input" class="chat-sr-only" data-chat-i18n="Message"></label>
                <textarea id="chat-compose-input" class="chat-compose-input" maxlength="${MAX_MESSAGE_LENGTH}" rows="1" data-chat="compose-input"></textarea>
                <span class="chat-char-counter" data-chat="char-counter">0/${MAX_MESSAGE_LENGTH}</span>
                <button class="chat-send-btn" type="submit" data-chat="send" data-chat-title="Send" aria-label="Send">${ICONS.send}</button>
              </div>
            </form>
          </section>
        </div>
      </div>
    `;

    refs.windows.desktop.appendChild(win);
    windowManager.registerWindow(win);

    const q = (selector) => win.querySelector(selector);
    const content = q(".chat-content");
    const meAvatarEl = q('[data-chat="me-avatar"]');
    const identityEl = q('[data-chat="identity"]');
    const e2eeMeStatusEl = q('[data-chat="e2ee-me-status"]');
    const copyIdBtn = q('[data-chat="copy-id"]');
    const refreshBtn = q('[data-chat="refresh"]');
    const statusEl = q('[data-chat="status"]');
    const lookupForm = q('[data-chat="lookup-form"]');
    const recipientLabelEl = q('[data-chat="recipient-label"]');
    const recipientInput = q('[data-chat="recipient-input"]');
    const clearSearchBtn = q('[data-chat="clear-search"]');
    const suggestListboxEl = q('[data-chat="suggest-listbox"]');
    const convListEl = q('[data-chat="conv-list"]');
    const backBtn = q('[data-chat="back"]');
    const peerAvatarEl = q('[data-chat="peer-avatar"]');
    const peerNameEl = q('[data-chat="peer-name"]');
    const peerIdEl = q('[data-chat="peer-id"]');
    const e2eeBadgeBtn = q('[data-chat="e2ee-badge"]');
    const e2eeLabelEl = q('[data-chat="e2ee-label"]');
    const pinSettingsBtn = q('[data-chat="pin-settings"]');
    const threadRefreshBtn = q('[data-chat="thread-refresh"]');
    const messagesEl = q('[data-chat="messages"]');
    const scrollBottomBtn = q('[data-chat="scroll-bottom"]');
    const composerForm = q('[data-chat="composer"]');
    const attachmentChipEl = q('[data-chat="attachment-chip"]');
    const attachPopoverEl = q('[data-chat="attach-popover"]');
    const timerPopoverEl = q('[data-chat="timer-popover"]');
    const toggleAttachBtn = q('[data-chat="toggle-attach"]');
    const toggleTimerBtn = q('[data-chat="toggle-timer"]');
    const timerBadgeEl = q('[data-chat="timer-badge"]');
    const togglePinBtn = q('[data-chat="toggle-pin"]');
    const attachPublicBtn = q('[data-chat="attach-public"]');
    const attachExampleBtn = q('[data-chat="attach-example"]');
    const attachPrivateBtn = q('[data-chat="attach-private"]');
    const expireEnabledEl = q('[data-chat="expire-enabled"]');
    const expireDaysEl = q('[data-chat="expire-days"]');
    const readDeleteEnabledEl = q('[data-chat="read-delete-enabled"]');
    const readDeleteMinutesEl = q('[data-chat="read-delete-minutes"]');
    const presetButtons = [...win.querySelectorAll("[data-chat-preset]")];
    const composeInput = q('[data-chat="compose-input"]');
    const charCounterEl = q('[data-chat="char-counter"]');
    const sendBtn = q('[data-chat="send"]');

    let conversations = [];
    let selectedPeer = null; // { id, username }
    let threadMessages = [];
    let pendingAttachment = null;
    let pollTimer = null;
    let expiryTimer = null;
    let isSending = false;
    let requestEpoch = 0;
    let threadRequestId = 0;
    let threadRenderToken = 0;
    let peerKeyRequestId = 0;
    let suggestRequestId = 0;
    let suggestTimer = null;
    let suggestions = [];
    let activeSuggestionIndex = -1;
    let latestResolvedById = new Map();

    function isCurrentUserAdmin() {
      const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      return user?.isAdmin === true;
    }

    function hasConversationWith(peerId) {
      const target = Number(peerId) || 0;
      if (!target) return false;
      return conversations.some((conv) => Number(conv?.peer?.id) === target);
    }

    function supportsFieldSizing() {
      return typeof scope.CSS?.supports === "function" && scope.CSS.supports("field-sizing", "content");
    }

    function closeSuggestions() {
      if (suggestTimer !== null) {
        scope.clearTimeout(suggestTimer);
        suggestTimer = null;
      }
      suggestRequestId += 1;
      suggestions = [];
      activeSuggestionIndex = -1;
      suggestListboxEl.hidden = true;
      suggestListboxEl.innerHTML = "";
      recipientInput.setAttribute("aria-expanded", "false");
      recipientInput.removeAttribute("aria-activedescendant");
    }

    function renderSuggestions() {
      const isAdmin = isCurrentUserAdmin();
      if (!suggestions.length) {
        suggestListboxEl.hidden = true;
        suggestListboxEl.innerHTML = "";
        recipientInput.setAttribute("aria-expanded", "false");
        recipientInput.removeAttribute("aria-activedescendant");
        return;
      }
      suggestListboxEl.hidden = false;
      recipientInput.setAttribute("aria-expanded", "true");
      suggestListboxEl.innerHTML = suggestions.map((entry, idx) => {
        const optionId = `chat-suggest-opt-${idx}`;
        const isActive = idx === activeSuggestionIndex;
        const uname = String(entry?.username || "");
        const idPart = isAdmin && Number(entry?.id) > 0
          ? `<span class="chat-suggest-id">#${Number(entry.id)}</span>`
          : "";
        return `
          <li id="${optionId}" class="chat-suggest-item${isActive ? " active" : ""}" role="option" aria-selected="${isActive ? "true" : "false"}" data-suggest-index="${idx}">
            <span class="chat-avatar chat-avatar-sm" data-tone="${avatarToneIndex(entry?.id || uname.length)}" aria-hidden="true">${escapeHtml(avatarInitial(uname))}</span>
            <span class="chat-suggest-name">@${escapeHtml(uname)}</span>
            ${idPart}
          </li>
        `;
      }).join("");
      if (activeSuggestionIndex >= 0 && activeSuggestionIndex < suggestions.length) {
        recipientInput.setAttribute("aria-activedescendant", `chat-suggest-opt-${activeSuggestionIndex}`);
      } else {
        recipientInput.removeAttribute("aria-activedescendant");
      }
      suggestListboxEl.querySelectorAll("[data-suggest-index]").forEach((item) => {
        item.addEventListener("mousedown", (event) => {
          event.preventDefault();
        });
        item.addEventListener("click", () => {
          const idx = Number(item.dataset.suggestIndex);
          const picked = suggestions[idx];
          if (picked) void chooseSuggestion(picked);
        });
      });
    }

    async function chooseSuggestion(entry) {
      if (!entry) return;
      const epoch = requestEpoch;
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      closeSuggestions();
      if (Number(entry.id) > 0 && entry.username) {
        if (Number(entry.id) === Number(me?.id)) {
          setStatus(t("You cannot send a message to yourself."), "error");
          return;
        }
        recipientInput.value = "";
        clearSearchBtn.hidden = true;
        setStatus("");
        await selectPeer({ id: Number(entry.id), username: String(entry.username) });
        return;
      }
      const username = String(entry.username || "").trim();
      if (!username) return;
      setStatus(t("Looking up user..."));
      try {
        const payload = await cloudRequestJson(`/messages/users/lookup?q=${encodeURIComponent(username)}`);
        if (epoch !== requestEpoch) return;
        const found = payload?.user;
        if (!found || !Number(found.id)) {
          setStatus(t("User not found."), "error");
          return;
        }
        if (Number(found.id) === Number(me?.id)) {
          setStatus(t("You cannot send a message to yourself."), "error");
          return;
        }
        recipientInput.value = "";
        clearSearchBtn.hidden = true;
        setStatus("");
        await selectPeer(found);
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("User not found.")), "error");
      }
    }

    function scheduleSuggestions() {
      if (suggestTimer !== null) {
        scope.clearTimeout(suggestTimer);
        suggestTimer = null;
      }
      const raw = String(recipientInput.value || "").trim();
      clearSearchBtn.hidden = !raw;
      if (!raw) {
        closeSuggestions();
        return;
      }
      const isAdmin = isCurrentUserAdmin();
      if (!isAdmin && /^#?\d+$/.test(raw)) {
        closeSuggestions();
        return;
      }
      const epoch = requestEpoch;
      const reqId = ++suggestRequestId;
      suggestTimer = scope.setTimeout(async () => {
        suggestTimer = null;
        try {
          const payload = await cloudRequestJson(`/messages/users/suggest?q=${encodeURIComponent(raw)}`);
          if (epoch !== requestEpoch || reqId !== suggestRequestId) return;
          const items = Array.isArray(payload?.suggestions) ? payload.suggestions : [];
          suggestions = items.filter((entry) => entry && typeof entry.username === "string" && entry.username.trim());
          activeSuggestionIndex = -1;
          renderSuggestions();
        } catch {
          if (epoch !== requestEpoch || reqId !== suggestRequestId) return;
          suggestions = [];
          activeSuggestionIndex = -1;
          renderSuggestions();
        }
      }, SUGGEST_DEBOUNCE_MS);
    }

    function updateComposerEnabled() {
      const enabled = Boolean(selectedPeer);
      composerForm.dataset.disabled = enabled ? "false" : "true";
      composeInput.disabled = !enabled;
      toggleAttachBtn.disabled = !enabled;
      toggleTimerBtn.disabled = !enabled;
      togglePinBtn.disabled = !enabled;
      if (!enabled) {
        closePopovers();
        sendBtn.disabled = true;
      } else {
        sendBtn.disabled = isSending || peerKeyLoading;
      }
    }

    let myKeyPair = null;
    let ensureKeyPromise = null;
    let ensureKeyEpoch = -1;
    let ensureKeyOwnerId = 0;
    let peerPublicKey = null; // { publicKeyJwk, fingerprint }
    let peerPublicKeyOwnerId = 0;
    let peerKeyLoading = false;
    let peerKeyError = false;
    let peerKeyMismatch = false;
    let confirmedNoPeerKeyForPeerId = 0;
    let pinLockOutgoing = false;
    const PIN_REVEAL_DURATION_MS = 60 * 1000;
    const unlockedMessageTexts = new Map(); // msgId -> { text, hideAtMs }
    const unlockTimers = new Map(); // msgId -> timeoutId
    const decryptedCache = new Map(); // msgId -> { text, pinLocked, innerCipherBytes?, pinMeta? }

    function relockMessage(msgId, shouldRender = true) {
      const timerId = unlockTimers.get(msgId);
      if (timerId !== undefined) {
        scope.clearTimeout(timerId);
        unlockTimers.delete(msgId);
      }
      if (unlockedMessageTexts.delete(msgId) && shouldRender) {
        void renderThread();
      }
    }

    function relockAllMessages(shouldRender = false) {
      unlockTimers.forEach((timerId) => scope.clearTimeout(timerId));
      unlockTimers.clear();
      const hadUnlocked = unlockedMessageTexts.size > 0;
      unlockedMessageTexts.clear();
      if (hadUnlocked && shouldRender) void renderThread();
    }

    function revealPinMessageTemporarily(msgId, plaintext) {
      relockMessage(msgId, false);
      unlockedMessageTexts.set(msgId, {
        text: plaintext,
        hideAtMs: Date.now() + PIN_REVEAL_DURATION_MS
      });
      const timerId = scope.setTimeout(() => {
        relockMessage(msgId, true);
      }, PIN_REVEAL_DURATION_MS);
      unlockTimers.set(msgId, timerId);
    }

    function isWindowVisible() {
      return !win.classList.contains("window-hidden") && !win.classList.contains("window-minimized");
    }

    function closePopovers() {
      attachPopoverEl.hidden = true;
      timerPopoverEl.hidden = true;
    }

    function setStatus(message, tone = "") {
      if (!statusEl) return;
      statusEl.textContent = String(message || "");
      statusEl.dataset.tone = tone;
    }

    async function ensureMyE2eeKey() {
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      if (!me?.id || !getSubtleCrypto()) return null;
      const epoch = requestEpoch;
      const ownerId = Number(me.id);
      if (ensureKeyPromise && ensureKeyEpoch === epoch && ensureKeyOwnerId === ownerId) {
        return ensureKeyPromise;
      }
      ensureKeyEpoch = epoch;
      ensureKeyOwnerId = ownerId;
      const task = (async () => {
        const storeKey = `user-${ownerId}`;
        let stored;
        try {
          stored = await idbGet(E2EE_KEYS_STORE, storeKey, { strict: true });
        } catch {
          // Do not overwrite an existing local/server key after a transient read failure.
          setStatus(t("Could not save the encryption key locally. Messages were not enabled for this browser."), "error");
          return null;
        }
        if (epoch !== requestEpoch) return null;
        if (stored?.publicJwk && !stored?.privateKey && stored?.privateJwk) {
          try {
            const migratedKey = await importPrivateKey(stored.privateJwk);
            const upgraded = {
              publicJwk: canonicalPublicJwk(stored.publicJwk),
              privateKey: migratedKey,
              fingerprint: stored.fingerprint || await computeKeyFingerprint(stored.publicJwk)
            };
            if (epoch !== requestEpoch) return null;
            await idbSet(E2EE_KEYS_STORE, storeKey, upgraded, { strict: true });
            stored = upgraded;
          } catch {
            // Keep legacy record in place if browser refuses CryptoKey storage.
          }
        }
        let persisted = true;
        if (!stored?.publicJwk || (!stored?.privateKey && !stored?.privateJwk)) {
          stored = await generateUserKeyPair();
          if (epoch !== requestEpoch) return null;
          try {
            await idbSet(E2EE_KEYS_STORE, storeKey, stored, { strict: true });
          } catch {
            persisted = false;
            setStatus(t("Could not save the encryption key locally. Messages were not enabled for this browser."), "error");
          }
        }
        const current = typeof getCurrentUser === "function" ? getCurrentUser() : null;
        if (epoch !== requestEpoch || Number(current?.id) !== ownerId) return null;
        if (!persisted) return null;
        myKeyPair = stored;
        try {
          await cloudRequestJson("/messages/keys/me", {
            method: "PUT",
            body: { publicKeyJwk: stored.publicJwk, fingerprint: stored.fingerprint }
          });
        } catch {
          // Offline / server without key endpoint yet; keep local key.
        }
        if (epoch !== requestEpoch) return null;
        updateIdentity();
        return stored;
      })();
      ensureKeyPromise = task;
      try {
        return await task;
      } finally {
        if (ensureKeyPromise === task) ensureKeyPromise = null;
      }
    }

    async function fetchPeerKey(peerId, peerUsername = "") {
      const reqId = ++peerKeyRequestId;
      const epoch = requestEpoch;
      const normalizedPeerId = Number(peerId) || 0;
      const resolvedUsername = String(peerUsername || selectedPeer?.username || "").trim();
      peerPublicKey = null;
      peerPublicKeyOwnerId = 0;
      peerKeyLoading = normalizedPeerId > 0;
      peerKeyError = false;
      peerKeyMismatch = false;
      confirmedNoPeerKeyForPeerId = 0;
      if (!normalizedPeerId) {
        peerKeyLoading = false;
        return null;
      }
      updateE2eeHeader();
      try {
        const keyUrl = (!hasConversationWith(normalizedPeerId) && resolvedUsername)
          ? `/messages/keys/${encodeURIComponent(String(normalizedPeerId))}?username=${encodeURIComponent(resolvedUsername)}`
          : `/messages/keys/${encodeURIComponent(String(normalizedPeerId))}`;
        const payload = await cloudRequestJson(keyUrl);
        if (reqId !== peerKeyRequestId || epoch !== requestEpoch || Number(selectedPeer?.id) !== normalizedPeerId) {
          return null;
        }
        const serverPeerKey = payload?.key?.publicKeyJwk ? payload.key : null;
        peerPublicKey = serverPeerKey;
        peerPublicKeyOwnerId = serverPeerKey ? normalizedPeerId : 0;
        const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
        if (me?.id) {
          const pinStoreKey = `peer-key-${me.id}-${normalizedPeerId}`;
          let existingPin = null;
          try {
            existingPin = await idbGet(E2EE_PINS_STORE, pinStoreKey, { strict: true });
          } catch {
            if (reqId !== peerKeyRequestId || epoch !== requestEpoch || Number(selectedPeer?.id) !== normalizedPeerId) {
              return null;
            }
            peerKeyError = true;
            peerKeyLoading = false;
            updateE2eeHeader();
            return null;
          }
          if (reqId !== peerKeyRequestId || epoch !== requestEpoch || Number(selectedPeer?.id) !== normalizedPeerId) {
            return null;
          }
          if (serverPeerKey?.publicKeyJwk) {
            if (!existingPin?.publicKeyJwk) {
              try {
                await idbSet(E2EE_PINS_STORE, pinStoreKey, {
                  publicKeyJwk: canonicalPublicJwk(serverPeerKey.publicKeyJwk),
                  fingerprint: serverPeerKey.fingerprint || await computeKeyFingerprint(serverPeerKey.publicKeyJwk),
                  pinnedAt: Date.now()
                });
              } catch {
                // In-memory pin still guards this session.
              }
            } else {
              const expected = JSON.stringify(canonicalPublicJwk(existingPin.publicKeyJwk));
              const actual = JSON.stringify(canonicalPublicJwk(serverPeerKey.publicKeyJwk));
              if (expected !== actual) {
                peerKeyMismatch = true;
              }
            }
          } else if (existingPin?.publicKeyJwk) {
            peerKeyMismatch = true;
          } else {
            confirmedNoPeerKeyForPeerId = normalizedPeerId;
          }
        }
      } catch {
        if (reqId !== peerKeyRequestId || epoch !== requestEpoch || Number(selectedPeer?.id) !== normalizedPeerId) {
          return null;
        }
        peerPublicKey = null;
        peerPublicKeyOwnerId = 0;
        peerKeyError = true;
        confirmedNoPeerKeyForPeerId = 0;
      } finally {
        if (reqId === peerKeyRequestId && epoch === requestEpoch) {
          peerKeyLoading = false;
        }
      }
      updateE2eeHeader();
      return peerPublicKey;
    }

    async function getContactPin(peerId) {
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      if (!me?.id || !peerId) return "";
      return String((await idbGet(E2EE_PINS_STORE, `pin-${me.id}-${peerId}`)) || "");
    }

    async function setContactPin(peerId, pin) {
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      if (!me?.id || !peerId) return;
      await idbSet(E2EE_PINS_STORE, `pin-${me.id}-${peerId}`, String(pin || "").trim());
    }

    function updateIdentity() {
      const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const isAdmin = user?.isAdmin === true;
      if (user && user.id) {
        identityEl.textContent = isAdmin ? `@${user.username || "user"} · #${user.id}` : `@${user.username || "user"}`;
        meAvatarEl.textContent = avatarInitial(user.username || "U");
        e2eeMeStatusEl.textContent = myKeyPair ? t("E2EE ready") : t("Initializing E2EE...");
        copyIdBtn.hidden = !isAdmin;
        copyIdBtn.disabled = !isAdmin;
      } else {
        identityEl.textContent = t("Not signed in");
        meAvatarEl.textContent = "?";
        e2eeMeStatusEl.textContent = "";
        copyIdBtn.hidden = true;
        copyIdBtn.disabled = true;
      }
      if (recipientLabelEl) {
        recipientLabelEl.textContent = isAdmin ? t("User ID or username") : t("Username");
      }
      recipientInput.placeholder = isAdmin ? t("e.g. alice or #42") : t("e.g. alice");
    }

    function updateE2eeHeader() {
      if (!selectedPeer) {
        e2eeBadgeBtn.hidden = true;
        pinSettingsBtn.hidden = true;
        return;
      }
      pinSettingsBtn.hidden = false;
      e2eeBadgeBtn.hidden = false;
      if (peerKeyLoading) {
        e2eeBadgeBtn.dataset.state = "pending";
        e2eeLabelEl.textContent = t("Checking key...");
        e2eeBadgeBtn.title = t("Checking encryption key...");
      } else if (peerKeyMismatch) {
        e2eeBadgeBtn.dataset.state = "mismatch";
        e2eeLabelEl.textContent = `${t("E2EE")} !`;
        e2eeBadgeBtn.title = t("Encrypted message (could not decrypt with this device key).");
      } else if (peerKeyError) {
        e2eeBadgeBtn.dataset.state = "mismatch";
        e2eeLabelEl.textContent = t("Key unavailable");
        e2eeBadgeBtn.title = t("Could not verify the recipient's encryption key right now.");
      } else if (peerPublicKey && myKeyPair) {
        e2eeBadgeBtn.dataset.state = "active";
        e2eeLabelEl.textContent = t("E2EE");
        e2eeBadgeBtn.title = t("End-to-end encrypted (click for safety number)");
      } else {
        e2eeBadgeBtn.dataset.state = "pending";
        e2eeLabelEl.textContent = t("No key yet");
        e2eeBadgeBtn.title = t("Recipient has not opened Messages yet to publish an E2EE key.");
      }
    }

    function updateRetentionInputs() {
      const expireOn = expireEnabledEl.checked;
      expireDaysEl.disabled = !expireOn;
      const readOn = readDeleteEnabledEl.checked;
      readDeleteMinutesEl.disabled = !readOn;
      presetButtons.forEach((btn) => { btn.disabled = !readOn; });
      const parts = [];
      if (expireOn) parts.push(`${expireDaysEl.value || DEFAULT_EXPIRE_DAYS}d`);
      if (readOn) {
        const mins = Number(readDeleteMinutesEl.value) || DEFAULT_READ_DELETE_MINUTES;
        parts.push(formatPresetLabel(mins));
      }
      timerBadgeEl.textContent = parts.length ? parts.join("·") : "";
      timerBadgeEl.hidden = !parts.length;
    }

    function updateCharCounter() {
      const count = countMessageCharacters(composeInput.value);
      charCounterEl.textContent = `${count}/${MAX_MESSAGE_LENGTH}`;
      charCounterEl.dataset.state = count > MAX_MESSAGE_LENGTH ? "error" : (count >= 900 ? "warn" : "ok");
      if (!supportsFieldSizing()) {
        composeInput.style.height = "auto";
        composeInput.style.height = `${Math.min(composeInput.scrollHeight, 110)}px`;
      } else {
        composeInput.style.height = "";
      }
    }

    function updatePinToggleUi() {
      togglePinBtn.setAttribute("aria-pressed", pinLockOutgoing ? "true" : "false");
      togglePinBtn.classList.toggle("active", pinLockOutgoing);
    }

    function renderAttachmentChip() {
      if (!pendingAttachment) {
        attachmentChipEl.hidden = true;
        attachmentChipEl.innerHTML = "";
        return;
      }
      const kindLabel = pendingAttachment.kind === "public"
        ? t("Public Library")
        : (pendingAttachment.kind === "example" ? t("Built-in Example") : t("Private Project Copy"));
      const detail = pendingAttachment.kind === "public"
        ? `${pendingAttachment.title || pendingAttachment.slug} (${pendingAttachment.slug}${pendingAttachment.revision ? `@${pendingAttachment.revision}` : ""})`
        : pendingAttachment.kind === "example"
          ? `${pendingAttachment.title || pendingAttachment.exampleId} (${pendingAttachment.exampleId})`
          : `${pendingAttachment.name} · ${t("{count} file(s)", { count: pendingAttachment.fileCount })} · ${formatBytesCompact(pendingAttachment.sizeBytes)}`;
      attachmentChipEl.hidden = false;
      attachmentChipEl.innerHTML = `
        <span class="chat-att-badge">${escapeHtml(kindLabel)}</span>
        <span class="chat-att-detail">${escapeHtml(detail)}</span>
        <button type="button" class="chat-icon-btn chat-att-remove" data-chat="remove-attachment" aria-label="${escapeHtml(t("Remove"))}">×</button>
      `;
      attachmentChipEl.querySelector('[data-chat="remove-attachment"]')?.addEventListener("click", () => {
        pendingAttachment = null;
        renderAttachmentChip();
      });
    }

    function attachmentKindLabel(kind) {
      if (kind === "public") return t("Public Library");
      if (kind === "example") return t("Built-in Example");
      return t("Private Project Copy");
    }

    function renderConversations() {
      const isAdmin = isCurrentUserAdmin();
      const filterText = String(recipientInput.value || "").trim().replace(isAdmin ? /^[@#]/ : /^@/, "").toLowerCase();
      const visibleConversations = filterText
        ? conversations.filter((conv) => {
            const peer = conv.peer || {};
            return String(peer.username || "").toLowerCase().includes(filterText)
              || (isAdmin && String(peer.id || "").includes(filterText));
          })
        : conversations;
      if (!conversations.length) {
        const emptyMsg = isAdmin
          ? t("No conversations yet. Find a user by ID or username to start chatting.")
          : t("No conversations yet. Type at least 60% of a username to find someone.");
        convListEl.innerHTML = `<p class="chat-empty">${escapeHtml(emptyMsg)}</p>`;
        return;
      }
      if (!visibleConversations.length) {
        convListEl.innerHTML = `<p class="chat-empty">${escapeHtml(t("No matching conversations. Press Enter to find a user."))}</p>`;
        return;
      }
      convListEl.innerHTML = visibleConversations.map((conv) => {
        const peer = conv.peer || {};
        const peerId = Number(peer.id) || 0;
        const active = selectedPeer && Number(selectedPeer.id) === peerId;
        const unread = Math.max(0, Number(conv.unreadCount) || 0);
        const last = conv.lastMessage || null;
        let preview = "";
        if (last) {
          if (last.pinLocked) preview = `🔒 ${t("PIN-protected message")}`;
          else if (last.encryptedBody) preview = `🔒 ${t("Encrypted message")}`;
          else if (last.body) preview = String(last.body).slice(0, 60);
          else if (last.attachment) preview = `[${attachmentKindLabel(last.attachment.kind)}]`;
        }
        const time = last?.createdAt ? formatMessageTimestamp(last.createdAt) : "";
        return `
          <button type="button" class="chat-conv-item${active ? " active" : ""}" data-peer-id="${peerId}" aria-current="${active ? "true" : "false"}">
            <span class="chat-avatar" data-tone="${avatarToneIndex(peerId)}" aria-hidden="true">${escapeHtml(avatarInitial(peer.username))}</span>
            <div class="chat-conv-body">
              <div class="chat-conv-top">
                <strong class="chat-conv-name">@${escapeHtml(peer.username || "user")}</strong>
                ${time ? `<span class="chat-conv-time">${escapeHtml(time)}</span>` : ""}
              </div>
              <div class="chat-conv-bottom">
                <span class="chat-conv-preview">${escapeHtml(preview || t("No messages yet"))}</span>
                ${unread > 0 ? `<span class="chat-unread-badge" aria-label="${escapeHtml(t("{count} unread", { count: unread }))}">${unread}</span>` : ""}
              </div>
            </div>
          </button>
        `;
      }).join("");
      convListEl.querySelectorAll("[data-peer-id]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const peerId = Number(btn.dataset.peerId);
          const conv = conversations.find((entry) => Number(entry?.peer?.id) === peerId);
          if (conv?.peer) void selectPeer(conv.peer);
        });
      });
    }

    async function resolveMessageView(msg) {
      if (!msg.encryptedBody) {
        return { text: String(msg.body || ""), e2ee: false, locked: false };
      }
      const epoch = requestEpoch;
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const unlocked = unlockedMessageTexts.get(msg.id);
      if (unlocked) {
        if (Date.now() < unlocked.hideAtMs) {
          const remainingSec = Math.max(1, Math.ceil((unlocked.hideAtMs - Date.now()) / 1000));
          const cached = decryptedCache.get(msg.id);
          let isPinOnly = Boolean(cached?.pinOnly);
          if (!cached && typeof msg.encryptedBody === "string") {
            try { isPinOnly = JSON.parse(msg.encryptedBody)?.pinOnly === true; } catch {}
          }
          return { text: unlocked.text, e2ee: !isPinOnly, pinOnly: isPinOnly, locked: false, wasPinLocked: true, remainingSec };
        }
        relockMessage(msg.id, false);
      }
      if (decryptedCache.has(msg.id)) {
        const cached = decryptedCache.get(msg.id);
        if (!cached.pinLocked) return { text: cached.text, e2ee: !cached.pinOnly, locked: false };
        return { text: "", e2ee: !cached.pinOnly, locked: true, pinData: cached };
      }
      if (!myKeyPair || !me?.id) {
        return { text: t("Encrypted message (key unavailable on this device)."), e2ee: true, locked: false, undecryptable: true };
      }
      try {
        const peerIdForAuth = Number(msg.senderId) === Number(me.id) ? Number(msg.recipientId) : Number(msg.senderId);
        const pinStoreKey = `peer-key-${me.id}-${peerIdForAuth}`;
        let pinnedRecord = null;
        if (peerIdForAuth > 0) {
          try {
            pinnedRecord = await idbGet(E2EE_PINS_STORE, pinStoreKey, { strict: true });
          } catch {
            return { text: t("Encrypted message (could not decrypt with this device key)."), e2ee: true, locked: false, undecryptable: true };
          }
          if (epoch !== requestEpoch) {
            return { text: "", e2ee: true, locked: false, undecryptable: true };
          }
        }
        const activeServerPeerKey = (Number(selectedPeer?.id) === peerIdForAuth && peerPublicKeyOwnerId === peerIdForAuth && peerPublicKey?.publicKeyJwk && !peerKeyMismatch)
          ? peerPublicKey.publicKeyJwk
          : null;
        const expectedPeerPublicJwk = pinnedRecord?.publicKeyJwk || activeServerPeerKey || null;
        let parsedEnv = null;
        try {
          parsedEnv = typeof msg.encryptedBody === "string" ? JSON.parse(msg.encryptedBody) : msg.encryptedBody;
        } catch {}
        // Refuse to accept or cache pinOnly envelopes until we have confirmed
        // the peer has neither a local pin nor a published E2EE key.
        const keyConfirmedAbsent = peerIdForAuth > 0
          && Number(confirmedNoPeerKeyForPeerId) === peerIdForAuth
          && !peerKeyError
          && !peerKeyMismatch;
        if (parsedEnv?.pinOnly === true && !expectedPeerPublicJwk && !keyConfirmedAbsent) {
          return { text: t("Encrypted message (could not decrypt with this device key)."), e2ee: true, locked: false, undecryptable: true };
        }
        const res = await decryptMessageEnvelope({
          envelope: msg.encryptedBody,
          myUserId: me.id,
          myKeyPair,
          senderId: msg.senderId,
          recipientId: msg.recipientId,
          expectedPeerPublicJwk
        });
        if (epoch !== requestEpoch) {
          return { text: "", e2ee: true, locked: false, undecryptable: true };
        }
        if (!pinnedRecord?.publicKeyJwk && expectedPeerPublicJwk && peerIdForAuth > 0) {
          try {
            await idbSet(E2EE_PINS_STORE, pinStoreKey, {
              publicKeyJwk: canonicalPublicJwk(expectedPeerPublicJwk),
              pinnedAt: Date.now()
            });
          } catch {}
          if (epoch !== requestEpoch) {
            return { text: "", e2ee: true, locked: false, undecryptable: true };
          }
        }
        decryptedCache.set(msg.id, res);
        if (!res.pinLocked) {
          return { text: res.text, e2ee: !res.pinOnly, locked: false };
        }
        // Always stay locked until the user explicitly enters the 4-digit PIN (never auto-reveal).
        return { text: "", e2ee: !res.pinOnly, pinOnly: Boolean(res.pinOnly), locked: true, pinData: res };
      } catch {
        return { text: t("Encrypted message (could not decrypt with this device key)."), e2ee: true, locked: false, undecryptable: true };
      }
    }

    async function renderThread(options = {}) {
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const myId = Number(me?.id) || 0;
      const isAdmin = isCurrentUserAdmin();
      const nowMs = Date.now();
      threadMessages = threadMessages.filter((msg) => !isMessageExpired(msg, nowMs));

      if (!selectedPeer) {
        latestResolvedById = new Map();
        peerAvatarEl.hidden = true;
        peerNameEl.textContent = t("Select a conversation");
        peerIdEl.textContent = "";
        peerIdEl.hidden = true;
        threadRefreshBtn.disabled = true;
        updateComposerEnabled();
        updateE2eeHeader();
        const emptyText = isAdmin
          ? t("Choose a conversation or enter a user ID or username to start messaging.")
          : t("Choose a conversation or type a username to start messaging.");
        messagesEl.innerHTML = `<p class="chat-empty">${escapeHtml(emptyText)}</p>`;
        return;
      }

      peerAvatarEl.hidden = false;
      peerAvatarEl.textContent = avatarInitial(selectedPeer.username);
      peerAvatarEl.dataset.tone = String(avatarToneIndex(selectedPeer.id));
      peerNameEl.textContent = `@${selectedPeer.username || "user"}`;
      peerIdEl.hidden = !isAdmin;
      peerIdEl.textContent = isAdmin ? `#${selectedPeer.id}` : "";
      threadRefreshBtn.disabled = false;
      updateComposerEnabled();
      updateE2eeHeader();

      if (!threadMessages.length) {
        latestResolvedById = new Map();
        messagesEl.innerHTML = `<p class="chat-empty">${escapeHtml(t("No messages in this conversation yet."))}</p>`;
        return;
      }

      const wasNearBottom = options.forceScroll === true
        || (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight) < 80;

      const renderToken = ++threadRenderToken;
      const epoch = requestEpoch;
      const renderPeerId = Number(selectedPeer.id);
      const messagesSnapshot = threadMessages.slice();
      const resolved = await Promise.all(messagesSnapshot.map((msg) => resolveMessageView(msg)));
      if (renderToken !== threadRenderToken || epoch !== requestEpoch || Number(selectedPeer?.id) !== renderPeerId) {
        return;
      }
      const resolvedById = new Map();
      messagesSnapshot.forEach((msg, idx) => {
        resolvedById.set(Number(msg.id), resolved[idx]);
      });
      latestResolvedById = resolvedById;

      let lastDayKey = "";
      messagesEl.innerHTML = messagesSnapshot.map((msg, idx) => {
        const dayKey = formatDayKey(msg.createdAt);
        const daySeparator = (dayKey && dayKey !== lastDayKey)
          ? `<div class="chat-day-sep"><span>${escapeHtml(formatDayLabel(msg.createdAt, t))}</span></div>`
          : "";
        if (dayKey) lastDayKey = dayKey;
        const view = resolved[idx] || { text: "", e2ee: false, locked: false };
        const isMine = Number(msg.senderId) === myId;
        const isLatest = idx === messagesSnapshot.length - 1;
        const retentionParts = formatRetentionSummary(msg, nowMs, t);
        const receipt = isMine ? (msg.readAt ? "✓✓" : "✓") : "";
        const receiptTitle = isMine ? (msg.readAt ? t("Read") : t("Sent")) : "";
        const att = msg.attachment && typeof msg.attachment === "object" ? msg.attachment : null;
        let attHtml = "";
        if (att && !view.locked) {
          if (att.kind === "public") {
            const refLabel = `${att.slug || ""}${att.revision ? `@${att.revision}` : ""}`;
            attHtml = `
              <div class="chat-attachment-card" data-att-kind="public">
                <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Public Library"))}</span><span class="chat-att-link-tag">${escapeHtml(t("Symbolic link"))}</span></div>
                <div class="chat-att-title">${escapeHtml(att.title || att.slug || "")}</div>
                <div class="chat-att-sub">${escapeHtml(refLabel)}</div>
                <button type="button" class="tool-btn" data-action="open-public" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Open Public Project"))}</button>
              </div>
            `;
          } else if (att.kind === "example") {
            attHtml = `
              <div class="chat-attachment-card" data-att-kind="example">
                <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Built-in Example"))}</span><span class="chat-att-link-tag">${escapeHtml(t("Symbolic link"))}</span></div>
                <div class="chat-att-title">${escapeHtml(att.title || att.exampleId || "")}</div>
                <div class="chat-att-sub">${escapeHtml(att.exampleId || "")}</div>
                <button type="button" class="tool-btn" data-action="open-example" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Open Example"))}</button>
              </div>
            `;
          } else if (att.kind === "private") {
            attHtml = `
              <div class="chat-attachment-card" data-att-kind="private">
                <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Private Project Copy"))}</span></div>
                <div class="chat-att-title">${escapeHtml(att.name || t("Private project"))}</div>
                <div class="chat-att-sub">${escapeHtml(`${t("{count} file(s)", { count: Number(att.fileCount) || 0 })} · ${formatBytesCompact(att.sizeBytes)}`)}</div>
                <button type="button" class="tool-btn primary" data-action="import-private" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Import to My Projects"))}</button>
              </div>
            `;
          }
        }
        const bodyHtml = view.locked
          ? `<div class="chat-pin-locked-box">
               <span class="chat-pin-locked-label">${ICONS.lock} ${escapeHtml(t("PIN-protected message"))}</span>
               <button type="button" class="tool-btn primary" data-action="unlock-pin" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Unlock with PIN"))}</button>
             </div>`
          : (view.text ? `<div class="chat-msg-body${view.undecryptable ? " chat-msg-muted" : ""}">${escapeHtml(view.text)}</div>` : "");
        const lockMarker = (view.e2ee || view.wasPinLocked)
          ? `<span class="chat-msg-sec" title="${escapeHtml(view.wasPinLocked ? t("E2EE + PIN protected") : t("End-to-end encrypted"))}">${view.wasPinLocked ? `🔓 ${view.remainingSec}s` : "🔒"}</span>`
          : "";
        const relockBtn = view.wasPinLocked
          ? `<button type="button" class="chat-msg-action" data-action="relock-msg" data-msg-id="${escapeHtml(msg.id)}" title="${escapeHtml(t("Lock"))}" aria-label="${escapeHtml(t("Lock"))}">🔒</button>`
          : "";
        const copyBtn = (!view.locked && !view.undecryptable && view.text)
          ? `<button type="button" class="chat-msg-action" data-action="copy-msg" data-msg-id="${escapeHtml(msg.id)}" title="${escapeHtml(t("Copy"))}" aria-label="${escapeHtml(t("Copy"))}">${ICONS.copy}</button>`
          : "";
        return `${daySeparator}
          <article class="chat-msg ${isMine ? "chat-msg-sent" : "chat-msg-received"}${isLatest ? " chat-msg-latest" : ""}" data-msg-id="${escapeHtml(msg.id)}">
            ${bodyHtml}
            ${attHtml}
            <footer class="chat-msg-footer">
              <span class="chat-msg-retention">${retentionParts.map((part) => escapeHtml(part)).join(" · ")}</span>
              <span class="chat-msg-meta-right">
                ${lockMarker}
                <span class="chat-msg-time">${escapeHtml(formatMessageTimestamp(msg.createdAt))}</span>
                ${receipt ? `<span class="chat-msg-receipt" title="${escapeHtml(receiptTitle)}">${escapeHtml(receipt)}</span>` : ""}
                ${relockBtn}
                ${copyBtn}
                <button type="button" class="chat-msg-delete" data-action="delete-msg" data-msg-id="${escapeHtml(msg.id)}" title="${escapeHtml(t("Delete message"))}" aria-label="${escapeHtml(t("Delete message"))}">×</button>
              </span>
            </footer>
          </article>
        `;
      }).join("");

      messagesEl.querySelectorAll("[data-action]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const msgId = Number(btn.dataset.msgId);
          const msg = threadMessages.find((item) => Number(item.id) === msgId);
          if (!msg) return;
          const action = btn.dataset.action;
          if (action === "open-public" && msg.attachment) {
            void openPublicProject(msg.attachment.slug, msg.attachment.revision ?? null);
          } else if (action === "open-example" && msg.attachment) {
            void openExample(msg.attachment.exampleId);
          } else if (action === "import-private") {
            void handleImportPrivateAttachment(msg);
          } else if (action === "delete-msg") {
            void handleDeleteMessage(msg);
          } else if (action === "unlock-pin") {
            void handleUnlockMessagePin(msg);
          } else if (action === "relock-msg") {
            relockMessage(msg.id, true);
          } else if (action === "copy-msg") {
            const view = latestResolvedById.get(Number(msg.id));
            if (view?.text) {
              navigator.clipboard?.writeText(view.text).then(() => {
                setStatus(t("Copied."));
                announceActionStatus?.(t("Copied."));
              }).catch(() => {});
            }
          }
        });
      });

      if (wasNearBottom) {
        const latest = messagesEl.querySelector(".chat-msg-latest");
        if (latest && typeof latest.scrollIntoView === "function") {
          try {
            latest.scrollIntoView({ behavior: "instant", block: "end" });
          } catch {
            messagesEl.scrollTop = messagesEl.scrollHeight;
          }
        } else {
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
      }
    }

    async function handleUnlockMessagePin(msg) {
      const epoch = requestEpoch;
      const msgId = msg.id;
      const pinData = decryptedCache.get(msgId);
      if (!pinData?.pinLocked) return;
      const result = await runDialogForm({
        title: t("Unlock with PIN"),
        message: t("Enter the 4-digit PIN used to protect this message."),
        confirmLabel: t("Unlock"),
        cancelLabel: t("Cancel"),
        width: "380px",
        sections: [{
          fields: [{
            name: "pin",
            label: t("4-digit PIN"),
            type: "pin",
            inputMode: "numeric",
            maxLength: 4,
            pattern: "\\d{4}",
            autocomplete: "off",
            value: ""
          }]
        }]
      }, { windowIdPrefix: "window-chat-pin-unlock" });
      if (!result?.ok || epoch !== requestEpoch) return;
      const pin = String(result.value?.pin || "").trim();
      if (!isValidPin(pin)) {
        setStatus(t("PIN must be exactly 4 digits."), "error");
        return;
      }
      try {
        const plain = await unlockPinPayload({ ...pinData, pin });
        if (epoch !== requestEpoch || !decryptedCache.has(msgId)) return;
        revealPinMessageTemporarily(msgId, plain);
        setStatus("");
        await renderThread();
      } catch {
        if (epoch !== requestEpoch) return;
        setStatus(t("Incorrect PIN."), "error");
      }
    }

    async function handleManageContactPin() {
      if (!selectedPeer) return;
      const epoch = requestEpoch;
      const peerId = selectedPeer.id;
      const peerName = selectedPeer.username;
      const currentPin = await getContactPin(peerId);
      if (epoch !== requestEpoch) return;
      const result = await runDialogForm({
        title: t("Contact PIN"),
        message: t("Set a local 4-digit PIN for PIN-protected messages with @{name}. Changing the PIN only affects new messages.", { name: peerName }),
        confirmLabel: t("Save"),
        cancelLabel: t("Cancel"),
        width: "430px",
        sections: [{
          fields: [{
            name: "pin",
            label: t("4-digit PIN (leave blank to clear)"),
            type: "pin",
            reveal: true,
            inputMode: "numeric",
            maxLength: 4,
            pattern: "\\d{4}",
            autocomplete: "off",
            value: currentPin
          }]
        }]
      }, { windowIdPrefix: "window-chat-pin-config" });
      if (!result?.ok || epoch !== requestEpoch) return;
      const nextPin = String(result.value?.pin || "").trim();
      if (nextPin && !isValidPin(nextPin)) {
        setStatus(t("PIN must be exactly 4 digits."), "error");
        return;
      }
      try {
        await setContactPin(peerId, nextPin);
        if (epoch !== requestEpoch) return;
        setStatus(nextPin ? t("PIN saved locally for this contact.") : t("PIN cleared for this contact."));
      } catch {
        if (epoch !== requestEpoch) return;
        setStatus(t("Could not save the encryption key locally. Messages were not enabled for this browser."), "error");
      }
    }

    async function handleShowSafetyNumber() {
      if (!selectedPeer) return;
      const epoch = requestEpoch;
      const peerId = Number(selectedPeer.id);
      const peerName = selectedPeer.username;
      if (!myKeyPair || !peerPublicKey?.publicKeyJwk || peerPublicKeyOwnerId !== peerId) {
        setStatus(t("Recipient has not opened Messages yet to publish an E2EE key."), "error");
        return;
      }
      const safety = await computeSafetyNumber(myKeyPair.publicJwk, peerPublicKey.publicKeyJwk);
      if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
      await runDialogForm({
        title: t("End-to-end encryption"),
        message: t("ECDH P-256 · HKDF-SHA-256 · AES-256-GCM. Compare this safety number with @{name} to verify your keys:\n{number}", {
          name: peerName,
          number: safety
        }),
        hideConfirm: true,
        cancelLabel: t("Close"),
        width: "440px",
        sections: []
      }, { windowIdPrefix: "window-chat-safety" });
    }

    async function handleImportPrivateAttachment(msg) {
      const epoch = requestEpoch;
      setStatus(t("Downloading project attachment..."));
      try {
        const payload = await cloudRequestJson(`/messages/${encodeURIComponent(String(msg.id))}/attachment`);
        if (epoch !== requestEpoch) return;
        const attachment = payload?.attachment;
        if (!attachment || attachment.kind !== "private" || !attachment.project) {
          setStatus(t("Could not load the private project attachment."), "error");
          return;
        }
        await importPrivateProject(attachment, msg);
        setStatus(t("Project imported to your private library."));
        announceActionStatus?.(t("Project imported to your private library."));
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("Could not load the private project attachment.")), "error");
      }
    }

    async function handleDeleteMessage(msg) {
      const epoch = requestEpoch;
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const isMine = Number(msg.senderId) === Number(me?.id);
      let forEveryone = false;
      if (isMine && typeof runDialogForm === "function") {
        const result = await runDialogForm({
          title: t("Delete message"),
          confirmLabel: t("Delete"),
          cancelLabel: t("Cancel"),
          width: "400px",
          sections: [{
            fields: [{
              name: "scope",
              label: t("Delete option"),
              type: "select",
              value: "me",
              options: [
                { value: "me", label: t("Delete for me") },
                { value: "everyone", label: t("Delete for everyone") }
              ]
            }]
          }]
        }, { windowIdPrefix: "window-chat-delete" });
        if (!result?.ok || epoch !== requestEpoch) return;
        forEveryone = result.value?.scope === "everyone";
      } else if (typeof runDialogConfirm === "function") {
        const confirmed = await runDialogConfirm({
          title: t("Delete message"),
          message: t("Delete this message from your view?"),
          confirmLabel: t("Delete"),
          cancelLabel: t("Cancel")
        }, { windowIdPrefix: "window-chat-delete" });
        if (!confirmed || epoch !== requestEpoch) return;
      }
      try {
        await cloudRequestJson(`/messages/${encodeURIComponent(String(msg.id))}${forEveryone ? "?forEveryone=1" : ""}`, {
          method: "DELETE"
        });
        if (epoch !== requestEpoch) return;
        threadMessages = threadMessages.filter((item) => Number(item.id) !== Number(msg.id));
        relockMessage(msg.id, false);
        decryptedCache.delete(msg.id);
        latestResolvedById.delete(Number(msg.id));
        await renderThread();
        announceActionStatus?.(t("Message deleted."));
        void loadConversations({ silent: true });
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("Could not delete the message.")), "error");
      }
    }

    async function loadConversations(options = {}) {
      const epoch = requestEpoch;
      try {
        const payload = await cloudRequestJson("/messages/conversations");
        if (epoch !== requestEpoch) return;
        conversations = Array.isArray(payload?.conversations) ? payload.conversations : [];
        renderConversations();
        if (!options.silent) setStatus("");
      } catch (error) {
        if (epoch !== requestEpoch) return;
        if (!options.silent) setStatus(String(error?.message || t("Could not load conversations.")), "error");
      }
    }

    async function loadThread(peerId, options = {}) {
      if (!peerId) return;
      const epoch = requestEpoch;
      const reqId = ++threadRequestId;
      try {
        const payload = await cloudRequestJson(`/messages/conversations/${encodeURIComponent(String(peerId))}`);
        if (epoch !== requestEpoch || reqId !== threadRequestId || Number(selectedPeer?.id) !== Number(peerId)) return;
        if (payload?.peer) selectedPeer = { id: Number(payload.peer.id), username: String(payload.peer.username || "") };
        threadMessages = Array.isArray(payload?.messages) ? payload.messages : [];
        await renderThread({ forceScroll: options.forceScroll === true });
        if (payload?.markedReadCount > 0) {
          void loadConversations({ silent: true });
        }
      } catch (error) {
        if (epoch !== requestEpoch || reqId !== threadRequestId) return;
        if (!options.silent) setStatus(String(error?.message || t("Could not load messages.")), "error");
      }
    }

    async function selectPeer(peer) {
      if (!peer || !Number(peer.id)) return;
      const epoch = requestEpoch;
      const peerId = Number(peer.id);
      relockAllMessages(false);
      selectedPeer = { id: peerId, username: String(peer.username || "") };
      peerPublicKey = null;
      peerPublicKeyOwnerId = 0;
      peerKeyLoading = true;
      peerKeyError = false;
      peerKeyMismatch = false;
      confirmedNoPeerKeyForPeerId = 0;
      sendBtn.disabled = true;
      content.setAttribute("data-chat-pane", "thread");
      closePopovers();
      renderConversations();
      threadMessages = [];
      await fetchPeerKey(peerId, peer.username);
      if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
      updateComposerEnabled();
      await renderThread({ forceScroll: true });
      if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
      await loadThread(peerId, { forceScroll: true });
      if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
      composeInput.focus({ preventScroll: true });
    }

    async function handleLookupSubmit(event) {
      event.preventDefault();
      const raw = String(recipientInput.value || "").trim();
      const isAdmin = isCurrentUserAdmin();
      if (!isAdmin && /^#?\d+$/.test(raw)) {
        closeSuggestions();
        setStatus(t("Only administrators can look up users by ID."), "error");
        return;
      }
      const parsed = parseRecipientInput(raw, { allowId: isAdmin });
      if (!parsed) {
        setStatus(isAdmin ? t("Enter a valid user ID or unique username.") : t("Enter a valid unique username."), "error");
        return;
      }
      closeSuggestions();
      const epoch = requestEpoch;
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      setStatus(t("Looking up user..."));
      try {
        const payload = await cloudRequestJson(`/messages/users/lookup?q=${encodeURIComponent(parsed.query)}`);
        if (epoch !== requestEpoch) return;
        const found = payload?.user;
        if (!found || !Number(found.id)) {
          setStatus(t("User not found."), "error");
          return;
        }
        if (Number(found.id) === Number(me?.id)) {
          setStatus(t("You cannot send a message to yourself."), "error");
          return;
        }
        recipientInput.value = "";
        clearSearchBtn.hidden = true;
        setStatus("");
        await selectPeer(found);
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("User not found.")), "error");
      }
    }

    async function handleSendMessage(event) {
      event.preventDefault();
      if (isSending) return;
      closePopovers();
      const isAdmin = isCurrentUserAdmin();
      const draftCheck = validateMessageDraft({
        peerId: selectedPeer?.id,
        recipient: recipientInput.value,
        allowId: isAdmin,
        body: composeInput.value,
        attachment: pendingAttachment,
        expireEnabled: expireEnabledEl.checked,
        expireAfterDays: expireDaysEl.value,
        deleteAfterReadEnabled: readDeleteEnabledEl.checked,
        deleteAfterReadMinutes: readDeleteMinutesEl.value
      });
      if (!draftCheck.ok) {
        setStatus(t(draftCheck.error), "error");
        return;
      }
      const draft = draftCheck.value;
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const initialEpoch = requestEpoch;
      isSending = true;
      sendBtn.disabled = true;
      try {
        let targetPeerId = draft.peerId ? Number(draft.peerId) : 0;
        if (targetPeerId > 0 && peerKeyLoading) {
          setStatus(t("Could not send the message."), "error");
          return;
        }
        let targetPeerKey = (targetPeerId && peerPublicKeyOwnerId === targetPeerId && peerPublicKey?.publicKeyJwk && !peerKeyMismatch)
          ? canonicalPublicJwk(peerPublicKey.publicKeyJwk)
          : null;
        let keyLookupFailed = targetPeerId > 0 && peerKeyError;
        let keyMismatchDetected = targetPeerId > 0 && peerKeyMismatch;

        // Resolve recipient before encrypting/PIN-locking so E2EE and PIN protection
        // can never be silently bypassed when typing a recipient directly.
        let resolvedPeer = null;
        let resolvedPeerKeyPayload = null;
        if (!targetPeerId && draft.recipient?.query) {
          try {
            const lookup = await cloudRequestJson(`/messages/users/lookup?q=${encodeURIComponent(draft.recipient.query)}`);
            if (initialEpoch !== requestEpoch) return;
            const found = lookup?.user;
            if (!found || !Number(found.id)) {
              setStatus(t("User not found."), "error");
              return;
            }
            if (Number(found.id) === Number(me?.id)) {
              setStatus(t("You cannot send a message to yourself."), "error");
              return;
            }
            targetPeerId = Number(found.id);
            resolvedPeer = { id: targetPeerId, username: String(found.username || "") };
            try {
              const keyPayload = await cloudRequestJson(
                `/messages/keys/${encodeURIComponent(String(targetPeerId))}?username=${encodeURIComponent(resolvedPeer.username)}`
              );
              if (initialEpoch !== requestEpoch) return;
              resolvedPeerKeyPayload = keyPayload?.key?.publicKeyJwk ? keyPayload.key : null;
              targetPeerKey = resolvedPeerKeyPayload?.publicKeyJwk ? canonicalPublicJwk(resolvedPeerKeyPayload.publicKeyJwk) : null;
            } catch {
              if (initialEpoch !== requestEpoch) return;
              resolvedPeerKeyPayload = null;
              targetPeerKey = null;
              keyLookupFailed = true;
            }
          } catch (error) {
            if (initialEpoch !== requestEpoch) return;
            setStatus(String(error?.message || t("User not found.")), "error");
            return;
          }
        }

        // Enforce TOFU pin on outgoing sends and refuse plaintext downgrade when
        // key fetch failed or a pinned key exists for this contact.
        if (me?.id && targetPeerId && draft.body) {
          const pinStoreKey = `peer-key-${me.id}-${targetPeerId}`;
          let existingPin = null;
          try {
            existingPin = await idbGet(E2EE_PINS_STORE, pinStoreKey, { strict: true });
          } catch {
            if (initialEpoch !== requestEpoch) return;
            setStatus(t("Could not send the message."), "error");
            return;
          }
          if (initialEpoch !== requestEpoch) return;
          if (existingPin?.publicKeyJwk) {
            if (!targetPeerKey || JSON.stringify(canonicalPublicJwk(existingPin.publicKeyJwk)) !== JSON.stringify(canonicalPublicJwk(targetPeerKey))) {
              keyMismatchDetected = true;
            }
          }
          if (keyMismatchDetected || keyLookupFailed) {
            setStatus(t("Could not send the message."), "error");
            return;
          }
        }

        if (pinLockOutgoing && draft.attachment?.kind === "private") {
          setStatus(t("PIN protection cannot encrypt private project attachments yet. Remove the attachment or disable PIN lock."), "error");
          return;
        }

        let pinToUse = null;
        let shouldPersistPin = false;
        if (pinLockOutgoing) {
          pinToUse = await getContactPin(targetPeerId);
          if (initialEpoch !== requestEpoch) return;
          if (!isValidPin(pinToUse)) {
            const pinRes = await runDialogForm({
              title: t("Protect with 4-digit PIN"),
              message: t("Choose a 4-digit PIN for this message (it will be saved locally for this contact)."),
              confirmLabel: t("Send"),
              cancelLabel: t("Cancel"),
              width: "400px",
              sections: [{
                fields: [{
                  name: "pin",
                  label: t("4-digit PIN"),
                  type: "pin",
                  reveal: true,
                  inputMode: "numeric",
                  maxLength: 4,
                  pattern: "\\d{4}",
                  autocomplete: "off",
                  value: ""
                }]
              }]
            }, { windowIdPrefix: "window-chat-pin-send" });
            if (!pinRes?.ok || initialEpoch !== requestEpoch) return;
            if (targetPeerId && selectedPeer && Number(selectedPeer.id) !== targetPeerId) {
              setStatus(t("Conversation changed before sending. Please send again."), "error");
              return;
            }
            pinToUse = String(pinRes.value?.pin || "").trim();
            if (!isValidPin(pinToUse)) {
              setStatus(t("PIN must be exactly 4 digits."), "error");
              return;
            }
            shouldPersistPin = true;
          }
        }

        if (initialEpoch !== requestEpoch) return;
        if (targetPeerId && selectedPeer && Number(selectedPeer.id) !== targetPeerId) {
          setStatus(t("Conversation changed before sending. Please send again."), "error");
          return;
        }

        setStatus(t("Sending message..."));
        const bodyPayload = {
          body: draft.body,
          attachment: draft.attachment,
          expireAfterDays: draft.expireAfterDays,
          deleteAfterReadMinutes: draft.deleteAfterReadMinutes,
          pinLocked: Boolean(pinToUse)
        };
        const targetPeerUsername = String(resolvedPeer?.username || selectedPeer?.username || draft.recipient?.username || "").trim();
        if (!isAdmin && targetPeerUsername && !hasConversationWith(targetPeerId)) {
          bodyPayload.recipientUsername = targetPeerUsername;
        } else if (targetPeerId) {
          bodyPayload.recipientId = targetPeerId;
        } else if (draft.recipient?.kind === "id" && isAdmin) {
          bodyPayload.recipientId = draft.recipient.id;
        } else if (draft.recipient?.kind === "username") {
          bodyPayload.recipientUsername = draft.recipient.username;
        }

        if (!myKeyPair && targetPeerKey && me?.id && targetPeerId && draft.body) {
          await ensureMyE2eeKey();
          if (initialEpoch !== requestEpoch) return;
        }
        if (targetPeerKey && draft.body && (!myKeyPair || !me?.id || !targetPeerId)) {
          setStatus(t("Could not save the encryption key locally. Messages were not enabled for this browser."), "error");
          return;
        }
        // Encrypt client-side:
        // - Full E2EE (ECDH P-256 + HKDF-SHA-256 + AES-256-GCM) when recipient key exists (+ optional PIN layer).
        // - Standalone PIN encryption (PBKDF2-HMAC-SHA-256 + AES-256-GCM) when PIN is enabled before recipient opens Messages.
        if (myKeyPair && targetPeerKey && me?.id && targetPeerId && draft.body) {
          const envelope = await encryptMessageEnvelope({
            senderId: me.id,
            recipientId: targetPeerId,
            senderKeyPair: myKeyPair,
            recipientPublicJwk: targetPeerKey,
            plaintext: draft.body,
            pin: pinToUse
          });
          bodyPayload.encryptedBody = envelope;
          bodyPayload.body = "";
        } else if (pinToUse && me?.id && targetPeerId && draft.body) {
          const envelope = await encryptPinOnlyEnvelope({
            senderId: me.id,
            recipientId: targetPeerId,
            plaintext: draft.body,
            pin: pinToUse
          });
          bodyPayload.encryptedBody = envelope;
          bodyPayload.body = "";
        } else if (pinLockOutgoing && draft.body) {
          // Never send a PIN-protected message body in plaintext.
          setStatus(t("PIN protection requires a valid recipient and Web Crypto support."), "error");
          return;
        }

        const targetPeerWasSelected = Boolean(selectedPeer);
        const sendingPeerId = Number(targetPeerId) || 0;
        const response = await cloudRequestJson("/messages", {
          method: "POST",
          body: bodyPayload
        });
        if (initialEpoch !== requestEpoch) return;
        if (shouldPersistPin && targetPeerId && isValidPin(pinToUse)) {
          try {
            await setContactPin(targetPeerId, pinToUse);
          } catch {
            // Do not fail a sent message if local PIN caching fails.
          }
          if (initialEpoch !== requestEpoch) return;
        }
        const stillSameThread = selectedPeer
          ? Number(selectedPeer.id) === sendingPeerId
          : !targetPeerWasSelected;
        if (stillSameThread) {
          composeInput.value = "";
          pendingAttachment = null;
          renderAttachmentChip();
          updateCharCounter();
        }
        setStatus(t("Message sent."));
        announceActionStatus?.(t("Message sent."));
        const sent = response?.message;
        if (sent && stillSameThread) {
          // PIN-protected messages always remain locked for both sender and recipient until unlocked with the PIN.
          if (!selectedPeer && (resolvedPeer || response?.recipient)) {
            selectedPeer = resolvedPeer || { id: Number(response.recipient.id), username: String(response.recipient.username || "") };
            if (resolvedPeer && resolvedPeerKeyPayload) {
              peerPublicKey = resolvedPeerKeyPayload;
              peerPublicKeyOwnerId = Number(selectedPeer.id);
              confirmedNoPeerKeyForPeerId = 0;
              peerKeyError = false;
              peerKeyMismatch = false;
              updateE2eeHeader();
            } else if (resolvedPeer && !keyLookupFailed) {
              peerPublicKey = null;
              peerPublicKeyOwnerId = 0;
              peerKeyError = false;
              peerKeyMismatch = false;
              confirmedNoPeerKeyForPeerId = Number(selectedPeer.id);
              updateE2eeHeader();
            }
            content.setAttribute("data-chat-pane", "thread");
          }
          threadMessages.push(sent);
          await renderThread({ forceScroll: true });
        }
        void loadConversations({ silent: true });
      } catch (error) {
        if (initialEpoch !== requestEpoch) return;
        setStatus(String(error?.message || t("Could not send the message.")), "error");
      } finally {
        isSending = false;
        if (initialEpoch === requestEpoch) {
          sendBtn.disabled = !selectedPeer && !recipientInput.value.trim();
        }
      }
    }

    async function handleAttachPublic() {
      const epoch = requestEpoch;
      closePopovers();
      let publications = [];
      try {
        const payload = await publicLibrary.requestJson("/publications?limit=40", { authenticated: false });
        if (epoch !== requestEpoch) return;
        publications = Array.isArray(payload?.publications) ? payload.publications : [];
      } catch {
        if (epoch !== requestEpoch) return;
        // Users can still enter a publication slug or link manually.
      }
      const options = [
        { value: "", label: t("— Enter slug or link below —") },
        ...publications.map((pub) => ({
          value: `${pub.slug}@${pub.latestRevision || pub.revision || 1}`,
          label: `${pub.title || pub.slug} (${pub.slug})`
        }))
      ];
      const result = await runDialogForm({
        title: t("Attach Public Project"),
        confirmLabel: t("Attach"),
        cancelLabel: t("Cancel"),
        width: "520px",
        sections: [{
          fields: [
            { name: "pick", label: t("Public Library"), type: "select", value: "", options },
            { name: "slug", label: t("Or paste slug / link"), type: "text", value: "", placeholder: "example-slug or /p/example-slug@1" }
          ]
        }]
      }, { windowIdPrefix: "window-chat-attach-public" });
      if (!result?.ok || epoch !== requestEpoch) return;
      const chosen = String(result.value?.slug || "").trim() || String(result.value?.pick || "").trim();
      if (!chosen) return;
      const parsedToken = chosen.replace(/^https?:\/\/[^/]+/i, "").replace(/^#?\/?p\//i, "").trim();
      const match = /^([a-z0-9]+(?:-[a-z0-9]+)*)(?:@(\d+))?$/i.exec(parsedToken);
      if (!match) {
        setStatus(t("Invalid public project link."), "error");
        return;
      }
      const slug = match[1].toLowerCase();
      const revision = match[2] ? Number.parseInt(match[2], 10) : null;
      const matchedPub = publications.find((p) => String(p.slug || "").toLowerCase() === slug);
      const checked = validateAttachment({
        kind: "public",
        slug,
        revision,
        title: matchedPub?.title || slug
      });
      if (!checked.ok) {
        setStatus(t(checked.error), "error");
        return;
      }
      pendingAttachment = checked.value;
      renderAttachmentChip();
      setStatus("");
    }

    async function handleAttachExample() {
      const epoch = requestEpoch;
      closePopovers();
      const entries = (typeof getExamples === "function" ? getExamples() : []) || [];
      if (!entries.length) {
        setStatus(t("No built-in examples available."), "error");
        return;
      }
      const options = entries.map((entry) => ({
        value: String(entry.id || ""),
        label: `${entry.label || entry.id} (${entry.category || "Learn"})`
      }));
      const result = await runDialogForm({
        title: t("Attach Example"),
        confirmLabel: t("Attach"),
        cancelLabel: t("Cancel"),
        width: "500px",
        sections: [{
          fields: [{
            name: "exampleId",
            label: t("Built-in Example"),
            type: "select",
            value: options[0]?.value || "",
            options
          }]
        }]
      }, { windowIdPrefix: "window-chat-attach-example" });
      if (!result?.ok || epoch !== requestEpoch) return;
      const exampleId = String(result.value?.exampleId || "").trim().toLowerCase();
      const entry = entries.find((item) => String(item.id || "").toLowerCase() === exampleId);
      const checked = validateAttachment({
        kind: "example",
        exampleId,
        title: entry?.label || exampleId
      });
      if (!checked.ok) {
        setStatus(t(checked.error), "error");
        return;
      }
      pendingAttachment = checked.value;
      renderAttachmentChip();
      setStatus("");
    }

    async function handleAttachPrivate() {
      const epoch = requestEpoch;
      closePopovers();
      setStatus(t("Loading private projects..."));
      let items = [];
      try {
        items = (await listPrivateProjects()) || [];
        if (epoch !== requestEpoch) return;
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("Could not load private projects.")), "error");
        return;
      }
      setStatus("");
      if (!items.length) {
        setStatus(t("No private projects found to attach."), "error");
        return;
      }
      const options = items.map((item, idx) => ({
        value: String(idx),
        label: `${item.label || item.name} (${item.sourceLabel})`
      }));
      const result = await runDialogForm({
        title: t("Attach Private Project"),
        confirmLabel: t("Attach"),
        cancelLabel: t("Cancel"),
        width: "520px",
        sections: [{
          fields: [{
            name: "projectIndex",
            label: t("Private project"),
            type: "select",
            value: "0",
            options
          }]
        }]
      }, { windowIdPrefix: "window-chat-attach-private" });
      if (!result?.ok || epoch !== requestEpoch) return;
      const picked = items[Number(result.value?.projectIndex)];
      if (!picked) return;
      try {
        const rawProject = await loadPrivateProject(picked);
        if (epoch !== requestEpoch) return;
        const serialized = serializePrivateProject(rawProject);
        const files = Array.isArray(serialized?.files) ? serialized.files : [];
        const checked = validateAttachment({
          kind: "private",
          name: serialized?.name || picked.name,
          description: serialized?.description || "",
          fileCount: files.length,
          sizeBytes: encoder ? encoder.encode(JSON.stringify(serialized)).byteLength : JSON.stringify(serialized).length,
          project: serialized
        });
        if (!checked.ok) {
          setStatus(t(checked.error), "error");
          return;
        }
        pendingAttachment = checked.value;
        renderAttachmentChip();
        setStatus("");
      } catch (error) {
        if (epoch !== requestEpoch) return;
        setStatus(String(error?.message || t("Could not attach the selected project.")), "error");
      }
    }

    function applyTranslations() {
      win.querySelectorAll("[data-chat-i18n]").forEach((el) => {
        el.textContent = t(el.dataset.chatI18n);
      });
      win.querySelectorAll("[data-chat-aria]").forEach((el) => {
        el.setAttribute("aria-label", t(el.dataset.chatAria));
      });
      win.querySelectorAll("[data-chat-title]").forEach((el) => {
        const label = t(el.dataset.chatTitle);
        el.title = label;
        el.setAttribute("aria-label", label);
      });
      recipientInput.placeholder = isCurrentUserAdmin() ? t("e.g. alice or #42") : t("e.g. alice");
      composeInput.placeholder = t("Write a message...");
      updateIdentity();
      updateE2eeHeader();
      updateComposerEnabled();
      renderAttachmentChip();
      renderConversations();
      void renderThread();
      updateCharCounter();
      updateRetentionInputs();
    }

    function startTimers() {
      stopTimers();
      pollTimer = scope.setInterval(() => {
        if (!isWindowVisible() || document.visibilityState !== "visible") return;
        void loadConversations({ silent: true });
        if (selectedPeer) void loadThread(selectedPeer.id, { silent: true });
      }, POLL_INTERVAL_MS);
      let lastExpiryCheckMs = Date.now();
      expiryTimer = scope.setInterval(() => {
        if (!isWindowVisible()) return;
        const now = Date.now();
        let needsFullRender = false;
        if (unlockedMessageTexts.size > 0) {
          for (const [msgId, info] of unlockedMessageTexts.entries()) {
            if (now >= info.hideAtMs) {
              relockMessage(msgId, false);
              needsFullRender = true;
            } else {
              const sec = Math.max(1, Math.ceil((info.hideAtMs - now) / 1000));
              const marker = messagesEl.querySelector(`[data-msg-id="${msgId}"] .chat-msg-sec`);
              if (marker) marker.textContent = `🔓 ${sec}s`;
            }
          }
        }
        if ((now - lastExpiryCheckMs) >= EXPIRY_TICK_MS) {
          lastExpiryCheckMs = now;
          if (selectedPeer && threadMessages.some((msg) => isMessageExpired(msg, now))) {
            needsFullRender = true;
          }
        }
        if (needsFullRender && selectedPeer) void renderThread();
      }, 1000);
    }

    function stopTimers() {
      if (pollTimer !== null) {
        scope.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (expiryTimer !== null) {
        scope.clearInterval(expiryTimer);
        expiryTimer = null;
      }
    }

    // Bind events
    copyIdBtn.addEventListener("click", async () => {
      const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      if (!user?.id) return;
      const text = `#${user.id}`;
      try {
        await navigator.clipboard.writeText(text);
        announceActionStatus?.(t("Copied."));
        setStatus(t("Copied."));
      } catch {
        postMarsMessage?.(t("Clipboard access was blocked."));
      }
    });
    refreshBtn.addEventListener("click", () => {
      void loadConversations();
      if (selectedPeer) {
        const epoch = requestEpoch;
        const peerId = Number(selectedPeer.id);
        void fetchPeerKey(peerId).then(() => {
          if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
          void loadThread(peerId);
        });
      }
    });
    threadRefreshBtn.addEventListener("click", () => {
      if (selectedPeer) {
        const epoch = requestEpoch;
        const peerId = Number(selectedPeer.id);
        void fetchPeerKey(peerId).then(() => {
          if (epoch !== requestEpoch || Number(selectedPeer?.id) !== peerId) return;
          void loadThread(peerId, { forceScroll: true });
        });
      }
    });
    backBtn.addEventListener("click", () => {
      content.setAttribute("data-chat-pane", "list");
    });
    e2eeBadgeBtn.addEventListener("click", () => { void handleShowSafetyNumber(); });
    pinSettingsBtn.addEventListener("click", () => { void handleManageContactPin(); });
    toggleAttachBtn.addEventListener("click", () => {
      const next = attachPopoverEl.hidden;
      closePopovers();
      attachPopoverEl.hidden = !next;
    });
    toggleTimerBtn.addEventListener("click", () => {
      const next = timerPopoverEl.hidden;
      closePopovers();
      timerPopoverEl.hidden = !next;
    });
    togglePinBtn.addEventListener("click", () => {
      pinLockOutgoing = !pinLockOutgoing;
      updatePinToggleUi();
    });
    lookupForm.addEventListener("submit", (event) => { void handleLookupSubmit(event); });
    clearSearchBtn.addEventListener("click", () => {
      recipientInput.value = "";
      clearSearchBtn.hidden = true;
      closeSuggestions();
      renderConversations();
      recipientInput.focus({ preventScroll: true });
    });
    recipientInput.addEventListener("input", () => {
      renderConversations();
      scheduleSuggestions();
    });
    recipientInput.addEventListener("blur", () => {
      scope.setTimeout(() => {
        if (document.activeElement !== recipientInput) closeSuggestions();
      }, 120);
    });
    recipientInput.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" && suggestions.length) {
        event.preventDefault();
        activeSuggestionIndex = (activeSuggestionIndex + 1) % suggestions.length;
        renderSuggestions();
        return;
      }
      if (event.key === "ArrowUp" && suggestions.length) {
        event.preventDefault();
        activeSuggestionIndex = activeSuggestionIndex <= 0 ? suggestions.length - 1 : activeSuggestionIndex - 1;
        renderSuggestions();
        return;
      }
      if (event.key === "Escape" && !suggestListboxEl.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closeSuggestions();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (event.isComposing || event.keyCode === 229) return;
        if (!suggestListboxEl.hidden && activeSuggestionIndex >= 0 && suggestions[activeSuggestionIndex]) {
          void chooseSuggestion(suggestions[activeSuggestionIndex]);
          return;
        }
        lookupForm.requestSubmit();
      }
    });
    messagesEl.addEventListener("scroll", () => {
      const dist = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight;
      scrollBottomBtn.hidden = dist < 120;
    });
    scrollBottomBtn.addEventListener("click", () => {
      messagesEl.scrollTop = messagesEl.scrollHeight;
      scrollBottomBtn.hidden = true;
    });
    win.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && (!attachPopoverEl.hidden || !timerPopoverEl.hidden)) {
        event.stopPropagation();
        closePopovers();
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") relockAllMessages(true);
    });
    composerForm.addEventListener("submit", (event) => { void handleSendMessage(event); });
    composeInput.addEventListener("input", updateCharCounter);
    composeInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        if (event.isComposing || event.keyCode === 229) return;
        composerForm.requestSubmit();
      }
    });
    expireEnabledEl.addEventListener("change", updateRetentionInputs);
    expireDaysEl.addEventListener("change", updateRetentionInputs);
    readDeleteEnabledEl.addEventListener("change", updateRetentionInputs);
    readDeleteMinutesEl.addEventListener("change", updateRetentionInputs);
    presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!readDeleteEnabledEl.checked) return;
        readDeleteMinutesEl.value = String(btn.dataset.chatPreset);
        updateRetentionInputs();
      });
    });
    attachPublicBtn.addEventListener("click", () => { void handleAttachPublic(); });
    attachExampleBtn.addEventListener("click", () => { void handleAttachExample(); });
    attachPrivateBtn.addEventListener("click", () => { void handleAttachPrivate(); });

    win.addEventListener("click", (event) => {
      const target = event.target;
      if (target instanceof Element && !target.closest(".chat-popover, [data-chat='toggle-attach'], [data-chat='toggle-timer']")) {
        closePopovers();
      }
      if (target instanceof Element && !target.closest(".chat-search-box")) {
        closeSuggestions();
      }
    });

    win.addEventListener("webmars:window-closed", () => {
      stopTimers();
      closePopovers();
      closeSuggestions();
      relockAllMessages(false);
    });
    updateRetentionInputs();
    updatePinToggleUi();
    applyTranslations();

    return {
      open() {
        updateIdentity();
        windowManager.show(win.id);
        startTimers();
        const openEpoch = requestEpoch;
        const keyReady = ensureMyE2eeKey();
        void loadConversations();
        if (selectedPeer) {
          const peerId = selectedPeer.id;
          void Promise.all([keyReady, fetchPeerKey(peerId)]).then(() => {
            if (openEpoch === requestEpoch && Number(selectedPeer?.id) === Number(peerId)) {
              return loadThread(peerId, { forceScroll: true });
            }
          });
        }
      },
      refreshTranslations: applyTranslations,
      revoke() {
        requestEpoch += 1;
        stopTimers();
        closePopovers();
        closeSuggestions();
        conversations = [];
        selectedPeer = null;
        threadMessages = [];
        pendingAttachment = null;
        myKeyPair = null;
        peerPublicKey = null;
        peerPublicKeyOwnerId = 0;
        peerKeyLoading = false;
        peerKeyError = false;
        peerKeyMismatch = false;
        confirmedNoPeerKeyForPeerId = 0;
        pinLockOutgoing = false;
        latestResolvedById = new Map();
        relockAllMessages(false);
        decryptedCache.clear();
        composeInput.value = "";
        recipientInput.value = "";
        clearSearchBtn.hidden = true;
        setStatus("");
        updatePinToggleUi();
        updateComposerEnabled();
        renderAttachmentChip();
        updateCharCounter();
        renderConversations();
        void renderThread();
        if (typeof windowManager !== "undefined" && typeof windowManager?.hide === "function") windowManager.hide(win.id);
        else win.classList.add("window-hidden");
      }
    };
  }

  registry.userMessaging = Object.freeze({
    MAX_MESSAGE_LENGTH,
    MIN_EXPIRE_DAYS,
    MAX_EXPIRE_DAYS,
    DEFAULT_EXPIRE_DAYS,
    MIN_READ_DELETE_MINUTES,
    MAX_READ_DELETE_MINUTES,
    DEFAULT_READ_DELETE_MINUTES,
    READ_DELETE_PRESETS,
    countMessageCharacters,
    meetsUsernameSuggestThreshold,
    parseRecipientInput,
    validateAttachment,
    validateMessageDraft,
    isMessageExpired,
    formatRetentionSummary,
    isValidPin,
    generateUserKeyPair,
    computeKeyFingerprint,
    computeSafetyNumber,
    encryptMessageEnvelope,
    encryptPinOnlyEnvelope,
    decryptMessageEnvelope,
    unlockPinPayload,
    createUserMessagingWindow
  });
})(typeof window !== "undefined" ? window : globalThis);

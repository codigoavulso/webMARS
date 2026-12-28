// Direct user-to-user messaging window with symbolic project links (public/example),
// full private project copy attachments, and configurable dual auto-expiration.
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

  const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  const EXAMPLE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;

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

  function countMessageCharacters(text) {
    const normalized = String(text ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    return Array.from(normalized).length;
  }

  function parseRecipientInput(raw) {
    const cleaned = String(raw ?? "").trim();
    if (!cleaned) return null;
    const idMatch = /^#?(\d+)$/.exec(cleaned);
    if (idMatch) {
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
      const sizeBytes = typeof TextEncoder === "function"
        ? new TextEncoder().encode(serialized).byteLength
        : serialized.length;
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
    if (!hasPeer) {
      recipient = parseRecipientInput(draft.recipient);
      if (!recipient) {
        return { ok: false, error: "Enter a valid user ID or unique username." };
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
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
    }
  }

  function formatPresetLabel(minutes) {
    return minutes === 1440 ? "24h" : (minutes === 60 ? "1h" : `${minutes}m`);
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
      left: "110px",
      top: "56px",
      width: "960px",
      height: "620px",
      minWidth: "300px",
      minHeight: "320px"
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
        <div class="chat-topbar">
          <div class="chat-identity">
            <span class="chat-identity-label" data-chat="identity"></span>
            <button class="tool-btn chat-copy-id-btn" type="button" data-chat="copy-id" data-chat-i18n="Copy ID"></button>
          </div>
          <div class="chat-topbar-actions">
            <button class="tool-btn" type="button" data-chat="new-msg" data-chat-i18n="New message"></button>
            <button class="tool-btn" type="button" data-chat="refresh" data-chat-i18n="Refresh"></button>
          </div>
          <p class="chat-status" data-chat="status" role="status" aria-live="polite"></p>
        </div>
        <div class="chat-body">
          <aside class="chat-sidebar" data-chat-aria="Conversations">
            <form class="chat-new-form" data-chat="lookup-form">
              <label for="chat-recipient-input" class="chat-field-label" data-chat-i18n="User ID or username"></label>
              <div class="chat-lookup-row">
                <input id="chat-recipient-input" type="text" autocomplete="off" spellcheck="false" data-chat="recipient-input" />
                <button class="tool-btn primary" type="submit" data-chat="lookup-submit" data-chat-i18n="Find"></button>
              </div>
            </form>
            <div class="chat-conv-list" data-chat="conv-list"></div>
          </aside>
          <section class="chat-main">
            <div class="chat-thread-header">
              <button class="tool-btn chat-back-btn" type="button" data-chat="back" data-chat-i18n="Back"></button>
              <div class="chat-peer-heading">
                <strong data-chat="peer-name"></strong>
                <span class="chat-peer-id" data-chat="peer-id"></span>
              </div>
              <button class="tool-btn" type="button" data-chat="thread-refresh" data-chat-i18n="Refresh"></button>
            </div>
            <div class="chat-messages" data-chat="messages" role="log" aria-live="polite"></div>
            <form class="chat-composer" data-chat="composer">
              <div class="chat-attachment-bar">
                <div class="chat-attachment-chip" data-chat="attachment-chip" hidden></div>
                <div class="chat-attach-buttons">
                  <button class="tool-btn" type="button" data-chat="attach-public" data-chat-i18n="Attach Public Project"></button>
                  <button class="tool-btn" type="button" data-chat="attach-example" data-chat-i18n="Attach Example"></button>
                  <button class="tool-btn" type="button" data-chat="attach-private" data-chat-i18n="Attach Private Project"></button>
                </div>
              </div>
              <div class="chat-retention">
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
                  <div class="chat-presets">
                    ${READ_DELETE_PRESETS.map((minutes) => (
                      `<button type="button" class="tool-btn chat-preset-btn" data-chat-preset="${minutes}">${formatPresetLabel(minutes)}</button>`
                    )).join("")}
                  </div>
                </div>
              </div>
              <label for="chat-compose-input" class="chat-sr-only" data-chat-i18n="Message"></label>
              <textarea id="chat-compose-input" class="chat-compose-input" maxlength="${MAX_MESSAGE_LENGTH}" rows="3" data-chat="compose-input"></textarea>
              <div class="chat-composer-footer">
                <span class="chat-char-counter" data-chat="char-counter">0 / ${MAX_MESSAGE_LENGTH}</span>
                <button class="tool-btn primary" type="submit" data-chat="send" data-chat-i18n="Send"></button>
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
    const identityEl = q('[data-chat="identity"]');
    const copyIdBtn = q('[data-chat="copy-id"]');
    const newMsgBtn = q('[data-chat="new-msg"]');
    const refreshBtn = q('[data-chat="refresh"]');
    const statusEl = q('[data-chat="status"]');
    const lookupForm = q('[data-chat="lookup-form"]');
    const recipientInput = q('[data-chat="recipient-input"]');
    const convListEl = q('[data-chat="conv-list"]');
    const backBtn = q('[data-chat="back"]');
    const peerNameEl = q('[data-chat="peer-name"]');
    const peerIdEl = q('[data-chat="peer-id"]');
    const threadRefreshBtn = q('[data-chat="thread-refresh"]');
    const messagesEl = q('[data-chat="messages"]');
    const composerForm = q('[data-chat="composer"]');
    const attachmentChipEl = q('[data-chat="attachment-chip"]');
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
    let isLoadingThread = false;
    let requestEpoch = 0;

    function isWindowVisible() {
      return !win.classList.contains("window-hidden") && !win.classList.contains("window-minimized");
    }

    function setStatus(message, tone = "") {
      if (!statusEl) return;
      statusEl.textContent = String(message || "");
      statusEl.dataset.tone = tone;
    }

    function updateIdentity() {
      const user = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      if (user && user.id) {
        identityEl.textContent = `@${user.username || "user"} · #${user.id}`;
        copyIdBtn.disabled = false;
      } else {
        identityEl.textContent = t("Not signed in");
        copyIdBtn.disabled = true;
      }
    }

    function updateRetentionInputs() {
      const expireOn = expireEnabledEl.checked;
      expireDaysEl.disabled = !expireOn;
      const readOn = readDeleteEnabledEl.checked;
      readDeleteMinutesEl.disabled = !readOn;
      presetButtons.forEach((btn) => { btn.disabled = !readOn; });
    }

    function updateCharCounter() {
      const count = countMessageCharacters(composeInput.value);
      charCounterEl.textContent = `${count} / ${MAX_MESSAGE_LENGTH}`;
      charCounterEl.dataset.state = count > MAX_MESSAGE_LENGTH ? "error" : (count >= 900 ? "warn" : "ok");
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
        <button type="button" class="tool-btn chat-att-remove" data-chat="remove-attachment">${escapeHtml(t("Remove"))}</button>
      `;
      attachmentChipEl.querySelector('[data-chat="remove-attachment"]')?.addEventListener("click", () => {
        pendingAttachment = null;
        renderAttachmentChip();
      });
    }

    function renderConversations() {
      if (!conversations.length) {
        convListEl.innerHTML = `<p class="chat-empty">${escapeHtml(t("No conversations yet. Find a user by ID or username to start chatting."))}</p>`;
        return;
      }
      convListEl.innerHTML = conversations.map((conv) => {
        const peer = conv.peer || {};
        const peerId = Number(peer.id) || 0;
        const active = selectedPeer && Number(selectedPeer.id) === peerId;
        const unread = Math.max(0, Number(conv.unreadCount) || 0);
        const last = conv.lastMessage || null;
        const preview = last
          ? (last.body ? String(last.body).slice(0, 80) : (last.attachment ? `[${attachmentKindLabel(last.attachment.kind)}]` : ""))
          : "";
        const time = last?.createdAt ? formatMessageTimestamp(last.createdAt) : "";
        return `
          <button type="button" class="chat-conv-item${active ? " active" : ""}" data-peer-id="${peerId}" aria-current="${active ? "true" : "false"}">
            <div class="chat-conv-top">
              <strong class="chat-conv-name">@${escapeHtml(peer.username || "user")}</strong>
              <span class="chat-conv-id">#${peerId}</span>
              ${unread > 0 ? `<span class="chat-unread-badge" aria-label="${escapeHtml(t("{count} unread", { count: unread }))}">${unread}</span>` : ""}
            </div>
            <div class="chat-conv-bottom">
              <span class="chat-conv-preview">${escapeHtml(preview || t("No messages yet"))}</span>
              ${time ? `<span class="chat-conv-time">${escapeHtml(time)}</span>` : ""}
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

    function attachmentKindLabel(kind) {
      if (kind === "public") return t("Public Library");
      if (kind === "example") return t("Built-in Example");
      return t("Private Project Copy");
    }

    function renderThread(options = {}) {
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      const myId = Number(me?.id) || 0;
      const nowMs = Date.now();
      threadMessages = threadMessages.filter((msg) => !isMessageExpired(msg, nowMs));

      if (!selectedPeer) {
        peerNameEl.textContent = t("Select a conversation");
        peerIdEl.textContent = "";
        threadRefreshBtn.disabled = true;
        sendBtn.disabled = true;
        messagesEl.innerHTML = `<p class="chat-empty">${escapeHtml(t("Choose a conversation or enter a user ID or username to start messaging."))}</p>`;
        return;
      }

      peerNameEl.textContent = `@${selectedPeer.username || "user"}`;
      peerIdEl.textContent = `#${selectedPeer.id}`;
      threadRefreshBtn.disabled = false;
      sendBtn.disabled = isSending;

      if (!threadMessages.length) {
        messagesEl.innerHTML = `<p class="chat-empty">${escapeHtml(t("No messages in this conversation yet."))}</p>`;
        return;
      }

      const wasNearBottom = options.forceScroll === true
        || (messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight) < 80;

      messagesEl.innerHTML = threadMessages.map((msg, idx) => {
        const isMine = Number(msg.senderId) === myId;
        const isLatest = idx === threadMessages.length - 1;
        const retentionParts = formatRetentionSummary(msg, nowMs, t);
        const receipt = isMine ? (msg.readAt ? t("Read") : t("Sent")) : "";
        const att = msg.attachment && typeof msg.attachment === "object" ? msg.attachment : null;
        let attHtml = "";
        if (att && att.kind === "public") {
          const refLabel = `${att.slug || ""}${att.revision ? `@${att.revision}` : ""}`;
          attHtml = `
            <div class="chat-attachment-card" data-att-kind="public">
              <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Public Library"))}</span><span class="chat-att-link-tag">${escapeHtml(t("Symbolic link"))}</span></div>
              <div class="chat-att-title">${escapeHtml(att.title || att.slug || "")}</div>
              <div class="chat-att-sub">${escapeHtml(refLabel)}</div>
              <button type="button" class="tool-btn" data-action="open-public" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Open Public Project"))}</button>
            </div>
          `;
        } else if (att && att.kind === "example") {
          attHtml = `
            <div class="chat-attachment-card" data-att-kind="example">
              <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Built-in Example"))}</span><span class="chat-att-link-tag">${escapeHtml(t("Symbolic link"))}</span></div>
              <div class="chat-att-title">${escapeHtml(att.title || att.exampleId || "")}</div>
              <div class="chat-att-sub">${escapeHtml(att.exampleId || "")}</div>
              <button type="button" class="tool-btn" data-action="open-example" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Open Example"))}</button>
            </div>
          `;
        } else if (att && att.kind === "private") {
          attHtml = `
            <div class="chat-attachment-card" data-att-kind="private">
              <div class="chat-att-head"><span class="chat-att-badge">${escapeHtml(t("Private Project Copy"))}</span></div>
              <div class="chat-att-title">${escapeHtml(att.name || t("Private project"))}</div>
              <div class="chat-att-sub">${escapeHtml(`${t("{count} file(s)", { count: Number(att.fileCount) || 0 })} · ${formatBytesCompact(att.sizeBytes)}`)}</div>
              <button type="button" class="tool-btn primary" data-action="import-private" data-msg-id="${escapeHtml(msg.id)}">${escapeHtml(t("Import to My Projects"))}</button>
            </div>
          `;
        }
        return `
          <article class="chat-msg ${isMine ? "chat-msg-sent" : "chat-msg-received"}${isLatest ? " chat-msg-latest" : ""}" data-msg-id="${escapeHtml(msg.id)}">
            <header class="chat-msg-meta">
              <span class="chat-msg-sender">${escapeHtml(isMine ? t("You") : `@${selectedPeer.username || "user"}`)}</span>
              <span class="chat-msg-time">${escapeHtml(formatMessageTimestamp(msg.createdAt))}</span>
              ${receipt ? `<span class="chat-msg-receipt">${escapeHtml(receipt)}</span>` : ""}
              <button type="button" class="chat-msg-delete" data-action="delete-msg" data-msg-id="${escapeHtml(msg.id)}" title="${escapeHtml(t("Delete message"))}" aria-label="${escapeHtml(t("Delete message"))}">×</button>
            </header>
            ${msg.body ? `<div class="chat-msg-body">${escapeHtml(msg.body)}</div>` : ""}
            ${attHtml}
            <footer class="chat-msg-retention">${retentionParts.map((part) => `<span>${escapeHtml(part)}</span>`).join(" · ")}</footer>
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
        if (!result?.ok) return;
        forEveryone = result.value?.scope === "everyone";
      } else if (typeof runDialogConfirm === "function") {
        const confirmed = await runDialogConfirm({
          title: t("Delete message"),
          message: t("Delete this message from your view?"),
          confirmLabel: t("Delete"),
          cancelLabel: t("Cancel")
        }, { windowIdPrefix: "window-chat-delete" });
        if (!confirmed) return;
      }
      try {
        await cloudRequestJson(`/messages/${encodeURIComponent(String(msg.id))}${forEveryone ? "?forEveryone=1" : ""}`, {
          method: "DELETE"
        });
        threadMessages = threadMessages.filter((item) => Number(item.id) !== Number(msg.id));
        renderThread();
        announceActionStatus?.(t("Message deleted."));
        void loadConversations({ silent: true });
      } catch (error) {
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
      if (!peerId || isLoadingThread) return;
      const epoch = requestEpoch;
      isLoadingThread = true;
      try {
        const payload = await cloudRequestJson(`/messages/conversations/${encodeURIComponent(String(peerId))}`);
        if (epoch !== requestEpoch || Number(selectedPeer?.id) !== Number(peerId)) return;
        if (payload?.peer) selectedPeer = { id: Number(payload.peer.id), username: String(payload.peer.username || "") };
        threadMessages = Array.isArray(payload?.messages) ? payload.messages : [];
        renderThread({ forceScroll: options.forceScroll === true });
        if (payload?.markedReadCount > 0) {
          void loadConversations({ silent: true });
        }
      } catch (error) {
        if (epoch !== requestEpoch) return;
        if (!options.silent) setStatus(String(error?.message || t("Could not load messages.")), "error");
      } finally {
        isLoadingThread = false;
      }
    }

    async function selectPeer(peer) {
      if (!peer || !Number(peer.id)) return;
      selectedPeer = { id: Number(peer.id), username: String(peer.username || "") };
      content.setAttribute("data-chat-pane", "thread");
      renderConversations();
      threadMessages = [];
      renderThread({ forceScroll: true });
      await loadThread(selectedPeer.id, { forceScroll: true });
      composeInput.focus({ preventScroll: true });
    }

    async function handleLookupSubmit(event) {
      event.preventDefault();
      const parsed = parseRecipientInput(recipientInput.value);
      if (!parsed) {
        setStatus(t("Enter a valid user ID or unique username."), "error");
        return;
      }
      const me = typeof getCurrentUser === "function" ? getCurrentUser() : null;
      setStatus(t("Looking up user..."));
      try {
        const payload = await cloudRequestJson(`/messages/users/lookup?q=${encodeURIComponent(parsed.query)}`);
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
        setStatus("");
        await selectPeer(found);
      } catch (error) {
        setStatus(String(error?.message || t("User not found.")), "error");
      }
    }

    async function handleSendMessage(event) {
      event.preventDefault();
      if (isSending) return;
      const draftCheck = validateMessageDraft({
        peerId: selectedPeer?.id,
        recipient: recipientInput.value,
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
      isSending = true;
      sendBtn.disabled = true;
      setStatus(t("Sending message..."));
      try {
        const bodyPayload = {
          body: draft.body,
          attachment: draft.attachment,
          expireAfterDays: draft.expireAfterDays,
          deleteAfterReadMinutes: draft.deleteAfterReadMinutes
        };
        if (draft.peerId) {
          bodyPayload.recipientId = draft.peerId;
        } else if (draft.recipient?.kind === "id") {
          bodyPayload.recipientId = draft.recipient.id;
        } else if (draft.recipient?.kind === "username") {
          bodyPayload.recipientUsername = draft.recipient.username;
        }
        const response = await cloudRequestJson("/messages", {
          method: "POST",
          body: bodyPayload
        });
        const sent = response?.message;
        composeInput.value = "";
        pendingAttachment = null;
        renderAttachmentChip();
        updateCharCounter();
        setStatus(t("Message sent."));
        announceActionStatus?.(t("Message sent."));
        if (sent) {
          if (!selectedPeer && response?.recipient) {
            selectedPeer = { id: Number(response.recipient.id), username: String(response.recipient.username || "") };
            content.setAttribute("data-chat-pane", "thread");
          }
          threadMessages.push(sent);
          renderThread({ forceScroll: true });
        }
        void loadConversations({ silent: true });
      } catch (error) {
        setStatus(String(error?.message || t("Could not send the message.")), "error");
      } finally {
        isSending = false;
        sendBtn.disabled = !selectedPeer && !recipientInput.value.trim();
      }
    }

    async function handleAttachPublic() {
      let publications = [];
      try {
        const payload = await publicLibrary.requestJson("/publications?limit=40", { authenticated: false });
        publications = Array.isArray(payload?.publications) ? payload.publications : [];
      } catch {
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
      if (!result?.ok) return;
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
      if (!result?.ok) return;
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
      setStatus(t("Loading private projects..."));
      let items = [];
      try {
        items = (await listPrivateProjects()) || [];
      } catch (error) {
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
      if (!result?.ok) return;
      const picked = items[Number(result.value?.projectIndex)];
      if (!picked) return;
      try {
        const rawProject = await loadPrivateProject(picked);
        const serialized = serializePrivateProject(rawProject);
        const files = Array.isArray(serialized?.files) ? serialized.files : [];
        const checked = validateAttachment({
          kind: "private",
          name: serialized?.name || picked.name,
          description: serialized?.description || "",
          fileCount: files.length,
          sizeBytes: typeof TextEncoder === "function"
            ? new TextEncoder().encode(JSON.stringify(serialized)).byteLength
            : JSON.stringify(serialized).length,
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
      recipientInput.placeholder = t("e.g. alice or #42");
      composeInput.placeholder = t("Write a plain-text message (up to 1000 characters)...");
      updateIdentity();
      renderAttachmentChip();
      renderConversations();
      renderThread();
      updateCharCounter();
    }

    function startTimers() {
      stopTimers();
      pollTimer = scope.setInterval(() => {
        if (!isWindowVisible() || document.visibilityState !== "visible") return;
        void loadConversations({ silent: true });
        if (selectedPeer) void loadThread(selectedPeer.id, { silent: true });
      }, POLL_INTERVAL_MS);
      expiryTimer = scope.setInterval(() => {
        if (!isWindowVisible()) return;
        if (selectedPeer && threadMessages.length) renderThread();
      }, EXPIRY_TICK_MS);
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
    newMsgBtn.addEventListener("click", () => {
      content.setAttribute("data-chat-pane", "list");
      recipientInput.focus({ preventScroll: true });
    });
    refreshBtn.addEventListener("click", () => {
      void loadConversations();
      if (selectedPeer) void loadThread(selectedPeer.id);
    });
    threadRefreshBtn.addEventListener("click", () => {
      if (selectedPeer) void loadThread(selectedPeer.id, { forceScroll: true });
    });
    backBtn.addEventListener("click", () => {
      content.setAttribute("data-chat-pane", "list");
    });
    lookupForm.addEventListener("submit", (event) => { void handleLookupSubmit(event); });
    recipientInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        if (event.isComposing || event.keyCode === 229) return;
        lookupForm.requestSubmit();
      }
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
    readDeleteEnabledEl.addEventListener("change", updateRetentionInputs);
    presetButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!readDeleteEnabledEl.checked) return;
        readDeleteMinutesEl.value = String(btn.dataset.chatPreset);
      });
    });
    attachPublicBtn.addEventListener("click", () => { void handleAttachPublic(); });
    attachExampleBtn.addEventListener("click", () => { void handleAttachExample(); });
    attachPrivateBtn.addEventListener("click", () => { void handleAttachPrivate(); });

    updateRetentionInputs();
    applyTranslations();

    return {
      open() {
        updateIdentity();
        windowManager.show(win.id);
        startTimers();
        void loadConversations();
        if (selectedPeer) void loadThread(selectedPeer.id, { forceScroll: true });
      },
      refreshTranslations: applyTranslations,
      revoke() {
        requestEpoch += 1;
        stopTimers();
        conversations = [];
        selectedPeer = null;
        threadMessages = [];
        pendingAttachment = null;
        composeInput.value = "";
        recipientInput.value = "";
        setStatus("");
        renderAttachmentChip();
        updateCharCounter();
        renderConversations();
        renderThread();
        win.classList.add("window-hidden");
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
    parseRecipientInput,
    validateAttachment,
    validateMessageDraft,
    isMessageExpired,
    formatRetentionSummary,
    createUserMessagingWindow
  });
})(typeof window !== "undefined" ? window : globalThis);

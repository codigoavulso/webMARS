(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function parseConfirmChoice(value) {
    const normalized = String(value ?? "").trim().toLowerCase();
    if (["y", "yes", "1", "true", "ok", "sim", "s"].includes(normalized)) return 0;
    if (["n", "no", "0", "false", "nao", "não"].includes(normalized)) return 1;
    return 2;
  }

  function getRuntimeInputKeyboard(kind = "") {
    const normalizedKind = String(kind || "").trim().toLowerCase();
    if (normalizedKind === "read-int" || normalizedKind === "input-int") {
      return { inputMode: "numeric", enterKeyHint: "send" };
    }
    if (
      normalizedKind === "read-float"
      || normalizedKind === "read-double"
      || normalizedKind === "input-float"
      || normalizedKind === "input-double"
    ) {
      return { inputMode: "decimal", enterKeyHint: "send" };
    }
    return { inputMode: "text", enterKeyHint: "send" };
  }

  function createRuntimeIo({
    messagesPane, translateText, runDialogPrompt, runDialogConfirm, postRunRaw, onInputReady, playMidiTone,
    shouldForcePopup = null
  }) {
    const popupDialogState = {
      input: null,
      confirm: null,
      message: null
    };
    let inlineRequestKey = null;

    function discardPopup(kind) {
      const ticket = popupDialogState[kind];
      popupDialogState[kind] = null;
      if (ticket && !ticket.ready) ticket.controller.abort();
    }

    function discardPendingRequests() {
      inlineRequestKey = null;
      Object.keys(popupDialogState).forEach(discardPopup);
    }

    function hasPopupRequest() {
      return Object.values(popupDialogState).some(Boolean);
    }

    function usePopup(kind, key, preferred) {
      // Preferences can change while the simulator waits for an answer, and a
      // maximized tool window hides the inline Run I/O input field.
      const forced = typeof shouldForcePopup === "function" && shouldForcePopup() === true;
      return popupDialogState[kind]?.key === key || ((preferred || forced) && inlineRequestKey !== key);
    }

    function readInlineInput(key, prompt, keyboard) {
      const value = messagesPane.consumeInput();
      if (value == null) {
        inlineRequestKey = key;
        messagesPane.requestInput(prompt, keyboard);
      } else {
        inlineRequestKey = null;
        messagesPane.clearInputRequest();
      }
      return value;
    }

    function beginPopup(kind, key) {
      discardPopup(kind);
      const ticket = { key, ready: false, controller: new AbortController() };
      popupDialogState[kind] = ticket;
      return ticket;
    }

    function echoPopupInput(value) {
      if (value == null) return;
      postRunRaw("**** user input : {value}\n", { value: String(value) });
    }

    function getPopupRunIoContext() {
      const recent = messagesPane.getRecentRunLines?.(3) || "";
      return recent.trim().length ? recent : "";
    }

    function consumePopupPrompt(request, key, label, fallback) {
      if (!popupDialogState.input || popupDialogState.input.key !== key) {
        const ticket = beginPopup("input", key);
        void runDialogPrompt({
          title: translateText("Input syscall {service}", { service: request.service || "" }).trim(),
          message: label || translateText("Input"),
          contextText: getPopupRunIoContext(),
          contextLabel: "",
          defaultValue: fallback,
          ...getRuntimeInputKeyboard(request.kind),
          confirmLabel: translateText("Send"),
          cancelLabel: translateText("Cancel")
        }, {
          windowIdPrefix: "window-popup-input"
        }, ticket.controller.signal).then((result) => {
          if (popupDialogState.input !== ticket) return;
          ticket.ready = true;
          ticket.value = result?.ok ? String(result.value ?? "") : null;
          ticket.cancelled = !result?.ok;
          onInputReady();
        }).catch(() => {
          if (popupDialogState.input !== ticket) return;
          ticket.ready = true;
          ticket.value = null;
          ticket.cancelled = true;
          onInputReady();
        });
        return { wait: true, message: translateText("[input] Waiting for popup input: {label}", { label: label || translateText("input") }) };
      }

      if (!popupDialogState.input.ready) {
        return { wait: true, message: translateText("[input] Waiting for popup input: {label}", { label: label || translateText("input") }) };
      }

      const value = popupDialogState.input.value;
      const cancelled = popupDialogState.input.cancelled === true;
      popupDialogState.input = null;
      echoPopupInput(value);
      if (cancelled) return { cancelled: true };
      return { value };
    }

    function consumePopupConfirm(request, key, message) {
      if (!popupDialogState.confirm || popupDialogState.confirm.key !== key) {
        const ticket = beginPopup("confirm", key);
        void runDialogPrompt({
          title: translateText("Confirm syscall {service}", { service: request.service || "" }).trim(),
          message: translateText("{message}\n\nType: yes, no, or cancel", { message }),
          defaultValue: "yes",
          confirmLabel: translateText("Send"),
          cancelLabel: translateText("Cancel")
        }, {
          windowIdPrefix: "window-popup-confirm"
        }, ticket.controller.signal).then((result) => {
          if (popupDialogState.confirm !== ticket) return;
          ticket.ready = true;
          ticket.value = result?.ok ? parseConfirmChoice(result.value) : 2;
          onInputReady();
        }).catch(() => {
          if (popupDialogState.confirm !== ticket) return;
          ticket.ready = true;
          ticket.value = 2;
          onInputReady();
        });
        return { wait: true, message: translateText("[input] Waiting for popup confirmation: {message}", { message }) };
      }

      if (!popupDialogState.confirm.ready) {
        return { wait: true, message: translateText("[input] Waiting for popup confirmation: {message}", { message }) };
      }

      const value = popupDialogState.confirm.value;
      popupDialogState.confirm = null;
      return { value };
    }

    function consumePopupMessage(request) {
      const message = String(request?.message || "");
      const messageType = Number.isFinite(request?.messageType) ? (request.messageType | 0) : -1;
      const key = `message:${request?.service || ""}:${messageType}:${message}`;

      if (!popupDialogState.message || popupDialogState.message.key !== key) {
        const ticket = beginPopup("message", key);

        const typeLabel = messageType === 1 ? "Error"
          : messageType === 2 ? "Information"
            : messageType === 3 ? "Warning"
              : messageType === 4 ? "Question"
                : "Message";

        void runDialogConfirm({
          title: translateText("{typeLabel} syscall {service}", {
            typeLabel: translateText(typeLabel),
            service: request?.service || ""
          }).trim(),
          message,
          confirmLabel: translateText("OK"),
          cancelLabel: translateText("Close")
        }, {
          windowIdPrefix: "window-popup-message"
        }, ticket.controller.signal).then(() => {
          if (popupDialogState.message !== ticket) return;
          ticket.ready = true;
          ticket.value = true;
          onInputReady();
        }).catch(() => {
          if (popupDialogState.message !== ticket) return;
          ticket.ready = true;
          ticket.value = true;
          onInputReady();
        });

        return { wait: true, message: translateText("[dialog] Waiting for message dialog close: {typeLabel}", {
          typeLabel: translateText(typeLabel)
        }) };
      }

      if (!popupDialogState.message.ready) {
        return { wait: true, message: translateText("[dialog] Waiting for message dialog close.") };
      }

      const value = popupDialogState.message.value;
      popupDialogState.message = null;
      return { value };
    }

    const hooks = {
      readInput(request) {
        const fallback = typeof request.fallback === "string" ? request.fallback : "";
        const sourceLabel = String(request.label || "Input syscall {service}");
        const label = translateText(sourceLabel, { service: request.service || "" }).trim();
        const key = `input:${request.service || ""}:${sourceLabel}:${fallback}`;

        if (usePopup("input", key, request.popup)) {
          return consumePopupPrompt(request, key, label, fallback);
        }

        const queued = readInlineInput(key, label || translateText("input"), getRuntimeInputKeyboard(request.kind));
        if (queued == null) {
          return { wait: true, message: translateText("[input] Waiting for Run I/O input: {label}", {
            label: label || translateText("input")
          }) };
        }
        return { value: queued };
      },

      confirmInput(request) {
        const message = request.message == null ? translateText("Confirm?") : String(request.message);
        const key = `confirm:${request.service || ""}:${request.message ?? ""}`;

        if (usePopup("confirm", key, request.popup)) {
          return consumePopupConfirm(request, key, message);
        }

        const queued = readInlineInput(key, translateText("{message} [yes/no/cancel]", { message }), {
          inputMode: "text", enterKeyHint: "send"
        });
        if (queued == null) {
          return { wait: true, message: translateText("[input] Waiting for confirmation in Run I/O: {message}", { message }) };
        }
        return { value: parseConfirmChoice(queued) };
      },

      messageDialog(request) {
        if (request?.popup !== false) {
          return consumePopupMessage(request || {});
        }
        messagesPane.postRun(String(request?.message || ""), { translate: false });
        return { value: true };
      },

      sleep(request) {
        const milliseconds = Math.max(0, Number(request?.milliseconds ?? 0) | 0);
        return { milliseconds };
      },

      midi(payload) {
        playMidiTone(payload || {});
        return { ok: true };
      }
    };

    function flushRunOutputMessages(entries) {
      if (!Array.isArray(entries) || !entries.length) return;
      if (typeof messagesPane.postRunBatch === "function") {
        messagesPane.postRunBatch(entries);
        return;
      }
      entries.forEach((entry) => {
        if (entry && typeof entry === "object") {
          messagesPane.postRun(entry.text || "", { translate: entry.translate !== false });
          return;
        }
        messagesPane.postRun(entry || "");
      });
    }

    return { hooks, flushRunOutputMessages, hasPopupRequest, discardPendingRequests };
  }

  registry.runtimeIo = Object.freeze({ createRuntimeIo });
})();

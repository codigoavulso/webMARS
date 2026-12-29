function createMenuSystem(refs, handlers, getState, toolManager) {
  const popup = document.createElement("div");
  popup.className = "menu-popup hidden";
  document.body.appendChild(popup);

  const submenuPopup = document.createElement("div");
  submenuPopup.className = "menu-popup menu-sub-popup hidden";
  document.body.appendChild(submenuPopup);

  const submenuPopupLevel2 = document.createElement("div");
  submenuPopupLevel2.className = "menu-popup menu-sub-popup menu-sub-popup-l2 hidden";
  document.body.appendChild(submenuPopupLevel2);

  for (const menu of [popup, submenuPopup, submenuPopupLevel2]) {
    menu.setAttribute("role", "menu");
  }

  // These menus are mounted outside the desktop. Keep the open menu visible
  // when the user right-clicks a row, a separator or a submenu.
  for (const menu of [popup, submenuPopup, submenuPopupLevel2]) {
    menu.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  // Submenus open on hover only on the desktop layout with a real pointer.
  //
  // Touch is excluded because a tap synthesizes mouseenter on whatever ends up
  // under the finger, so the popup rendered by that tap immediately receives
  // one and opens its own submenu, cascading through the levels.
  //
  // The mobile layout is excluded even with a mouse: submenus there overlap
  // their parent, so opening one merely by crossing a row hides what the
  // pointer was aiming at. A click says which item was meant.
  const canHover = () => (
    typeof window.matchMedia !== "function" || window.matchMedia("(hover: hover)").matches
  );
  const isStackedLayout = () => (
    refs.windows?.desktop?.classList?.contains("desktop-stacked") === true
    || refs.root?.classList?.contains("desktop-stacked") === true
  );
  const opensSubmenuOnHover = () => canHover() && !isStackedLayout();

  const definitions = () => {
    const state = getState();
    const hasOpenProject = state?.project?.isOpen === true;
    const hasActiveFile = Array.isArray(state?.files) && state.files.length > 0;
    const cloudAuthenticated = state?.cloud?.authenticated === true;
    const cloudEmailVerified = state?.cloud?.user?.emailVerified === true;
    const cloudUserName = String(state?.cloud?.user?.displayName || state?.cloud?.user?.username || "").trim();
    const examples = typeof handlers.getExampleMenuItems === "function" ? handlers.getExampleMenuItems() : [];
    const exampleItems = examples.length ? examples : [{ label: "(no examples)", enabled: () => false }];
    const windows = typeof handlers.getViewMenuItems === "function" ? handlers.getViewMenuItems() : [];
    const viewItems = windows.length ? windows : [{ label: "(no windows)", enabled: () => false }];
    const newMenuItems = [{ label: "Project", command: "newProject", shortcut: "Ctrl+N" }];
    if (hasOpenProject) {
      newMenuItems.push(
        { label: "c file", command: "newC0File" },
        { label: "s file", command: "newSFile" }
      );
    }
    const closeMenuItems = [
      { label: "Active file", command: "closeFile", shortcut: "Ctrl+W", enabled: () => hasActiveFile },
      { label: "All files", command: "closeAllFiles", enabled: () => hasActiveFile },
      { label: "Close project", command: "closeProject", enabled: () => hasOpenProject }
    ];
    const accountMenuItems = [
      {
        label: () => (cloudAuthenticated
          ? translateText("Logout ({name})", { name: cloudUserName || "user" })
          : "Login..."),
        command: cloudAuthenticated ? "cloudLogout" : "cloudLogin"
      }
    ];
    if (!cloudAuthenticated) {
      accountMenuItems.push(
        { label: "Create Account", command: "cloudRegister" },
        { label: "Forgot Password...", command: "cloudPasswordReset" }
      );
    } else {
      accountMenuItems.push({ label: "Linked sign-in methods", command: "cloudLinkProvider" });
      if (!cloudEmailVerified) accountMenuItems.push({ label: "Verify Email...", command: "cloudVerifyEmail" });
    }
    accountMenuItems.push("-", { label: "Refresh Session", command: "cloudRefreshSession" });
    return {
      File: [
        { label: "Projects", command: "openProjectManager", shortcut: "Ctrl+Shift+P" },
        "-",
        { label: "New", submenu: newMenuItems },
        { label: "Open from Disk...", command: "openFileFromDisk", shortcut: "Ctrl+O" },
        { label: "Open from Browser Storage...", command: "openFileFromBrowserStorage" },
        "-",
        { label: "Close", submenu: closeMenuItems },
        "-",
        { label: "Save Active File", command: "saveFile", shortcut: "Ctrl+S", enabled: () => hasActiveFile },
        { label: "Save Project", command: "saveProjectWorkspace", enabled: () => hasOpenProject },
        "-",
        { label: "Download", command: "saveFileToDisk" },
        { label: "Download As...", command: "saveFileToDiskAs", shortcut: "Ctrl+Shift+S" },
        "-",
        { label: "Examples", submenu: exampleItems },
        "-",
        { label: () => "Dump Memory...", command: "dumpMemory", shortcut: "Ctrl+D" },
        { label: "Dump Run I/O", command: "dumpRunIo" }
      ],
      Online: [
        { label: () => cloudAuthenticated
          ? translateText("Signed in as {name}", { name: cloudUserName || "user" })
          : "Not signed in", enabled: () => false },
        { label: "Account", submenu: accountMenuItems },
        "-",
        { label: "Cloud projects", command: "cloudOpenProject" },
        { label: "Browse Public Library...", command: "publicBrowse" },
        { label: "My Publications...", command: "publicManage", enabled: () => cloudAuthenticated },
        { label: "Messages...", command: "cloudOpenMessages" },
        "-",
        { label: "Project", submenu: [
          { label: "Save Project", command: "cloudSaveProject", enabled: () => cloudAuthenticated && hasOpenProject },
          { label: "Synchronize with Cloud", command: "cloudSyncProject", enabled: () => cloudAuthenticated && hasOpenProject },
          { label: "Sync All Projects", command: "cloudSyncAllProjects", enabled: () => cloudAuthenticated },
          "-",
          { label: "Publish Active Project...", command: "publicPublish", enabled: () => hasOpenProject }
        ] },
        { label: "Links", submenu: [
          { label: "Open Public Link...", command: "publicOpenLink" },
          { label: "Copy Built-in Example Link...", command: "publicCopyExampleLink" }
        ] }
      ],
      Edit: [
        { label: "Undo", command: "undo", shortcut: "Ctrl+Z" },
        { label: "Redo", command: "redo", shortcut: "Ctrl+Y" },
        "-",
        { label: "Cut", command: "cut", shortcut: "Ctrl+X" },
        { label: "Copy", command: "copy", shortcut: "Ctrl+C" },
        { label: "Paste", command: "paste", shortcut: "Ctrl+V" },
        { label: "Find", command: "find", shortcut: "Ctrl+F" },
        { label: "Select All", command: "selectAll", shortcut: "Ctrl+A" }
      ],
      Run: [
        { label: (st) => {
          const token = String(st?.preferences?.miniCSubset || "C99").trim().toUpperCase();
          const profile = token === "C99" ? "C99" : token.startsWith("C1") ? "C1" : token.startsWith("C0") ? "C0" : (token || "C99");
          return translateText("Compile {profile}", { profile });
        }, command: "compileC0", shortcut: "F4", enabled: () => refs.buttons?.compileC0?.disabled !== true },
        { label: "Assemble", command: "assemble", shortcut: "F3", enabled: () => refs.buttons?.assemble?.disabled !== true },
        { label: "Build Makefile / ELF Project", command: "buildProjectElf" },
        { label: "Go", command: "go", shortcut: "F5", enabled: () => refs.buttons?.go?.disabled !== true },
        { label: "Pause", command: "pause", shortcut: "F9", enabled: () => refs.buttons?.pause?.disabled !== true },
        { label: "Stop", command: "stop", shortcut: "F11", enabled: () => refs.buttons?.stop?.disabled !== true },
        { label: "Step", command: "step", shortcut: "F7", enabled: () => refs.buttons?.step?.disabled !== true },
        { label: "Backstep", command: "backstep", shortcut: "F8", enabled: () => refs.buttons?.backstep?.disabled !== true },
        { label: "Reset", command: "reset", shortcut: "F12", enabled: () => refs.buttons?.reset?.disabled !== true },
        { label: () => "Clear all breakpoints", command: "clearBreakpoints", shortcut: "Ctrl+K" },
        { label: "Toggle all breakpoints", command: "toggleAllBreakpoints", shortcut: "Ctrl+T" }
      ],
      Settings: [
        { label: "Show Labels Window (symbol table)", command: "toggleShowLabelsWindow", check: (st) => st.preferences.showLabelsWindow },
        { label: "Program arguments provided to MIPS program", command: "toggleProgramArguments", check: (st) => st.preferences.programArguments },
        { label: "Popup dialog for input syscalls", command: "togglePopupSyscallInput", check: (st) => st.preferences.popupSyscallInput },
        { label: () => "Auto-indent on Enter", command: "toggleEditorAutoIndent", check: (st) => st.preferences.editorAutoIndent },
        { label: "Separate Mars Messages from Run I/O", command: "toggleSplitMessagesRunIo", check: (st) => st.preferences.splitMessagesRunIo },
        { label: "Addresses displayed in hexadecimal", command: "toggleAddressDisplayBase", check: (st) => st.preferences.displayAddressesHex },
        { label: "Values displayed in hexadecimal", command: "toggleValueDisplayBase", check: (st) => st.preferences.displayValuesHex },
        "-",
        { label: "Assemble file upon opening", command: "toggleAssembleOnOpen", check: (st) => st.preferences.assembleOnOpen },
        { label: "Assemble all files in directory", command: "toggleAssembleAll", check: (st) => st.preferences.assembleAll },
        { label: "Assembler warnings are considered errors", command: "toggleWarningsAreErrors", check: (st) => st.preferences.warningsAreErrors },
        { label: "Initialize Program Counter to global 'main' if defined", command: "toggleStartAtMain", check: (st) => st.preferences.startAtMain },
        { label: "Permit extended (pseudo) instructions and formats", command: "toggleExtendedAssembler", check: (st) => st.preferences.extendedAssembler },
        { label: "Delayed branching", command: "toggleDelayedBranching", check: (st) => st.preferences.delayedBranching },
        { label: "Self-modifying code", command: "toggleSelfModifyingCode", check: (st) => st.preferences.selfModifyingCode },
        { label: "Strict MARS 4.5 compatibility mode", command: "toggleStrictMarsCompatibility", check: (st) => st.preferences.strictMarsCompatibility },
        { label: "MIPS32 System Mode (MMU, Timer, PIC, UART, Disk)", command: "toggleSystemMode", check: (st) => st.preferences.systemMode },
        "-",
        { label: "Open Mini-C output window after compile", command: "toggleMiniCOutputWindow", check: (st) => st.preferences.miniCOpenOutputWindow },
        { label: "Mini-C Compiler...", command: "showMiniCCompilerPreferences" },
        "-",
        { label: "Store/Load state...", command: "manageProjectStates" },
        { label: "Clear localStorage and loaded states...", command: "clearLocalData" },
        "-",
        { label: "Cloud Server...", command: "showCloudServerPreferences" },
        "-",
        { label: "Interface...", command: "showInterfacePreferences" },
        { label: "Runtime & Memory...", command: "showRuntimeMemoryPreferences" }
      ],
      View: viewItems,
      Tools: toolManager.getTools().map((tool) => ({
        label: tool.label,
        command: () => handlers.openTool(tool.id)
      })),
      Help: [
        { label: "Help", command: "helpHub", shortcut: "F1" },
        { label: "Open the Manual", command: "helpManual" },
        { label: "Welcome...", command: "helpWelcome" },
        { label: "Teacher Kit...", command: "helpTeacherKit" },
        { label: "MIPS Reference PDF", command: "helpMipsPdf" },
        { label: "HTOP", command: "helpHtop" },
        ...(cloudAuthenticated && state?.cloud?.user?.isAdmin === true
          ? [{ label: "Usage statistics", command: "helpUsageStatistics" }] : []),
        { label: "Send feedback", command: "helpFeedback" },
        "-",
        { label: "About ...", command: "helpAbout" }
      ]
    };
  };

  let activeMenu = null;

  function isMenuDockedBottom() {
    return refs.root?.classList?.contains("menu-at-bottom") === true;
  }

  function hideDeepSubmenu() {
    submenuPopup.querySelector('[aria-expanded="true"]')?.setAttribute("aria-expanded", "false");
    submenuPopupLevel2.classList.add("hidden");
    submenuPopupLevel2.innerHTML = "";
  }

  function hideSubmenu() {
    hideDeepSubmenu();
    popup.querySelector('[aria-expanded="true"]')?.setAttribute("aria-expanded", "false");
    submenuPopup.classList.add("hidden");
    submenuPopup.innerHTML = "";
  }

  function hide() {
    hideSubmenu();
    popup.classList.add("hidden");
    popup.innerHTML = "";
    refs.root.querySelectorAll(".menu-item").forEach((button) => {
      button.classList.remove("active");
      button.setAttribute("aria-expanded", "false");
    });
    activeMenu = null;
  }

  function run(command) {
    const activeElement = document.activeElement;
    const menuHadFocus = [popup, submenuPopup, submenuPopupLevel2].some((menu) => menu.contains(activeElement));
    const returnFocusTarget = refs.root.querySelector(".menu-item.active");
    if (typeof command === "function") command();
    else if (typeof handlers[command] === "function") handlers[command]();
    hide();
    // Commands that open a dialog or move focus elsewhere own that new focus.
    // For ordinary actions, the focused menu row is removed by hide(), so
    // return keyboard users to the menu button that opened the popup.
    const focusAfterCommand = document.activeElement;
    if (menuHadFocus
      && (focusAfterCommand === document.body || focusAfterCommand === document.documentElement || !focusAfterCommand?.isConnected)
      && returnFocusTarget?.isConnected) {
      returnFocusTarget.focus({ preventScroll: true });
    }
  }

  function renderRows(target, items, state) {
    const inSubmenu = target === submenuPopup || target === submenuPopupLevel2;
    target.innerHTML = "";
    items.forEach((item) => {
      if (item === "-") {
        const sep = document.createElement("div");
        sep.className = "menu-separator";
        sep.setAttribute("role", "separator");
        target.appendChild(sep);
        return;
      }

      const row = document.createElement("button");
      row.type = "button";
      row.tabIndex = -1;
      const hasSubmenu = Array.isArray(item.submenu) && item.submenu.length > 0;
      row.className = `menu-row${hasSubmenu ? " has-submenu" : ""}`;
      row.setAttribute("role", typeof item.check === "function" ? "menuitemcheckbox" : "menuitem");

      const checked = typeof item.check === "function" ? item.check(state) : false;
      if (typeof item.check === "function") row.setAttribute("aria-checked", String(checked));
      const enabled = typeof item.enabled === "function" ? item.enabled(state) : true;
      const label = typeof item.label === "function" ? String(item.label(state) ?? "") : String(item.label ?? "");
      const shortcut = typeof item.shortcut === "function" ? String(item.shortcut(state) ?? "") : String(item.shortcut ?? "");
      row.innerHTML = `<span class="menu-check">${checked ? "&#10003;" : ""}</span><span>${escapeHtml(translateText(label))}</span><span class="menu-shortcut">${escapeHtml(shortcut)}</span><span class="menu-arrow">${hasSubmenu ? "&#9654;" : ""}</span>`;

      if (!enabled) {
        row.classList.add("disabled");
        row.disabled = true;
        target.appendChild(row);
        return;
      }

      if (hasSubmenu) {
        row.setAttribute("aria-haspopup", "menu");
        row.setAttribute("aria-expanded", "false");
        const submenuItems = item.submenu;
        const childPopup = target === submenuPopup ? submenuPopupLevel2 : submenuPopup;
        const openSubmenu = () => {
          if (childPopup === submenuPopup) hideDeepSubmenu();
          target.querySelector('[aria-expanded="true"]')?.setAttribute("aria-expanded", "false");
          row.setAttribute("aria-expanded", "true");
          renderRows(childPopup, submenuItems, state);
          const rowRect = row.getBoundingClientRect();
            const menuAnchor = refs.root.querySelector(".menu-item.active");
            const menuAnchorTop = menuAnchor?.getBoundingClientRect().top ?? rowRect.top;
            const availableHeight = isMenuDockedBottom()
              ? menuAnchorTop - 8
              : window.innerHeight - 8;
            childPopup.style.maxHeight = `${Math.max(0, Math.floor(availableHeight))}px`;
          const rtl = document.documentElement.dir === "rtl";
          childPopup.style.left = `${Math.round(rowRect.right - 2)}px`;
          childPopup.style.top = `${Math.round(rowRect.top)}px`;
          childPopup.classList.remove("hidden");

          let subRect = childPopup.getBoundingClientRect();
          if (isMenuDockedBottom()) {
            childPopup.style.top = `${Math.round(rowRect.bottom - subRect.height)}px`;
            subRect = childPopup.getBoundingClientRect();
          }

          if (rtl) {
            const preferredLeft = Math.round(rowRect.left - subRect.width + 2);
            if (preferredLeft >= 4) {
              childPopup.style.left = `${preferredLeft}px`;
              subRect = childPopup.getBoundingClientRect();
            } else if (subRect.right > window.innerWidth - 4) {
              childPopup.style.left = "4px";
              subRect = childPopup.getBoundingClientRect();
            }
          } else if (subRect.right > window.innerWidth - 4) {
            childPopup.style.left = `${Math.max(4, Math.round(rowRect.left - subRect.width + 2))}px`;
            subRect = childPopup.getBoundingClientRect();
          }
          if (subRect.left < 4) {
            childPopup.style.left = "4px";
            subRect = childPopup.getBoundingClientRect();
          }
          if (subRect.bottom > window.innerHeight - 4) {
            childPopup.style.top = `${Math.max(4, Math.round(window.innerHeight - subRect.height - 4))}px`;
            subRect = childPopup.getBoundingClientRect();
          }
          if (subRect.top < 4) {
            childPopup.style.top = "4px";
          }
        };

        if (opensSubmenuOnHover()) row.addEventListener("mouseenter", openSubmenu);
        row.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          openSubmenu();
          if (event.detail === 0) childPopup.querySelector(".menu-row:not(:disabled)")?.focus();
        });
        row.addEventListener("keydown", (event) => {
          const openKey = document.documentElement.dir === "rtl" ? "ArrowLeft" : "ArrowRight";
          if (event.key !== openKey) return;
          event.preventDefault();
          openSubmenu();
          childPopup.querySelector(".menu-row:not(:disabled)")?.focus();
        });
      } else {
        if (opensSubmenuOnHover()) {
          if (!inSubmenu) row.addEventListener("mouseenter", hideSubmenu);
          else if (target === submenuPopup) row.addEventListener("mouseenter", hideDeepSubmenu);
        }
        row.addEventListener("click", () => run(item.command));
      }

      target.appendChild(row);
    });
  }

  function open(menuName, anchor) {
    const menuMap = definitions();
    const items = menuMap[menuName];
    if (!items) return;

    window.WebMarsFileManager?.closeContextMenu?.();
    hideSubmenu();
    const state = getState();
    renderRows(popup, items, state);

    const rect = anchor.getBoundingClientRect();
    const availableHeight = isMenuDockedBottom()
      ? rect.top - 8
      : window.innerHeight - rect.bottom - 8;
    popup.style.maxHeight = `${Math.max(0, Math.floor(availableHeight))}px`;
    popup.style.left = `${Math.round(rect.left)}px`;
    popup.style.top = `${Math.round(rect.bottom + 2)}px`;
    popup.classList.remove("hidden");

    let popupRect = popup.getBoundingClientRect();
    if (isMenuDockedBottom()) {
      popup.style.top = `${Math.max(4, Math.round(rect.top - popupRect.height - 2))}px`;
      popupRect = popup.getBoundingClientRect();
    }
    if (popupRect.right > window.innerWidth - 4) {
      popup.style.left = `${Math.max(4, Math.round(window.innerWidth - popupRect.width - 4))}px`;
      popupRect = popup.getBoundingClientRect();
    }
    if (popupRect.left < 4) {
      popup.style.left = "4px";
      popupRect = popup.getBoundingClientRect();
    }
    if (popupRect.bottom > window.innerHeight - 4) {
      popup.style.top = `${Math.max(4, Math.round(window.innerHeight - popupRect.height - 4))}px`;
      popupRect = popup.getBoundingClientRect();
    }
    if (popupRect.top < 4) {
      popup.style.top = "4px";
    }

    refs.root.querySelectorAll(".menu-item").forEach((button) => {
      button.classList.toggle("active", button === anchor);
      button.setAttribute("aria-expanded", String(button === anchor));
    });

    activeMenu = menuName;
  }

  popup.addEventListener("mouseleave", (event) => {
    const related = event.relatedTarget;
    if (related instanceof Node && (submenuPopup.contains(related) || submenuPopupLevel2.contains(related))) return;
    hideSubmenu();
  });

  submenuPopup.addEventListener("mouseleave", (event) => {
    const related = event.relatedTarget;
    if (related instanceof Node && (popup.contains(related) || submenuPopupLevel2.contains(related))) return;
    hideSubmenu();
  });

  submenuPopupLevel2.addEventListener("mouseleave", (event) => {
    const related = event.relatedTarget;
    if (related instanceof Node && submenuPopup.contains(related)) return;
    hideDeepSubmenu();
  });

  const menuItems = [...refs.root.querySelectorAll(".menu-item")];
  const setRovingMenuItem = (target) => {
    menuItems.forEach((item) => { item.tabIndex = item === target ? 0 : -1; });
  };
  if (menuItems.length) setRovingMenuItem(menuItems[0]);

  const switchToAdjacentMenu = (currentButton, delta, openMenu) => {
    const idx = menuItems.indexOf(currentButton);
    if (idx < 0 || !menuItems.length) return;
    const nextButton = menuItems[(idx + delta + menuItems.length) % menuItems.length];
    if (!(nextButton instanceof HTMLElement)) return;
    setRovingMenuItem(nextButton);
    nextButton.focus({ preventScroll: true });
    if (openMenu) open(nextButton.dataset.menu || nextButton.textContent.trim(), nextButton);
  };

  menuItems.forEach((button) => {
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.addEventListener("focus", () => setRovingMenuItem(button));
    button.addEventListener("pointerenter", () => {
      if (!activeMenu || !opensSubmenuOnHover()) return;
      const menuName = button.dataset.menu || button.textContent.trim();
      if (menuName === activeMenu) return;
      setRovingMenuItem(button);
      open(menuName, button);
    });
    button.addEventListener("click", (event) => {
      const menuName = button.dataset.menu || button.textContent.trim();
      if (menuName === activeMenu) {
        hide();
        return;
      }
      setRovingMenuItem(button);
      open(menuName, button);
      if (event.detail === 0) popup.querySelector(".menu-row:not(:disabled)")?.focus();
    });
    button.addEventListener("keydown", (event) => {
      const rtl = document.documentElement.dir === "rtl";
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const delta = (event.key === "ArrowRight" ? 1 : -1) * (rtl ? -1 : 1);
        switchToAdjacentMenu(button, delta, activeMenu !== null);
        return;
      }
      if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const target = event.key === "Home" ? menuItems[0] : menuItems[menuItems.length - 1];
        if (target) {
          setRovingMenuItem(target);
          target.focus({ preventScroll: true });
          if (activeMenu !== null) open(target.dataset.menu || target.textContent.trim(), target);
        }
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        button.click();
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      setRovingMenuItem(button);
      open(button.dataset.menu || button.textContent.trim(), button);
      const rows = popup.querySelectorAll(".menu-row:not(:disabled)");
      rows[event.key === "ArrowDown" ? 0 : rows.length - 1]?.focus();
    });
  });

  for (const menu of [popup, submenuPopup, submenuPopupLevel2]) {
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        event.preventDefault();
        const anchor = refs.root.querySelector(".menu-item.active");
        hide();
        if (!(anchor instanceof HTMLElement)) return;
        const direction = event.shiftKey ? -1 : 1;
        const visibleMenuItems = menuItems.filter((item) => (
          item instanceof HTMLElement
          && !item.matches(":disabled,[hidden]")
          && item.getClientRects().length > 0
        ));
        const menuIdx = visibleMenuItems.indexOf(anchor);
        if (menuIdx >= 0 && menuIdx + direction >= 0 && menuIdx + direction < visibleMenuItems.length) {
          const adjacentMenu = visibleMenuItems[menuIdx + direction];
          setRovingMenuItem(adjacentMenu);
          adjacentMenu.focus({ preventScroll: true });
          return;
        }
        const focusableSelector = 'a[href],area[href],button,input:not([type="hidden"]),select,textarea,iframe,[tabindex]';
        const focusable = Array.from(document.querySelectorAll(focusableSelector)).filter((element) => (
          element instanceof HTMLElement
          && element.tabIndex >= 0
          && !element.matches(":disabled,[hidden]")
          && !element.closest(".menu-popup,[inert],[aria-hidden=\"true\"]")
          && element.getClientRects().length > 0
        ));
        const anchorIndex = focusable.indexOf(anchor);
        if (anchorIndex < 0 || !focusable.length) return;
        const nextIndex = (anchorIndex + direction + focusable.length) % focusable.length;
        focusable[nextIndex]?.focus({ preventScroll: true });
        return;
      }
      const rows = [...menu.querySelectorAll(".menu-row:not(:disabled)")];
      const current = rows.indexOf(document.activeElement);
      if (current < 0) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        rows[current].click();
        return;
      }
      let next;
      if (event.key === "ArrowDown") next = (current + 1) % rows.length;
      if (event.key === "ArrowUp") next = (current + rows.length - 1) % rows.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = rows.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        if (menu === popup) hideSubmenu();
        else if (menu === submenuPopup) hideDeepSubmenu();
        rows[next].focus();
      } else if (event.key === (document.documentElement.dir === "rtl" ? "ArrowRight" : "ArrowLeft") && menu !== popup) {
        event.preventDefault();
        const parent = menu === submenuPopupLevel2 ? submenuPopup : popup;
        const anchor = parent.querySelector('[aria-expanded="true"]');
        if (menu === submenuPopupLevel2) hideDeepSubmenu();
        else hideSubmenu();
        anchor?.focus();
      } else if (menu === popup && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const rtl = document.documentElement.dir === "rtl";
        const isNext = event.key === (rtl ? "ArrowLeft" : "ArrowRight");
        const activeRow = rows[current];
        if (isNext && activeRow?.classList.contains("has-submenu")) {
          event.preventDefault();
          activeRow.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
          submenuPopup.querySelector(".menu-row:not(:disabled)")?.focus();
          return;
        }
        const anchor = refs.root.querySelector(".menu-item.active");
        if (anchor instanceof HTMLElement) {
          event.preventDefault();
          switchToAdjacentMenu(anchor, isNext ? 1 : -1, true);
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        if (menu === submenuPopupLevel2) {
          const anchor = submenuPopup.querySelector('[aria-expanded="true"]');
          hideDeepSubmenu();
          anchor?.focus();
          return;
        }
        if (menu === submenuPopup) {
          const anchor = popup.querySelector('[aria-expanded="true"]');
          hideSubmenu();
          anchor?.focus();
          return;
        }
        const anchor = refs.root.querySelector(".menu-item.active");
        hide();
        anchor?.focus();
      }
    });
  }

  // Swing exposes File/Edit/Run/Settings/Help mnemonics through Alt+letter.
  // Browsers may reserve some of these combinations, but registering them on
  // the page gives the same behaviour whenever the key event reaches us.
  const menuAccessKeys = { file: "f", edit: "e", run: "r", settings: "s", help: "h" };
  refs.root.querySelectorAll(".menu-item").forEach((button) => {
    const key = menuAccessKeys[String(button.dataset.menu || "").toLowerCase()];
    if (key) button.setAttribute("accesskey", key);
  });
  window.addEventListener("keydown", (event) => {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const key = String(event.key || "").toLowerCase();
    const menuName = Object.entries(menuAccessKeys).find(([, value]) => value === key)?.[0];
    if (!menuName) return;
    const button = refs.root.querySelector(`.menu-item[data-menu="${menuName[0].toUpperCase()}${menuName.slice(1)}"]`);
    if (!(button instanceof HTMLElement)) return;
    event.preventDefault();
    button.click();
  });

  document.addEventListener("pointerdown", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest(".menu-item") || target.closest(".menu-popup")) return;
    hide();
  }, true);

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest(".menu-item") || target.closest(".menu-popup")) return;
    hide();
  });

  window.addEventListener("blur", hide);
  window.addEventListener("resize", hide);

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.defaultPrevented) hide();
  });

  return { hide };
}





















































((rootScope) => {
  const registry = rootScope.WebMarsModules || (rootScope.WebMarsModules = {});
  if (registry.fileKinds) return;

  const C_SOURCE_EXTENSIONS = Object.freeze([".c", ".c0"]);
  const C_HEADER_EXTENSIONS = Object.freeze([".h", ".h0"]);
  const ASM_SOURCE_EXTENSIONS = Object.freeze([".s", ".asm", ".mips"]);
  const OPENABLE_TEXT_EXTENSIONS = Object.freeze([".txt"]);
  const cSourceSet = new Set(C_SOURCE_EXTENSIONS);
  const cHeaderSet = new Set(C_HEADER_EXTENSIONS);
  const asmSourceSet = new Set(ASM_SOURCE_EXTENSIONS);
  const openableTextSet = new Set(OPENABLE_TEXT_EXTENSIONS);

  function getPathExtension(fileName = "") {
    const normalized = String(fileName || "").trim().toLowerCase().replace(/\\/g, "/");
    const slashIndex = normalized.lastIndexOf("/");
    const baseName = slashIndex >= 0 ? normalized.slice(slashIndex + 1) : normalized;
    const dotIndex = baseName.lastIndexOf(".");
    if (dotIndex <= 0) return "";
    return baseName.slice(dotIndex);
  }

  function classifyFileName(fileName = "") {
    const extension = getPathExtension(fileName);
    const isCSource = cSourceSet.has(extension);
    const isCHeader = cHeaderSet.has(extension);
    const isCFamily = isCSource || isCHeader;
    const isAssemblySource = asmSourceSet.has(extension);
    const isOpenableText = openableTextSet.has(extension);
    return {
      extension,
      family: isAssemblySource ? "asm" : (isCFamily ? "c" : (isOpenableText ? "text" : "unknown")),
      isCSource,
      isCHeader,
      isCFamily,
      isAssemblySource,
      isOpenableText,
      isSupportedProjectFile: isAssemblySource || isCFamily || isOpenableText
    };
  }

  registry.fileKinds = Object.freeze({
    cSourceExtensions: C_SOURCE_EXTENSIONS,
    cHeaderExtensions: C_HEADER_EXTENSIONS,
    asmSourceExtensions: ASM_SOURCE_EXTENSIONS,
    openableTextExtensions: OPENABLE_TEXT_EXTENSIONS,
    getPathExtension,
    classifyFileName,
    isCSourceFile(fileName = "") {
      return classifyFileName(fileName).isCSource;
    },
    isCFamilyFile(fileName = "") {
      return classifyFileName(fileName).isCFamily;
    },
    isAssemblySourceFile(fileName = "") {
      return classifyFileName(fileName).isAssemblySource;
    }
  });
})(typeof window !== "undefined" ? window : globalThis);

const MAX_LOCAL_LAYOUT_JSON_CHARS = 64 * 1024;
const MAX_LOCAL_PREFERENCES_JSON_CHARS = 32 * 1024;
const MAX_SAVED_LAYOUT_WINDOWS = 256;

function parseBoundedStorageJson(raw, maximumCharacters) {
  if (typeof raw !== "string" || raw.length > maximumCharacters) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function tabController(root, buttonSelector, panelSelector) {
  const buttons = [...root.querySelectorAll(buttonSelector)];
  const panels = [...root.querySelectorAll(panelSelector)];
  const activate = (panelId) => {
    buttons.forEach((button) => button.classList.toggle("active", button.dataset.panel === panelId));
    panels.forEach((panel) => panel.classList.toggle("active", panel.id === panelId));
  };
  buttons.forEach((button) => button.addEventListener("click", () => activate(button.dataset.panel)));
  return {
    activate,
    getActivePanel() {
      return panels.find((panel) => panel.classList.contains("active"))?.id || null;
    }
  };
}

function renderLayout(root) {
  root.innerHTML = `
    <div class="shell">
      <nav id="mobile-mode-bar" class="mobile-modes panel" role="tablist" aria-label="Toolbars">
        <button class="mobile-mode-btn" type="button" data-mode="menu">Menu</button>
        <button class="mobile-mode-btn active" type="button" data-mode="run">Control</button>
        <button class="mobile-mode-btn" type="button" data-mode="speed">Run speed</button>
        <button class="mobile-mode-btn" type="button" data-mode="view">View</button>
      </nav>

      <nav class="menu-bar panel" role="menubar" aria-label="Application menu">
        <button class="menu-item" type="button" role="menuitem" data-menu="File">File</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Online">Online</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Edit">Edit</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="View">View</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Run">Run</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Settings">Settings</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Tools">Tools</button>
        <button class="menu-item" type="button" role="menuitem" data-menu="Help">Help</button>
      </nav>

      <section class="toolbar panel" role="toolbar" focusgroup="toolbar wrap" aria-label="Main toolbar">
        <div class="toolbar-group toolbar-file-group">
          <button class="tool-btn" id="btn-new" type="button" title="New (Ctrl+N)">New</button>
          <button class="tool-btn" id="btn-open" type="button" title="Open (Ctrl+O)">Open</button>
          <button class="tool-btn" id="btn-save" type="button" title="Save (Ctrl+S)">Save</button>
          <button class="tool-btn" id="btn-undo" type="button" title="Undo (Ctrl+Z)">Undo</button>
          <button class="tool-btn" id="btn-redo" type="button" title="Redo (Ctrl+Y)">Redo</button>
        </div>

        <div class="toolbar-group toolbar-run-group">
          <button class="tool-btn" id="btn-compile-c0" type="button" title="Compile (F4)">Compile</button>
          <button class="tool-btn" id="btn-assemble" type="button" title="Assemble (F3)">Assemble</button>
          <button class="tool-btn primary" id="btn-go" type="button" title="Go (F5)">Go</button>
          <button class="tool-btn" id="btn-step" type="button" title="Step (F7)">Step</button>
          <button class="tool-btn" id="btn-backstep" type="button" title="Backstep (F8)">Backstep</button>
          <button class="tool-btn" id="btn-reset" type="button" title="Reset (F12)">Reset</button>
          <button class="tool-btn" id="btn-pause" type="button" title="Pause (F9)">Pause</button>
          <button class="tool-btn" id="btn-stop" type="button" title="Stop (F11)">Stop</button>
          <span id="assembly-status" class="tag warn">not assembled</span>
        </div>

        <div class="toolbar-group toolbar-speed-group">
          <label id="run-speed-label" class="run-speed-label" for="run-speed-slider">Run speed at max (no interaction)</label>
          <div class="run-speed-slider-wrap">
            <input id="run-speed-slider" type="range" min="0" max="40" step="1" value="40" />
            <div class="run-speed-ruler" aria-hidden="true"></div>
          </div>
          <select id="run-speed-select-mobile" class="run-speed-select-mobile" aria-label="Run speed preset">
            <option value="5">speed: 0.5 instr/sec</option>
            <option value="6">speed: 1 instr/sec</option>
            <option value="7">speed: 2 instr/sec</option>
            <option value="10">speed: 5 instr/sec</option>
            <option value="15">speed: 10 instr/sec</option>
            <option value="25">speed: 20 instr/sec</option>
            <option value="40">speed: no interaction</option>
          </select>
        </div>

        <div class="toolbar-group toolbar-benchmark-group benchmark-panel-hidden">
          <div id="benchmark-status" class="benchmark-status" role="status" aria-live="off" aria-label="Local performance benchmarks">
            <button id="benchmark-open-htop" class="benchmark-title benchmark-htop-btn" type="button" title="Open HTOP">HTOP</button>
            <span class="benchmark-meter" aria-hidden="true">
              <span id="benchmark-bar-vm" class="benchmark-seg benchmark-seg-vm"></span>
              <span id="benchmark-bar-tools" class="benchmark-seg benchmark-seg-tools"></span>
              <span id="benchmark-bar-ui" class="benchmark-seg benchmark-seg-ui"></span>
              <span id="benchmark-bar-other" class="benchmark-seg benchmark-seg-other"></span>
              <span id="benchmark-bar-long" class="benchmark-seg benchmark-seg-long"></span>
            </span>
            <span id="benchmark-cpu" class="benchmark-value benchmark-cpu">JS: —</span>
            <span id="benchmark-mips" class="benchmark-value benchmark-mips">0 i/s</span>
            <span id="benchmark-io" class="benchmark-value benchmark-io">R:0 W:0</span>
            <span id="benchmark-fps" class="benchmark-value benchmark-fps">— fps</span>
            <span id="benchmark-compile" class="benchmark-value benchmark-extra">Compile: —</span>
            <span id="benchmark-assemble" class="benchmark-value benchmark-extra">Assemble: —</span>
            <span id="benchmark-run" class="benchmark-value benchmark-extra">Run: —</span>
          </div>
        </div>
      </section>

      <nav id="mobile-panel-tabs" class="panel-tabs panel" role="tablist" aria-label="Panels"></nav>

      <section id="mars-desktop" class="desktop panel">
        <section class="desktop-window" id="window-main" style="left:0px; top:0px; width:75%; height:75%;">
          <div class="window-titlebar"><span class="window-title">Main</span><div class="window-controls"><button class="win-btn" data-win-action="min" type="button">_</button><button class="win-btn" data-win-action="max" type="button">[]</button></div></div>
          <div class="window-content main-window-content">
            <div class="mode-tabs">
              <button class="mode-tab-btn" id="mode-project" type="button">Project</button>
              <button class="mode-tab-btn active" id="mode-editor" type="button">Editor</button>
              <button class="mode-tab-btn" id="mode-execute" type="button">Execute</button>
            </div>

            <section id="main-panel-project" class="main-tab-panel">
              <div id="project-tree-main" class="project-tree-host"></div>
            </section>

            <section id="main-panel-editor" class="main-tab-panel active">
              <div id="editor-host" class="editor-host">
                <section id="main-editor-workspace" class="main-editor-workspace">
                  <div class="subtabs editor-file-tabs" id="editor-file-tabs"></div>
                  <div class="editor-wrap">
                    <div class="editor-surface" id="editor-surface">
                      <div class="editor-gutter" id="editor-gutter" aria-hidden="true"><pre id="editor-gutter-lines"></pre></div>
                      <div class="editor-code-wrap">
                        <pre id="editor-selection-layer" class="editor-selection-layer" aria-hidden="true"></pre>
                        <pre id="editor-highlight" class="editor-highlight" aria-hidden="true"></pre>
                        <textarea id="source-editor" aria-label="Source editor" wrap="off" spellcheck="false" inputmode="text" enterkeyhint="enter" autocomplete="off" autocapitalize="off" autocorrect="off"></textarea>
                      </div>
                    </div>
                  </div>
                  <div class="status-bar">
                    <span id="editor-lines">lines: 0</span>
                    <span id="editor-caret">Ln 1, Col 1</span>
                    <span id="runtime-pc">PC: 0x00400000</span>
                    <span id="runtime-steps">steps: 0</span>
                  </div>
                </section>
              </div>
            </section>

            <section id="main-panel-execute" class="main-tab-panel">
              <div class="execute-wrap">
                <section class="execute-subwindow execute-text-window">
                  <div class="execute-subwindow-title">Text Segment</div>
                  <div class="execute-subwindow-body">
                    <div class="execute-top">
                      <section class="segment-panel">
                        <div class="table-wrap text-table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th title="If checked, will set an execution breakpoint. Click header to disable/enable breakpoints">BP</th>
                                <th title="Text segment address of binary instruction code">Address</th>
                                <th title="32-bit binary MIPS instruction">Code</th>
                                <th title="Basic assembler instruction">Basic</th>
                                <th title="Source code line">Source</th>
                              </tr>
                            </thead>
                            <tbody id="text-segment-body"></tbody>
                          </table>
                        </div>
                      </section>
                      <section class="labels-panel">
                        <div class="panel-title">Labels</div>
                        <ul id="labels-list" class="labels-list"></ul>
                      </section>
                    </div>
                  </div>
                </section>


                <div class="execute-splitter" id="execute-splitter" title="Drag to resize Text/Data" aria-label="Resize text and data segments"></div>
                <section class="execute-subwindow execute-data-window">
                  <div class="execute-subwindow-title">
                    <span class="execute-subwindow-title-text">Data Segment</span>
                    <span class="execute-bottom-switch" id="execute-bottom-switch" role="tablist" aria-label="Bottom pane">
                      <button class="execute-bottom-btn active" type="button" data-bottom="data">Data Segment</button>
                      <button class="execute-bottom-btn" type="button" data-bottom="messages">Messages / Run I/O</button>
                    </span>
                  </div>
                  <div class="execute-subwindow-body data-subwindow-body">
                    <div class="table-wrap data-table-wrap">
                      <table class="data-segment-table">
                        <thead>
                          <tr>
                            <th title="Base address for this row of 8 words">Address</th>
                            <th id="data-col-0" title="Memory word at the row base address plus this byte offset">Value (+0)</th>
                            <th id="data-col-4" title="Memory word at the row base address plus this byte offset">Value (+4)</th>
                            <th id="data-col-8" title="Memory word at the row base address plus this byte offset">Value (+8)</th>
                            <th id="data-col-c" title="Memory word at the row base address plus this byte offset">Value (+c)</th>
                            <th id="data-col-10" title="Memory word at the row base address plus this byte offset">Value (+10)</th>
                            <th id="data-col-14" title="Memory word at the row base address plus this byte offset">Value (+14)</th>
                            <th id="data-col-18" title="Memory word at the row base address plus this byte offset">Value (+18)</th>
                            <th id="data-col-1c" title="Memory word at the row base address plus this byte offset">Value (+1c)</th>
                          </tr>
                        </thead>
                        <tbody id="data-segment-body"></tbody>
                      </table>
                    </div>
                    <div class="data-nav">
                      <button class="tool-btn" id="data-nav-prev" type="button" title="View next lower address range" aria-label="Previous address range">&lt;</button>
                      <button class="tool-btn" id="data-nav-next" type="button" title="View next higher address range" aria-label="Next address range">&gt;</button>
                      <select id="data-base-select" title="Select memory segment base address to view" aria-label="Data segment base address">
                        <option value="data">0x10010000 (.data)</option>
                        <option value="extern">0x10000000 (.extern)</option>
                        <option value="heap">0x10040000 (heap)</option>
                        <option value="gp">current $gp</option>
                        <option value="sp">current $sp</option>
                        <option value="text">0x00400000 (.text)</option>
                        <option value="kdata">0x90000000 (.kdata)</option>
                        <option value="mmio">0xffff0000 (MMIO)</option>
                      </select>
                      <label id="data-hex-addresses-label" title="Display data segment addresses in hexadecimal"><input id="data-hex-addresses" type="checkbox" checked> Hexadecimal Addresses</label>
                      <label id="data-hex-values-label" title="Display data segment values in hexadecimal"><input id="data-hex-values" type="checkbox" checked> Hexadecimal Values</label>
                      <label title="Interpret word bytes as ASCII characters"><input id="data-ascii" type="checkbox"> ASCII</label>
                    </div>
                  </div>
                </section>
              </div>
            </section>
          </div>
        </section>

        <section class="desktop-window" id="window-messages" style="left:0px; top:75%; width:75%; height:25%;">
          <div class="window-titlebar"><span class="window-title">Messages / Run I/O</span><div class="window-controls"><button class="win-btn" data-win-action="min" type="button">_</button><button class="win-btn" data-win-action="max" type="button">[]</button></div></div>
          <div class="window-content messages-pane">
            <div class="subtabs">
              <button class="subtab-btn active" type="button" data-panel="panel-mars-messages">Mars Messages</button>
              <button class="subtab-btn" id="messages-run-io-tab" type="button" data-panel="panel-run-io">Run I/O</button>
            </div>
            <div id="panel-mars-messages" class="subtab-panel active messages-subtab-panel">
              <div class="messages-tab-shell">
                <div class="messages-tab-actions">
                  <button class="tool-btn messages-clear-btn" id="messages-clear-mars" type="button" title="Clear the Mars Messages area">Clear</button>
                </div>
                <textarea id="mars-messages" class="message-body mars" aria-label="Mars messages" title="Click an error or warning line to jump to it in the editor." readonly spellcheck="false" wrap="off"></textarea>
              </div>
            </div>
            <div id="panel-run-io" class="subtab-panel messages-subtab-panel">
              <div class="messages-tab-shell">
                <div class="messages-tab-actions">
                  <button class="tool-btn messages-clear-btn" id="messages-clear-run" type="button" title="Clear the Run I/O area">Clear</button>
                </div>
                <div class="run-io-body">
                  <textarea id="run-messages" class="message-body run" aria-labelledby="messages-run-io-tab" readonly spellcheck="false" wrap="off"></textarea>
                  <div class="run-io-input-bar">
                    <input id="run-input-field" class="run-io-input" type="text" inputmode="text" enterkeyhint="send" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type input for syscall and press Enter">
                    <button id="run-input-send" class="tool-btn" type="button">Send</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="desktop-window" id="window-registers" style="left:75%; top:0px; width:25%; height:100%;">
          <div class="window-titlebar"><span class="window-title">Registers</span><div class="window-controls"><button class="win-btn" data-win-action="min" type="button">_</button><button class="win-btn" data-win-action="max" type="button">[]</button></div></div>
          <div class="window-content registers-pane">
            <div class="subtabs">
              <button class="subtab-btn active" type="button" data-panel="panel-registers">Registers</button>
              <button class="subtab-btn" type="button" data-panel="panel-coprocessor1">Coproc 1</button>
              <button class="subtab-btn" type="button" data-panel="panel-coprocessor0">Coproc 0</button>
            </div>
            <div id="panel-registers" class="subtab-panel active">
              <div class="register-body">
                <table>
                  <thead><tr><th title="Each register has a tool tip describing its usage convention">Name</th><th title="Corresponding register number">Number</th><th title="Current 32 bit value (hexadecimal)">Hex</th><th title="Current 32 bit value (decimal)">Dec</th></tr></thead>
                  <tbody id="registers-body"></tbody>
                </table>
              </div>
            </div>
            <div id="panel-coprocessor1" class="subtab-panel"><div class="register-body"><table><thead><tr><th>Name</th><th>Float</th><th>Double</th></tr></thead><tbody id="cop1-body"></tbody></table><div class="cop-flags" id="cop1-flags"></div></div></div>
            <div id="panel-coprocessor0" class="subtab-panel"><div class="register-body"><table><thead><tr><th>Name</th><th>Number</th><th>Value</th></tr></thead><tbody id="cop0-body"></tbody></table></div></div>
          </div>
        </section>

        <section class="desktop-window tool-window window-hidden" id="window-project" style="left:90px; top:80px; width:320px; height:420px;">
          <div class="window-titlebar">
            <span class="window-title">Project</span>
            <div class="window-controls">
              <button class="win-btn" data-win-action="min" type="button">_</button>
              <button class="win-btn" data-win-action="max" type="button">[]</button>
              <button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>
            </div>
          </div>
          <div class="window-content project-tree-host" id="project-tree"></div>
        </section>

        <section class="desktop-window tool-window window-hidden" id="window-mini-c" style="left:170px; top:95px; width:760px; height:520px;">
          <div class="window-titlebar">
            <span class="window-title">Mini-C Compiler</span>
            <div class="window-controls">
              <button class="win-btn" data-win-action="min" type="button">_</button>
              <button class="win-btn" data-win-action="max" type="button">[]</button>
              <button class="win-btn win-btn-close" data-win-action="close" type="button">x</button>
            </div>
          </div>
          <div class="window-content mini-c-pane">
            <div class="subtabs">
              <button class="subtab-btn active" id="mini-c-log-tab" type="button" data-panel="panel-mini-c-log">Compiler Log</button>
              <button class="subtab-btn" id="mini-c-asm-tab" type="button" data-panel="panel-mini-c-asm">Generated MIPS</button>
            </div>
            <div id="panel-mini-c-log" class="subtab-panel active mini-c-subtab-panel">
              <textarea id="mini-c-log" class="mini-c-textarea" aria-labelledby="mini-c-log-tab" readonly spellcheck="false" wrap="off"></textarea>
            </div>
            <div id="panel-mini-c-asm" class="subtab-panel mini-c-subtab-panel">
              <textarea id="mini-c-asm" class="mini-c-textarea" aria-labelledby="mini-c-asm-tab" readonly spellcheck="false" wrap="off"></textarea>
            </div>
            <div class="mini-c-actions">
              <label class="mini-c-option"><input id="mini-c-dont-show-again" type="checkbox"> Don't show again</label>
              <button class="tool-btn" id="mini-c-open-asm" type="button">Open ASM as new file</button>
              <button class="tool-btn" id="mini-c-copy-asm" type="button">Copy ASM</button>
              <button class="tool-btn" id="mini-c-clear" type="button">Clear</button>
            </div>
          </div>
        </section>
      </section>
      <span id="ui-action-status" class="ui-action-status" role="status" aria-live="polite" aria-atomic="true"></span>
    </div>`;
  const refreshStaticTranslations = translateStaticTree(root);
  const toolbarEl = root.querySelector(".toolbar");
  const toolbarGroups = [
    [toolbarEl?.querySelector(".toolbar-file-group"), "File and edit actions"],
    [toolbarEl?.querySelector(".toolbar-run-group"), "Assembly and execution controls"],
    [toolbarEl?.querySelector(".toolbar-speed-group"), "Run speed"]
  ];
  const syncToolbarGroupLabels = () => {
    toolbarGroups.forEach(([group, label]) => {
      if (!group) return;
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", translateText(label));
    });
    toolbarEl?.querySelector(".toolbar-speed-group")?.setAttribute("focusgroup", "none");
  };
  syncToolbarGroupLabels();
  const refreshTranslations = () => {
    refreshStaticTranslations();
    syncToolbarGroupLabels();
  };

  const refs = {
    root,
    refreshTranslations,
    tabs: {
      messages: tabController(root, "#window-messages .subtab-btn", "#window-messages .subtab-panel"),
      registers: tabController(root, "#window-registers .subtab-btn", "#window-registers .subtab-panel"),
      miniC: tabController(root, "#window-mini-c .subtab-btn", "#window-mini-c .subtab-panel")
    },
    mode: {
      project: root.querySelector("#mode-project"),
      editor: root.querySelector("#mode-editor"),
      execute: root.querySelector("#mode-execute"),
      panelProject: root.querySelector("#main-panel-project"),
      panelEditor: root.querySelector("#main-panel-editor"),
      panelExecute: root.querySelector("#main-panel-execute"),
      editorWorkspace: root.querySelector("#main-editor-workspace"),
      hostEditor: root.querySelector("#editor-host")
    },
    windows: {
      desktop: root.querySelector("#mars-desktop"),
      panelTabs: root.querySelector("#mobile-panel-tabs"),
      modeBar: root.querySelector("#mobile-mode-bar"),
      main: root.querySelector("#window-main"),
      editor: root.querySelector("#window-main"),
      text: root.querySelector("#window-main"),
      data: root.querySelector("#window-main"),
      messages: root.querySelector("#window-messages"),
      registers: root.querySelector("#window-registers"),
      project: root.querySelector("#window-project"),
      miniC: root.querySelector("#window-mini-c")
    },
    buttons: {
      newFile: root.querySelector("#btn-new"),
      open: root.querySelector("#btn-open"),
      save: root.querySelector("#btn-save"),
      undo: root.querySelector("#btn-undo"),
      redo: root.querySelector("#btn-redo"),
      assemble: root.querySelector("#btn-assemble"),
      compileC0: root.querySelector("#btn-compile-c0"),
      go: root.querySelector("#btn-go"),
      step: root.querySelector("#btn-step"),
      backstep: root.querySelector("#btn-backstep"),
      reset: root.querySelector("#btn-reset"),
      pause: root.querySelector("#btn-pause"),
      stop: root.querySelector("#btn-stop")
    },
    editor: root.querySelector("#source-editor"),
    editorSurface: root.querySelector("#editor-surface"),
    editorSelectionLayer: root.querySelector("#editor-selection-layer"),
    editorHighlight: root.querySelector("#editor-highlight"),
    editorGutter: root.querySelector("#editor-gutter"),
    editorGutterLines: root.querySelector("#editor-gutter-lines"),
    editorTabs: root.querySelector("#editor-file-tabs"),
    status: {
      assemblyTag: root.querySelector("#assembly-status"),
      actionStatus: root.querySelector("#ui-action-status"),
      lines: root.querySelector("#editor-lines"),
      caret: root.querySelector("#editor-caret"),
      runtimePc: root.querySelector("#runtime-pc"),
      runtimeSteps: root.querySelector("#runtime-steps")
    },
    controls: {
      runSpeedLabel: root.querySelector("#run-speed-label"),
      runSpeedSlider: root.querySelector("#run-speed-slider"),
      runSpeedSelectMobile: root.querySelector("#run-speed-select-mobile")
    },
    benchmarks: {
      group: root.querySelector(".toolbar-benchmark-group"),
      root: root.querySelector("#benchmark-status"),
      openHtop: root.querySelector("#benchmark-open-htop"),
      barVm: root.querySelector("#benchmark-bar-vm"),
      barTools: root.querySelector("#benchmark-bar-tools"),
      barUi: root.querySelector("#benchmark-bar-ui"),
      barOther: root.querySelector("#benchmark-bar-other"),
      barLong: root.querySelector("#benchmark-bar-long"),
      compile: root.querySelector("#benchmark-compile"),
      assemble: root.querySelector("#benchmark-assemble"),
      run: root.querySelector("#benchmark-run"),
      cpu: root.querySelector("#benchmark-cpu"),
      mips: root.querySelector("#benchmark-mips"),
      io: root.querySelector("#benchmark-io"),
      fps: root.querySelector("#benchmark-fps")
    },
    execute: {
      textBody: root.querySelector("#text-segment-body"),
      labelsList: root.querySelector("#labels-list"),
      dataBody: root.querySelector("#data-segment-body"),
      splitter: root.querySelector("#execute-splitter"),
      dataNavPrev: root.querySelector("#data-nav-prev"),
      dataNavNext: root.querySelector("#data-nav-next"),
      dataBaseSelect: root.querySelector("#data-base-select"),
      dataHeaders: [
        root.querySelector("#data-col-0"),
        root.querySelector("#data-col-4"),
        root.querySelector("#data-col-8"),
        root.querySelector("#data-col-c"),
        root.querySelector("#data-col-10"),
        root.querySelector("#data-col-14"),
        root.querySelector("#data-col-18"),
        root.querySelector("#data-col-1c")
      ],
      dataHexAddressesLabel: root.querySelector("#data-hex-addresses-label"),
      dataHexAddresses: root.querySelector("#data-hex-addresses"),
      dataHexValuesLabel: root.querySelector("#data-hex-values-label"),
      dataHexValues: root.querySelector("#data-hex-values"),
      dataAscii: root.querySelector("#data-ascii")
    },
    messages: {
      mars: root.querySelector("#mars-messages"),
      run: root.querySelector("#run-messages"),
      runInput: root.querySelector("#run-input-field"),
      runSend: root.querySelector("#run-input-send"),
      clearMars: root.querySelector("#messages-clear-mars"),
      clearRun: root.querySelector("#messages-clear-run")
    },
    miniC: {
      log: root.querySelector("#mini-c-log"),
      asm: root.querySelector("#mini-c-asm"),
      dontShowAgain: root.querySelector("#mini-c-dont-show-again"),
      openAsm: root.querySelector("#mini-c-open-asm"),
      copyAsm: root.querySelector("#mini-c-copy-asm"),
      clear: root.querySelector("#mini-c-clear"),
      close: root.querySelector("#window-mini-c [data-win-action=\"close\"]")
    },
    project: {
      mainTree: root.querySelector("#project-tree-main"),
      toolTree: root.querySelector("#project-tree")
    },
    registers: {
      body: root.querySelector("#registers-body"),
      cop1Body: root.querySelector("#cop1-body"),
      cop0Body: root.querySelector("#cop0-body"),
      cop1Flags: root.querySelector("#cop1-flags")
    }
  };

  return refs;
}

function getLayoutConfig() {
  const root = typeof window !== "undefined" ? window : globalThis;
  const config = (root && typeof root.WebMarsLayoutConfig === "object")
    ? root.WebMarsLayoutConfig
    : {};
  const stackedBreakpointPx = Number(config.STACKED_BREAKPOINT_PX) > 0
    ? Number(config.STACKED_BREAKPOINT_PX)
    : 800;
  const compactBreakpointPx = Number(config.COMPACT_BREAKPOINT_PX) > 0
    ? Number(config.COMPACT_BREAKPOINT_PX)
    : 500;
  return {
    stackedBreakpointPx,
    compactBreakpointPx
  };
}

function createWindowManager(refs) {
  const desktop = refs.windows.desktop;
  const windows = new Map();
  let lastFocusedElement = null;
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest(".dialog-window")) return;
    lastFocusedElement = target;
  }, true);
  const layoutConfig = getLayoutConfig();
  const WINDOW_Z_BASE = 80;
  const WINDOW_Z_MAX = 1900;
  const DIALOG_Z_BASE = 2000;
  const DIALOG_Z_MAX = 2200;
  const SNAP_DISTANCE_PX = 8;
  const LINKED_EDGE_TOLERANCE_PX = 6;
  const MOVE_SNAP_MIN_SPAN_PX = 24;
  const EDGE_TOUCH_TOLERANCE_PX = 1.5;
  const SHARED_SPLITTER_THICKNESS_PX = 8;
  const SHARED_SPLITTER_MIN_SPAN_PX = 48;
  const STACKED_MINIMIZED_HEIGHT_PX = 24;
  const TOOL_DESKTOP_MAX_WIDTH_RATIO = 0.66;
  const TOOL_DESKTOP_ABSOLUTE_MAX_WIDTH_PX = 860;
  const HELP_DESKTOP_MAX_WIDTH_RATIO = 0.82;
  const HELP_DESKTOP_ABSOLUTE_MAX_WIDTH_PX = 1040;
  const DESKTOP_LAYOUT_HISTORY_LIMIT = 4;
  const DESKTOP_LAYOUT_STORAGE_KEY = "mars45-window-layout-history-v1";
  const SAVED_LAYOUT_STORAGE_KEY = "mars45-window-layout-saved-v1";
  const STACK_BREAKPOINT_PX = layoutConfig.stackedBreakpointPx;
  const COMPACT_BREAKPOINT_PX = layoutConfig.compactBreakpointPx;
  // Fixed left-to-right order of the mobile panel tabs; tools follow after.
  const MOBILE_PANEL_ORDER = ["window-main", "window-messages", "window-registers"];
  // Glyphs stand in for the panel names on mobile, where a readable label costs
  // more width than the tab bar has. The full name stays as the accessible name.
  const MOBILE_PANEL_ICONS = {
    "window-main": "\u{1F4DD}",
    "window-messages": "\u{1F4AC}",
    "window-registers": "\u{1F9EE}"
  };
  const MOBILE_PANEL_TOOL_ICON = "\u{1F527}";
  // Which toolbar the second mobile row shows; the first row switches between
  // them. Order matches the buttons in the shell markup.
  const MOBILE_MODES = ["menu", "run", "speed", "view"];
  const DESKTOP_NATIVE_ORDER = ["window-main", "window-messages", "window-registers"];
  const DESKTOP_LINKED_RESIZE_IDS = new Set(DESKTOP_NATIVE_ORDER);
  const STACKED_DEFAULT_HEIGHTS = {
    "window-main": 440,
    "window-messages": 230,
    "window-registers": 340
  };
  const DEFAULT_DESKTOP_NATIVE_BOUNDS = {
    "window-main": { left: 0, top: 0, width: 0.75, height: 0.75 },
    "window-messages": { left: 0, top: 0.75, width: 0.75, height: 0.25 },
    "window-registers": { left: 0.75, top: 0, width: 0.25, height: 1 }
  };
  let windowZCounter = WINDOW_Z_BASE;
  let dialogZCounter = DIALOG_Z_BASE;
  let activeWindowId = null;
  let dragging = null;
  let resizing = null;
  let sharedDragging = null;
  let sharedSplittersFrame = null;
  let desktopLayoutSaveTimer = null;
  let layoutMode = window.innerWidth < STACK_BREAKPOINT_PX ? "stacked" : "desktop";
  let mobileActivePanelId = "window-main";
  const mobileDialogReturnPanels = new Map();
  const mobileWindowReturnFocus = new Map();
  let mobileMode = "run";
  let visualViewportFrame = null;
  let visualViewportBaselineWidth = 0;
  let visualViewportBaselineHeight = 0;
  let desktopLayoutHistory = [];
  const pendingSessionWindowState = new Map();
  const pendingSavedLayoutState = new Map();
  const sharedSplitters = new Set();

  const getKind = (win) => (win.classList.contains("tool-window") ? "tool" : "native");
  const WINDOW_ALIASES = {
    "window-editor": "window-main",
    "window-text": "window-main",
    "window-data": "window-main"
  };
  const resolveWindowId = (windowId) => WINDOW_ALIASES[windowId] ?? windowId;
  const clamp01 = (value) => Math.max(0, Math.min(1, value));
  const px = (value) => `${Number.isFinite(value) ? value.toFixed(3) : "0"}px`;
  const nearlyEqual = (a, b, tolerance = EDGE_TOUCH_TOLERANCE_PX) => Math.abs(a - b) <= tolerance;
  const nearlyLinkedEdge = (a, b) => nearlyEqual(a, b, LINKED_EDGE_TOLERANCE_PX);
  const isHiddenEntry = (entry) => Boolean(!entry || entry.element.classList.contains("window-hidden"));
  const isVisibleEntry = (entry) => Boolean(entry && !isHiddenEntry(entry) && !entry.minimized);
  const getDesktopRect = () => desktop.getBoundingClientRect();
  const overlapSize = (aStart, aEnd, bStart, bEnd) => Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  const isStackedMode = () => layoutMode !== "desktop";
  const isKeyboardInput = (element) => {
    if (!(element instanceof HTMLElement)) return false;
    if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
    if (element.isContentEditable) return true;
    if (!(element instanceof HTMLInputElement) || element.readOnly || element.disabled) return false;
    return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes(element.type);
  };

  function syncVisualViewport(refreshLayout = true) {
    visualViewportFrame = null;
    const viewport = window.visualViewport;
    const visibleWidth = Math.max(1, Number(viewport?.width) || window.innerWidth || 1);
    const visibleHeight = Math.max(1, Number(viewport?.height) || window.innerHeight || 1);
    const offsetTop = Math.max(0, Number(viewport?.offsetTop) || 0);
    const focusedInput = isKeyboardInput(document.activeElement) ? document.activeElement : null;
    const orientationChanged = visualViewportBaselineWidth > 0
      && Math.abs(visibleWidth - visualViewportBaselineWidth) > 48;

    if (!visualViewportBaselineHeight || orientationChanged || !focusedInput) {
      visualViewportBaselineWidth = visibleWidth;
      visualViewportBaselineHeight = visibleHeight;
    } else {
      visualViewportBaselineHeight = Math.max(visualViewportBaselineHeight, visibleHeight);
    }

    const keyboardInset = Math.max(0, visualViewportBaselineHeight - visibleHeight);
    const keyboardVisible = isStackedMode() && Boolean(focusedInput) && keyboardInset >= 96;
    document.documentElement.style.setProperty("--visual-viewport-height", `${visibleHeight.toFixed(3)}px`);
    document.documentElement.style.setProperty("--visual-viewport-offset-top", `${offsetTop.toFixed(3)}px`);
    document.documentElement.classList.toggle("mobile-keyboard-visible", keyboardVisible);

    if (!refreshLayout || !isStackedMode()) return;
    refreshWindowLayout();
    if (focusedInput) {
      window.requestAnimationFrame(() => {
        if (document.activeElement !== focusedInput) return;
        focusedInput.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    }
  }

  function scheduleVisualViewportSync() {
    if (visualViewportFrame !== null) return;
    visualViewportFrame = window.requestAnimationFrame(() => syncVisualViewport(true));
  }

  const isMainStackedMaximized = () => {
    if (!isStackedMode()) return false;
    const mainEntry = windows.get("window-main");
    if (!mainEntry || isHiddenEntry(mainEntry) || mainEntry.minimized) return false;
    return Boolean(mainEntry.stackedMaximized);
  };

  function parseDesktopLayoutHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && typeof item === "object" && item.windows && typeof item.windows === "object")
      .slice(0, DESKTOP_LAYOUT_HISTORY_LIMIT)
      .map((item) => ({
        bucket: String(item.bucket || ""),
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
        timestamp: Number(item.timestamp) || Date.now(),
        windows: item.windows
      }));
  }

  function loadDesktopLayoutHistory() {
    try {
      const raw = localStorage.getItem(DESKTOP_LAYOUT_STORAGE_KEY);
      if (!raw) return [];
      return parseDesktopLayoutHistory(parseBoundedStorageJson(raw, MAX_LOCAL_LAYOUT_JSON_CHARS));
    } catch {
      return [];
    }
  }

  function persistDesktopLayoutHistory() {
    try {
      localStorage.setItem(DESKTOP_LAYOUT_STORAGE_KEY, JSON.stringify(desktopLayoutHistory));
    } catch {
      // ignore storage errors
    }
  }

  function toResolutionBucket(width, height) {
    const bucketWidth = Math.max(320, Math.round(width / 120) * 120);
    const bucketHeight = Math.max(240, Math.round(height / 80) * 80);
    return `${bucketWidth}x${bucketHeight}`;
  }

  function findBestDesktopLayoutSnapshot(width, height) {
    if (!desktopLayoutHistory.length) return null;
    const targetBucket = toResolutionBucket(width, height);
    const exact = desktopLayoutHistory.find((snapshot) => snapshot.bucket === targetBucket);
    if (exact) return exact;
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;
    desktopLayoutHistory.forEach((snapshot) => {
      const score = Math.abs((snapshot.width || 0) - width) + (Math.abs((snapshot.height || 0) - height) * 1.12);
      if (score < bestScore) {
        bestScore = score;
        best = snapshot;
      }
    });
    return best;
  }

  desktopLayoutHistory = loadDesktopLayoutHistory();

  function applyDefaultNativeDesktopLayout() {
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;
    DESKTOP_NATIVE_ORDER.forEach((id) => {
      const entry = windows.get(id);
      if (!entry) return;
      const normalized = DEFAULT_DESKTOP_NATIVE_BOUNDS[id];
      if (!normalized) return;
      entry.maximized = false;
      entry.minimized = false;
      entry.stackedMaximized = false;
      entry.element.classList.remove("window-maximized");
      entry.element.classList.remove("window-minimized");
      entry.element.classList.remove("window-hidden");
      entry.element.style.left = px(normalized.left * desktopRect.width);
      entry.element.style.top = px(normalized.top * desktopRect.height);
      entry.element.style.width = px(normalized.width * desktopRect.width);
      entry.element.style.height = px(normalized.height * desktopRect.height);
      clampWindow(entry, true, false);
      updateNormalizedBounds(entry);
    });
  }

  function isDesktopSnapshotUsable(snapshot, desktopRect) {
    if (!snapshot || !snapshot.windows || typeof snapshot.windows !== "object") return false;
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;

    const nativeMetrics = {};
    for (const id of DESKTOP_NATIVE_ORDER) {
      const saved = snapshot.windows[id];
      if (!saved || typeof saved !== "object") return false;
      if (saved.hidden || saved.minimized) return false;
      const left = Number(saved.left);
      const top = Number(saved.top);
      const width = Number(saved.width);
      const height = Number(saved.height);
      if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(width) || !Number.isFinite(height)) return false;
      if (width < 120 || height < 80) return false;
      if (left < -24 || top < -24) return false;
      if (left > desktopRect.width + 24 || top > desktopRect.height + 24) return false;
      nativeMetrics[id] = { left, top, width, height };
    }

    const tolerance = Math.max(6, Math.round(Math.min(desktopRect.width, desktopRect.height) * 0.012));
    const main = nativeMetrics["window-main"];
    const messages = nativeMetrics["window-messages"];
    const registers = nativeMetrics["window-registers"];
    if (!main || !messages || !registers) return false;

    const mainRight = main.left + main.width;
    const mainBottom = main.top + main.height;
    const messagesRight = messages.left + messages.width;
    const messagesBottom = messages.top + messages.height;
    const registersRight = registers.left + registers.width;
    const registersBottom = registers.top + registers.height;

    // Require a docked 3-pane topology:
    // [main | registers]
    // [messages | registers]
    if (!nearlyEqual(main.left, 0, tolerance)) return false;
    if (!nearlyEqual(messages.left, 0, tolerance)) return false;
    if (!nearlyEqual(main.top, 0, tolerance)) return false;
    if (!nearlyEqual(registers.top, 0, tolerance)) return false;
    if (!nearlyEqual(mainRight, registers.left, tolerance)) return false;
    if (!nearlyEqual(messagesRight, registers.left, tolerance)) return false;
    if (!nearlyEqual(mainBottom, messages.top, tolerance)) return false;
    if (!nearlyEqual(messagesBottom, desktopRect.height, tolerance)) return false;
    if (!nearlyEqual(registersRight, desktopRect.width, tolerance)) return false;
    if (!nearlyEqual(registersBottom, desktopRect.height, tolerance)) return false;

    const leftPaneWidth = Math.max(main.width, messages.width);
    if (leftPaneWidth < 160 || registers.width < 160) return false;
    const topPaneHeight = main.height;
    const bottomPaneHeight = messages.height;
    if (topPaneHeight < 120 || bottomPaneHeight < 100) return false;
    return true;
  }

  function getViewportMode() {
    if (window.innerWidth < COMPACT_BREAKPOINT_PX) return "compact";
    if (window.innerWidth < STACK_BREAKPOINT_PX) return "stacked";
    return "desktop";
  }

  function isStackedToolEntry(entry) {
    if (!entry || entry.kind !== "tool" || isHiddenEntry(entry)) return false;
    const el = entry.element;
    if (!(el instanceof HTMLElement)) return false;
    if (!el.classList.contains("tool-window")) return false;
    // Dialogs normally stay floating, but the shared dialog system opts into a
    // full mobile panel so forms from Cloud, Settings and runtime prompts cannot
    // open behind the currently selected window.
    if (el.classList.contains("dialog-window") && !el.classList.contains("mobile-panel-window")) return false;
    return true;
  }

  function isStackedFlowEntry(entry) {
    if (!entry || isHiddenEntry(entry)) return false;
    if (entry.kind === "native") return true;
    return isStackedToolEntry(entry);
  }

  function getStackedEntries() {
    const nativeById = new Map(
      [...windows.values()]
        .filter((entry) => entry.kind === "native" && !isHiddenEntry(entry))
        .map((entry) => [entry.id, entry])
    );
    const stackedTools = [...windows.values()]
      .filter((entry) => isStackedToolEntry(entry))
      .sort((a, b) => Number.parseInt(a.element.style.zIndex || "0", 10) - Number.parseInt(b.element.style.zIndex || "0", 10));

    const entries = [];
    if (nativeById.has("window-main")) entries.push(nativeById.get("window-main"));
    entries.push(...stackedTools);
    if (nativeById.has("window-messages")) entries.push(nativeById.get("window-messages"));
    if (nativeById.has("window-registers")) entries.push(nativeById.get("window-registers"));

    nativeById.forEach((entry) => {
      if (!entries.includes(entry)) entries.push(entry);
    });
    return entries;
  }

  function getMinSize(entry) {
    const computed = window.getComputedStyle(entry.element);
    return {
      minWidth: parseFloat(computed.minWidth) || 180,
      minHeight: parseFloat(computed.minHeight) || 120
    };
  }

  function getDesktopToolWidthLimit(entry, desktopRect, minWidth) {
    const isHelpFamily = entry.element.classList.contains("mars-java-help-window")
      || entry.element.classList.contains("mars-java-about-window")
      || entry.element.classList.contains("mars-java-doc-window");
    const ratio = isHelpFamily ? HELP_DESKTOP_MAX_WIDTH_RATIO : TOOL_DESKTOP_MAX_WIDTH_RATIO;
    const absCap = isHelpFamily ? HELP_DESKTOP_ABSOLUTE_MAX_WIDTH_PX : TOOL_DESKTOP_ABSOLUTE_MAX_WIDTH_PX;
    const ratioCap = Math.round(desktopRect.width * ratio);
    const hardCap = Math.min(absCap, ratioCap);
    return Math.max(minWidth, Math.min(Math.max(minWidth, desktopRect.width - 12), hardCap));
  }

  function getTitlebarHeight(entry) {
    const titlebar = entry.element.querySelector(".window-titlebar");
    if (titlebar instanceof HTMLElement) return Math.max(20, titlebar.getBoundingClientRect().height || 20);
    return 20;
  }

  function getStackedCollapsedHeight(entry) {
    return Math.max(STACKED_MINIMIZED_HEIGHT_PX, Math.ceil(getTitlebarHeight(entry) + 2));
  }

  function getRegistersStackedContentMinHeight(entry) {
    if (!entry || entry.id !== "window-registers") return 0;
    const tabs = entry.element.querySelector(".subtabs");
    const activePanel = entry.element.querySelector(".subtab-panel.active") || entry.element.querySelector(".subtab-panel");
    const table = activePanel?.querySelector("table") || entry.element.querySelector(".register-body table");
    const header = table?.querySelector("thead");
    const firstRow = table?.querySelector("tbody tr");
    const bodyRows = table ? table.querySelectorAll("tbody tr").length : 0;
    const tabsHeight = tabs instanceof HTMLElement ? Math.max(22, tabs.getBoundingClientRect().height || 0) : 22;
    const headerHeight = header instanceof HTMLElement ? Math.max(18, header.getBoundingClientRect().height || 0) : 20;
    const rowHeight = firstRow instanceof HTMLElement ? Math.max(16, firstRow.getBoundingClientRect().height || 0) : 20;
    // Keep Registers tall enough on mobile to show the full table with no inner scroll.
    const rowCount = Math.max(36, bodyRows);
    const bodyChrome = 10;
    const contentPadding = 5;
    return Math.ceil(tabsHeight + headerHeight + (rowHeight * rowCount) + bodyChrome + contentPadding);
  }

  function getStackedMinHeight(entry) {
    if (entry.minimized) return getStackedCollapsedHeight(entry);
    const baseMinHeight = getMinSize(entry).minHeight;
    if (entry.id === "window-registers") {
      const titlebarHeight = getTitlebarHeight(entry);
      const registersContentMin = getRegistersStackedContentMinHeight(entry);
      return Math.max(baseMinHeight, titlebarHeight + registersContentMin);
    }
    return baseMinHeight;
  }

  function syncStackedHeightsFromCurrentLayout() {
    getStackedEntries().forEach((entry) => {
      entry.stackedUserSized = false;
      if (entry.minimized) {
        entry.stackedHeight = getStackedCollapsedHeight(entry);
        return;
      }
      const minHeight = getStackedMinHeight(entry);
      const nextHeight = entry.id === "window-registers"
        ? Math.max(minHeight, getStackedMinHeight(entry) + 5)
        : Math.max(minHeight, readWindowMetrics(entry).height);
      entry.stackedHeight = nextHeight;
      entry.stackedExpandedHeight = nextHeight;
    });
  }

  function readWindowMetrics(entry) {
    const win = entry.element;
    let left = parseFloat(win.style.left || "0");
    let top = parseFloat(win.style.top || "0");
    let width = parseFloat(win.style.width || "0");
    let height = parseFloat(win.style.height || "0");
    const needsBounds = !(width > 0) || !(height > 0);
    const contentSized = !isStackedMode() && win.classList.contains("interaction-dialog") && win.offsetHeight > 0;
    if (needsBounds || contentSized) {
      const rect = win.getBoundingClientRect();
      // CSS positions start inside the desktop border. Measuring a fitted
      // dialog must update its size without feeding that border into its position.
      if (needsBounds) {
        const desktopRect = getDesktopRect();
        left = rect.left - desktopRect.left - desktop.clientLeft;
        top = rect.top - desktopRect.top - desktop.clientTop;
      }
      width = rect.width;
      height = rect.height;
    }
    return { left, top, width, height };
  }

  function captureDesktopLayoutSnapshot() {
    if (isStackedMode()) return;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;
    const bucket = toResolutionBucket(desktopRect.width, desktopRect.height);
    const snapshot = {
      bucket,
      width: Math.round(desktopRect.width),
      height: Math.round(desktopRect.height),
      timestamp: Date.now(),
      windows: {}
    };

    windows.forEach((entry) => {
      const metrics = readWindowMetrics(entry);
      snapshot.windows[entry.id] = {
        left: metrics.left,
        top: metrics.top,
        width: metrics.width,
        height: metrics.height,
        zIndex: Number.parseInt(entry.element.style.zIndex || "0", 10) || 0,
        minimized: Boolean(entry.minimized),
        maximized: Boolean(entry.maximized),
        hidden: Boolean(entry.element.classList.contains("window-hidden"))
      };
    });

    desktopLayoutHistory = [snapshot, ...desktopLayoutHistory.filter((item) => item.bucket !== bucket)]
      .slice(0, DESKTOP_LAYOUT_HISTORY_LIMIT);
    persistDesktopLayoutHistory();
  }

  function scheduleDesktopLayoutSave(delayMs = 180) {
    if (isStackedMode()) return;
    if (desktopLayoutSaveTimer !== null) window.clearTimeout(desktopLayoutSaveTimer);
    desktopLayoutSaveTimer = window.setTimeout(() => {
      desktopLayoutSaveTimer = null;
      captureDesktopLayoutSnapshot();
    }, delayMs);
  }

  function applyDesktopLayoutSnapshot(snapshot) {
    if (!snapshot || !snapshot.windows || typeof snapshot.windows !== "object") return false;
    windows.forEach((entry) => {
      const saved = snapshot.windows[entry.id];
      if (!saved || typeof saved !== "object") return;

      entry.maximized = false;
      if (entry.kind === "native" && DESKTOP_NATIVE_ORDER.includes(entry.id)) {
        entry.minimized = false;
        entry.element.classList.remove("window-hidden");
      } else {
        if (saved.hidden) entry.element.classList.add("window-hidden");
        else entry.element.classList.remove("window-hidden");
        entry.minimized = Boolean(saved.minimized);
      }
      entry.element.classList.remove("window-maximized");
      entry.element.classList.toggle("window-minimized", entry.minimized);

      entry.element.style.left = px(Number(saved.left) || 0);
      entry.element.style.top = px(Number(saved.top) || 0);
      entry.element.style.width = px(Number(saved.width) || readWindowMetrics(entry).width);
      entry.element.style.height = px(Number(saved.height) || readWindowMetrics(entry).height);
      entry.element.style.zIndex = `${Number(saved.zIndex) || nextZ(entry.kind, entry)}`;

      clampWindow(entry, true, false);
      updateNormalizedBounds(entry);
      syncWindowControlLabels(entry);
    });
    rebalance("window");
    return true;
  }

  function restoreDesktopLayoutForViewport() {
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;
    const snapshot = findBestDesktopLayoutSnapshot(desktopRect.width, desktopRect.height);
    if (!snapshot) return false;
    if (!isDesktopSnapshotUsable(snapshot, desktopRect)) return false;
    return applyDesktopLayoutSnapshot(snapshot);
  }

  function updateNormalizedBounds(entry) {
    if (!entry || entry.maximized) return;
    if (isStackedMode() && isStackedFlowEntry(entry)) return;
    if (isStackedMode() && entry.element?.classList?.contains("dialog-window")) return;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;
    const metrics = readWindowMetrics(entry);
    entry.normalizedBounds = {
      left: clamp01(metrics.left / desktopRect.width),
      top: clamp01(metrics.top / desktopRect.height),
      width: clamp01(metrics.width / desktopRect.width),
      height: clamp01(metrics.height / desktopRect.height)
    };
  }

  function applyNormalizedBounds(entry) {
    if (!entry || entry.maximized || !entry.normalizedBounds) return;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;
    const bounds = entry.normalizedBounds;
    entry.element.style.left = px(bounds.left * desktopRect.width);
    entry.element.style.top = px(bounds.top * desktopRect.height);
    entry.element.style.width = px(bounds.width * desktopRect.width);
    entry.element.style.height = px(bounds.height * desktopRect.height);
  }

  function applyToolDesktopPreferredBounds(entry) {
    if (!entry || entry.kind !== "tool" || entry.maximized) return false;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;
    const pref = entry.desktopPreferredBounds;
    if (!pref || !Number.isFinite(pref.width) || !Number.isFinite(pref.height)) return false;

    const { minWidth, minHeight } = getMinSize(entry);
    // During desktop viewport resize, preserve preferred width and slide window left first.
    // Only reduce width when the window has already reached the left edge.
    const width = Math.max(minWidth, Math.min(desktopRect.width, Number(pref.width) || minWidth));
    const height = Math.max(minHeight, Math.min(Math.max(minHeight, desktopRect.height - 12), Number(pref.height) || minHeight));
    const left = Math.max(0, Math.min(Math.max(0, desktopRect.width - width), Number(pref.left) || 0));
    const top = Math.max(0, Math.min(Math.max(0, desktopRect.height - height), Number(pref.top) || 0));

    entry.element.style.left = px(left);
    entry.element.style.top = px(top);
    entry.element.style.width = px(width);
    entry.element.style.height = px(height);
    return true;
  }

  const PERSISTENT_DIALOG_IDS = new Set([
    "window-user-chat",
    "window-usage-statistics",
    "window-browser-storage",
    "window-help-about",
    "window-project-manager"
  ]);

  function isDialogEntry(entry) {
    return entry?.element?.classList?.contains("dialog-window") === true
      && !PERSISTENT_DIALOG_IDS.has(entry.id);
  }

  function rebalanceDialogs() {
    const ordered = [...windows.values()]
      .filter((entry) => isDialogEntry(entry))
      .sort((a, b) => (Number.parseInt(a.element.style.zIndex || "0", 10) - Number.parseInt(b.element.style.zIndex || "0", 10)));
    let z = DIALOG_Z_BASE;
    ordered.forEach((entry) => {
      entry.element.style.zIndex = `${z}`;
      z += 1;
    });
    dialogZCounter = z;
  }

  function rebalance() {
    const ordered = [...windows.values()]
      .filter((entry) => !isDialogEntry(entry))
      .sort((a, b) => (Number.parseInt(a.element.style.zIndex || "0", 10) - Number.parseInt(b.element.style.zIndex || "0", 10)));

    let z = WINDOW_Z_BASE;
    ordered.forEach((entry) => {
      entry.element.style.zIndex = `${z}`;
      z += 1;
    });
    windowZCounter = z;
  }

  function nextZ(_kind, entry = null) {
    if (isDialogEntry(entry)) {
      dialogZCounter += 1;
      if (dialogZCounter >= DIALOG_Z_MAX) rebalanceDialogs();
      return dialogZCounter;
    }
    windowZCounter += 1;
    if (windowZCounter >= WINDOW_Z_MAX) rebalance("window");
    return windowZCounter;
  }

  function setActiveWindowVisual(entry) {
    if (!entry || isDialogEntry(entry)) return;
    if (activeWindowId && activeWindowId !== entry.id) {
      const previous = windows.get(activeWindowId);
      previous?.element?.classList?.remove("window-active");
    }
    activeWindowId = entry.id;
    entry.element.classList.add("window-active");
  }

  function promoteTopVisibleWindow(excludeId = "") {
    let topEntry = null;
    let topZ = -Infinity;
    windows.forEach((candidate) => {
      if (candidate.id === excludeId || isDialogEntry(candidate)) return;
      if (candidate.minimized || candidate.element.classList.contains("window-hidden")) return;
      const z = Number.parseInt(candidate.element.style.zIndex || "0", 10) || 0;
      if (z >= topZ) {
        topZ = z;
        topEntry = candidate;
      }
    });
    if (topEntry) {
      setActiveWindowVisual(topEntry);
      return topEntry;
    }
    if (activeWindowId) {
      windows.get(activeWindowId)?.element?.classList?.remove("window-active");
      activeWindowId = null;
    }
    return null;
  }

  function lowestVisibleToolZ() {
    let minZ = Infinity;
    windows.forEach((candidate) => {
      if (candidate.kind !== "tool" || isDialogEntry(candidate)) return;
      if (candidate.minimized || candidate.element.classList.contains("window-hidden")) return;
      const z = Number.parseInt(candidate.element.style.zIndex || "0", 10) || 0;
      if (z > 0 && z < minZ) minZ = z;
    });
    return minZ;
  }

  function focus(windowId, options = {}) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;
    if (entry.element.classList.contains("window-hidden")) return;
    if (entry.minimized && !options.skipRestore && !isStackedMode()) {
      entry.minimized = false;
      entry.element.classList.remove("window-minimized");
    }
    syncWindowControlLabels(entry);
    if (options.keepBelowTools === true && entry.kind === "native") {
      const toolFloor = lowestVisibleToolZ();
      if (Number.isFinite(toolFloor)) {
        const currentZ = Number.parseInt(entry.element.style.zIndex || "0", 10) || WINDOW_Z_BASE;
        if (currentZ >= toolFloor) {
          entry.element.style.zIndex = `${Math.max(WINDOW_Z_BASE, toolFloor - 1)}`;
        }
      } else {
        entry.element.style.zIndex = `${nextZ(entry.kind, entry)}`;
        if (!entry.minimized) setActiveWindowVisual(entry);
      }
    } else {
      entry.element.style.zIndex = `${nextZ(entry.kind, entry)}`;
      if (!entry.minimized) setActiveWindowVisual(entry);
    }
    // Stacked mode has no z-order to bring forward, so focusing a window means
    // making it the visible panel. Focus that nobody asked for skips that part:
    // see focusForExecution.
    if (options.keepStackedPanel !== true) activateMobilePanelForEntry(entry);
    entry.element.classList.add("window-focus");
    window.setTimeout(() => entry.element.classList.remove("window-focus"), 180);
  }

  // Raising a window because the program ran, not because anyone asked to look
  // at it.
  //
  // On the desktop every window is on screen at once, so bringing the text and
  // data segments forward is a helpful nudge and costs nothing — while never
  // burying open floating tool windows behind the main window.
  function focusForExecution(windowId) {
    focus(windowId, { keepStackedPanel: isStackedMode(), keepBelowTools: true });
  }

  // A pointer event inside an iframe never reaches this document, so a window
  // whose content is a frame -- help, about, the document viewer -- stayed
  // behind whatever was above it however often the reader clicked its text.
  // Neither pointerdown nor focusin crosses the boundary; the listener has to
  // live in the frame's own document.
  function bindFrameFocus(entry) {
    const raise = () => focus(entry.id, { skipRestore: true });

    function attach(frame) {
      let frameDocument = null;
      try {
        frameDocument = frame.contentDocument;
      } catch {
        // Cross-origin, or a plugin document such as the PDF viewer: the
        // browser owns it and there is nothing we may bind.
        return;
      }
      // Navigation installs a fresh document, so the flag rides on the
      // document rather than the frame element.
      if (!frameDocument || frameDocument.marsFocusBound) return;
      frameDocument.marsFocusBound = true;
      frameDocument.addEventListener("pointerdown", raise, true);
      frameDocument.addEventListener("focusin", raise, true);
    }

    // Help and about build their frames after registration, and every
    // navigation replaces the document. A capture-phase listener still sees
    // load events aimed at descendants even though they do not bubble.
    entry.element.addEventListener("load", (event) => {
      if (event.target instanceof HTMLIFrameElement) attach(event.target);
    }, true);
    entry.element.querySelectorAll("iframe").forEach(attach);
  }

  function pulse(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;
    entry.element.classList.remove("window-activity");
    void entry.element.offsetWidth;
    entry.element.classList.add("window-activity");
    window.setTimeout(() => entry.element.classList.remove("window-activity"), 550);
  }

  function ensureDesktopNormalizedBounds(entry) {
    if (!entry || entry.normalizedBounds) return;
    if (entry.kind === "native") {
      const fallback = DEFAULT_DESKTOP_NATIVE_BOUNDS[entry.id];
      if (fallback) {
        entry.normalizedBounds = {
          left: clamp01(fallback.left),
          top: clamp01(fallback.top),
          width: clamp01(fallback.width),
          height: clamp01(fallback.height)
        };
        return;
      }
    }
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;
    const metrics = readWindowMetrics(entry);
    entry.normalizedBounds = {
      left: clamp01(metrics.left / desktopRect.width),
      top: clamp01(metrics.top / desktopRect.height),
      width: clamp01(metrics.width / desktopRect.width),
      height: clamp01(metrics.height / desktopRect.height)
    };
  }

  function restoreDesktopFromNormalizedBounds() {
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;

    let restoredAny = false;
    DESKTOP_NATIVE_ORDER.forEach((id) => {
      const entry = windows.get(id);
      if (!entry) return;
      ensureDesktopNormalizedBounds(entry);
      if (!entry.normalizedBounds) return;
      entry.maximized = false;
      entry.minimized = false;
      entry.stackedMaximized = false;
      entry.element.classList.remove("window-maximized");
      entry.element.classList.remove("window-minimized");
      entry.element.classList.remove("window-hidden");
      applyNormalizedBounds(entry);
      clampWindow(entry, true, false);
      updateNormalizedBounds(entry);
      restoredAny = true;
    });

    windows.forEach((entry) => {
      if (entry.kind !== "tool") return;
      if (entry.element.classList.contains("window-hidden")) return;
      entry.maximized = false;
      entry.element.classList.remove("window-maximized");
      if (entry.element.classList.contains("dialog-window")) {
        if (!applyToolDesktopPreferredBounds(entry)) return;
        clampWindow(entry, true, false);
        return;
      }
      if (!applyToolDesktopPreferredBounds(entry)) {
        if (!entry.normalizedBounds) return;
        applyNormalizedBounds(entry);
      }
      clampWindow(entry, true, false);
      updateNormalizedBounds(entry);
      restoredAny = true;
    });

    return restoredAny;
  }

  function restoreToolsAfterStackedToDesktop() {
    if (isStackedMode()) return;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return;

    let cascadeIndex = 0;
    windows.forEach((entry) => {
      if (!entry || entry.kind !== "tool") return;
      if (isHiddenEntry(entry) || entry.minimized || entry.maximized) return;
      clearStackedToolZoom(entry);
      if (entry.desktopMinWidth > 0) entry.element.style.minWidth = `${Math.round(entry.desktopMinWidth)}px`;
      else entry.element.style.removeProperty("min-width");
      if (entry.desktopMinHeight > 0) entry.element.style.minHeight = `${Math.round(entry.desktopMinHeight)}px`;
      else entry.element.style.removeProperty("min-height");
      if (entry.element.classList.contains("dialog-window")) {
        if (applyToolDesktopPreferredBounds(entry)) {
          clampWindow(entry, true, false);
        }
        return;
      }

      const bounds = entry.normalizedBounds;
      const hasUsableNormalizedBounds = Boolean(
        bounds
        && bounds.width > 0.12
        && bounds.height > 0.12
        && bounds.width < 0.88
        && bounds.height < 0.95
      );
      if (hasUsableNormalizedBounds) {
        applyNormalizedBounds(entry);
        clampWindow(entry, true, false);
        updateNormalizedBounds(entry);
        return;
      }

      const pref = entry.desktopPreferredBounds;
      const { minWidth, minHeight } = getMinSize(entry);
      let width = Number.isFinite(pref?.width) ? pref.width : Math.round(desktopRect.width * 0.58);
      let height = Number.isFinite(pref?.height) ? pref.height : Math.round(desktopRect.height * 0.5);
      const widthLimit = getDesktopToolWidthLimit(entry, desktopRect, minWidth);
      width = Math.max(minWidth, Math.min(widthLimit, width));
      height = Math.max(minHeight, Math.min(Math.max(minHeight, desktopRect.height - 12), height));

      let left = Number.isFinite(pref?.left) ? pref.left : (72 + (cascadeIndex * 22));
      let top = Number.isFinite(pref?.top) ? pref.top : (58 + (cascadeIndex * 20));
      left = Math.max(0, Math.min(Math.max(0, desktopRect.width - width), left));
      top = Math.max(0, Math.min(Math.max(0, desktopRect.height - height), top));

      setWindowMetrics(entry, { left, top, width, height }, false);
      updateNormalizedBounds(entry);
      entry.desktopPreferredBounds = { left, top, width, height };
      cascadeIndex = (cascadeIndex + 1) % 10;
    });
  }

  function enforceNativeDesktopDocking(persistNormalized = true) {
    if (isStackedMode()) return false;
    const mainEntry = windows.get("window-main");
    const messagesEntry = windows.get("window-messages");
    const registersEntry = windows.get("window-registers");
    if (!mainEntry || !messagesEntry || !registersEntry) return false;
    if (mainEntry.maximized || messagesEntry.maximized || registersEntry.maximized) return false;
    if (isHiddenEntry(mainEntry) || isHiddenEntry(messagesEntry) || isHiddenEntry(registersEntry)) return false;

    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;

    const mainMinSize = getMinSize(mainEntry);
    const messagesMinSize = getMinSize(messagesEntry);
    const registersMinSize = getMinSize(registersEntry);

    const minLeftWidth = Math.max(mainMinSize.minWidth, messagesMinSize.minWidth, 120);
    const minRightWidth = Math.max(registersMinSize.minWidth, 120);
    const minTopHeight = Math.max(mainMinSize.minHeight, 120);
    const minBottomHeight = Math.max(messagesMinSize.minHeight, 90);

    const desiredLeftRatio = clamp01(
      mainEntry.normalizedBounds?.width
        ?? messagesEntry.normalizedBounds?.width
        ?? registersEntry.normalizedBounds?.left
        ?? DEFAULT_DESKTOP_NATIVE_BOUNDS["window-main"].width
    );
    const desiredTopRatio = clamp01(
      mainEntry.normalizedBounds?.height
        ?? messagesEntry.normalizedBounds?.top
        ?? DEFAULT_DESKTOP_NATIVE_BOUNDS["window-main"].height
    );

    let leftWidth = Math.round(desktopRect.width * desiredLeftRatio);
    const minWidthTotal = minLeftWidth + minRightWidth;
    if (desktopRect.width >= minWidthTotal) {
      leftWidth = Math.max(minLeftWidth, Math.min(desktopRect.width - minRightWidth, leftWidth));
    } else {
      leftWidth = Math.max(0, Math.min(desktopRect.width, Math.round(desktopRect.width * desiredLeftRatio)));
    }
    let rightWidth = Math.max(0, desktopRect.width - leftWidth);

    let topHeight = Math.round(desktopRect.height * desiredTopRatio);
    const minHeightTotal = minTopHeight + minBottomHeight;
    if (desktopRect.height >= minHeightTotal) {
      topHeight = Math.max(minTopHeight, Math.min(desktopRect.height - minBottomHeight, topHeight));
    } else {
      topHeight = Math.max(0, Math.min(desktopRect.height, Math.round(desktopRect.height * desiredTopRatio)));
    }
    let bottomHeight = Math.max(0, desktopRect.height - topHeight);

    setWindowMetrics(mainEntry, { left: 0, top: 0, width: leftWidth, height: topHeight }, persistNormalized);
    setWindowMetrics(messagesEntry, { left: 0, top: topHeight, width: leftWidth, height: bottomHeight }, persistNormalized);
    setWindowMetrics(registersEntry, { left: leftWidth, top: 0, width: rightWidth, height: desktopRect.height }, persistNormalized);

    if (!persistNormalized) {
      updateNormalizedBounds(mainEntry);
      updateNormalizedBounds(messagesEntry);
      updateNormalizedBounds(registersEntry);
    }
    return true;
  }

  function setWindowMetrics(entry, metrics, persistNormalized = true) {
    entry.element.style.left = px(metrics.left);
    entry.element.style.top = px(metrics.top);
    entry.element.style.width = px(metrics.width);
    entry.element.style.height = px(metrics.height);
    if (persistNormalized && !isStackedMode() && entry.kind === "tool" && !entry.maximized && !entry.minimized) {
      entry.desktopPreferredBounds = {
        left: Number(metrics.left) || 0,
        top: Number(metrics.top) || 0,
        width: Number(metrics.width) || 0,
        height: Number(metrics.height) || 0
      };
    }
    if (persistNormalized && !(isStackedMode() && isStackedFlowEntry(entry)) && !(isStackedMode() && entry.element?.classList?.contains("dialog-window"))) {
      updateNormalizedBounds(entry);
    }
    const interactionActive = Boolean(dragging || resizing || sharedDragging);
    if (!interactionActive) {
      scheduleSharedSplitterRefresh();
      if (!isStackedMode()) scheduleDesktopLayoutSave(220);
    }
  }

  function clampMetrics(entry, metrics) {
    const desktopRect = getDesktopRect();
    const { minWidth, minHeight } = getMinSize(entry);
    if (isStackedMode() && isStackedFlowEntry(entry)) {
      const width = Math.max(0, desktopRect.width);
      const stackedMinHeight = getStackedMinHeight(entry);
      const height = Math.max(stackedMinHeight, Number.isFinite(metrics.height) ? metrics.height : readWindowMetrics(entry).height);
      const top = Math.max(0, Number.isFinite(metrics.top) ? metrics.top : readWindowMetrics(entry).top);
      return { left: 0, top, width, height };
    }
    const effectiveMinWidth = desktopRect.width > 0 ? Math.min(minWidth, desktopRect.width) : minWidth;
    const effectiveMinHeight = desktopRect.height > 0 ? Math.min(minHeight, desktopRect.height) : minHeight;
    let width = Number.isFinite(metrics.width) ? metrics.width : readWindowMetrics(entry).width;
    let height = Number.isFinite(metrics.height) ? metrics.height : readWindowMetrics(entry).height;
    width = Math.max(effectiveMinWidth, Math.min(desktopRect.width, width));
    height = Math.max(effectiveMinHeight, Math.min(desktopRect.height, height));

    let left = Number.isFinite(metrics.left) ? metrics.left : readWindowMetrics(entry).left;
    let top = Number.isFinite(metrics.top) ? metrics.top : readWindowMetrics(entry).top;
    left = Math.max(0, Math.min(Math.max(0, desktopRect.width - width), left));
    top = Math.max(0, Math.min(Math.max(0, desktopRect.height - height), top));

    return { left, top, width, height };
  }

  function applyResponsiveClasses() {
    desktop.classList.toggle("desktop-stacked", isStackedMode());
    desktop.classList.toggle("desktop-compact", layoutMode === "compact");
    desktop.classList.toggle("desktop-main-maximized", isMainStackedMaximized());
  }

  // Kept as the single stacked-layout entry point so the resize, drag and
  // minimize handlers all route through the panel layout.
  function layoutStackedWindows() {
    layoutMobilePanels();
  }

  // Mobile shows one panel at a time behind a tab bar instead of stacking every
  // window into one scrolling column. Desktop keeps the free-floating windows.
  function getMobilePanelEntries() {
    const remaining = new Map(
      [...windows.values()]
        .filter((entry) => !isHiddenEntry(entry) && (entry.kind === "native" || isStackedToolEntry(entry)))
        // A window whose content is on loan to the Execute split would offer an
        // empty panel.
        .filter((entry) => !entry.element.classList.contains("pane-on-loan"))
        .map((entry) => [entry.id, entry])
    );
    const entries = [];
    for (const id of MOBILE_PANEL_ORDER) {
      if (!remaining.has(id)) continue;
      entries.push(remaining.get(id));
      remaining.delete(id);
    }
    // Tools and any window not in the fixed order follow in stacking order.
    entries.push(...[...remaining.values()].sort((a, b) => (
      Number.parseInt(a.element.style.zIndex || "0", 10) - Number.parseInt(b.element.style.zIndex || "0", 10)
    )));
    return entries;
  }

  function getMobilePanelLabel(entry) {
    const title = entry.element.querySelector(".window-title");
    const text = String(title?.textContent || "").trim();
    if (!text) return entry.id.replace(/^window-/, "");
    // Tool titles append a version and author ("Instruction Counter, Version
    // 1.0 (Felipe Lessa)"); a tab only needs the name.
    return text.split(",")[0].trim() || text;
  }

  // Mobile keeps a single contextual bar under the mode selector, so the
  // chrome costs two rows instead of three stacked ones.
  function applyMobileMode(mode) {
    mobileMode = MOBILE_MODES.includes(mode) ? mode : MOBILE_MODES[0];
    window.dispatchEvent(new CustomEvent("webmars:mobile-mode-changed", { detail: { mode: mobileMode } }));
    if (refs.root) refs.root.dataset.mobileMode = mobileMode;
    refs.windows.modeBar?.querySelectorAll(".mobile-mode-btn").forEach((button) => {
      const active = button.dataset.mode === mobileMode;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.tabIndex = active ? 0 : -1;
    });
    refreshWindowLayout();
  }

  function handleHorizontalTabKeydown(event, getTabs, activate) {
    const tabs = Array.from(getTabs() || []);
    const currentIndex = tabs.indexOf(event.currentTarget);
    if (currentIndex < 0 || !tabs.length) return;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let nextIndex = currentIndex;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else if (event.key === (rtl ? "ArrowLeft" : "ArrowRight")) nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === (rtl ? "ArrowRight" : "ArrowLeft")) nextIndex = (currentIndex + tabs.length - 1) % tabs.length;
    else return;

    event.preventDefault();
    const next = tabs[nextIndex];
    next.focus();
    activate(next, nextIndex);
    if (next.isConnected) next.focus();
  }

  function setupMobileModeBar() {
    const bar = refs.windows.modeBar;
    if (!bar) return;
    bar.querySelectorAll(".mobile-mode-btn").forEach((button) => {
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => applyMobileMode(button.dataset.mode));
      button.addEventListener("keydown", (event) => {
        handleHorizontalTabKeydown(event, () => bar.querySelectorAll(".mobile-mode-btn"), (next) => applyMobileMode(next.dataset.mode));
      });
    });

    // Double-tapping View toggles full screen. The runtime owns the Fullscreen
    // API call, so this only announces the intent.
    const viewButton = bar.querySelector('.mobile-mode-btn[data-mode="view"]');
    viewButton?.addEventListener("dblclick", (event) => {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent("webmars:toggle-fullscreen"));
    });

    applyMobileMode(mobileMode);
  }

  function setMobilePanel(panelId) {
    const entries = getMobilePanelEntries();
    if (!entries.some((entry) => entry.id === panelId)) return;
    mobileActivePanelId = panelId;
    refreshWindowLayout();
  }

  function activateMobilePanelForEntry(entry) {
    if (!isStackedMode() || !entry || isHiddenEntry(entry)) return false;
    if (entry.kind !== "native" && !isStackedToolEntry(entry)) return false;
    if (mobileActivePanelId === entry.id) return true;
    if (entry.element.classList.contains("dialog-window") && !mobileDialogReturnPanels.has(entry.id)) {
      mobileDialogReturnPanels.set(entry.id, mobileActivePanelId);
    }
    mobileActivePanelId = entry.id;
    // Redraw now. Setting the id alone left the window open but behind the
    // previous panel until some unrelated refresh happened to run, which is
    // why opening a tool looked like it did nothing.
    refreshWindowLayout();
    return true;
  }

  function restoreMobilePanelAfterDialog(entry) {
    if (!isStackedMode() || !entry?.element?.classList.contains("dialog-window") || mobileActivePanelId !== entry.id) return false;
    const returnPanelId = mobileDialogReturnPanels.get(entry.id);
    mobileDialogReturnPanels.delete(entry.id);
    const returnPanel = windows.get(returnPanelId);
    if (returnPanel && returnPanel !== entry && !isHiddenEntry(returnPanel)) mobileActivePanelId = returnPanel.id;
    else mobileActivePanelId = "window-main";
    return true;
  }

  function getWindowCloseControl(entry) {
    if (!entry?.element) return null;
    const control = entry.element.querySelector('[data-win-action="close"]');
    if (!(control instanceof HTMLButtonElement)) return null;
    if (control.disabled || control.hidden || control.getAttribute("aria-disabled") === "true") return null;
    return control;
  }

  function closeMobilePanelEntry(entry) {
    const closeControl = getWindowCloseControl(entry);
    if (!closeControl) return false;
    closeControl.click();
    return true;
  }

  function renderMobilePanelTabs(entries, activeId) {
    const host = refs.windows.panelTabs;
    if (!host) return;
    const signature = `${entries.map((entry) => entry.id).join("|")}::${activeId}`;
    if (host.dataset.signature === signature) return;
    host.dataset.signature = signature;
    host.innerHTML = "";
    entries.forEach((entry) => {
      const label = translateText(getMobilePanelLabel(entry));
      const isTool = entry.kind === "tool";
      const isClosable = Boolean(getWindowCloseControl(entry));
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = `panel-tab-btn${entry.id === activeId ? " active" : ""}${isTool ? " panel-tab-tool" : ""}${isClosable ? " panel-tab-closable" : ""}`;
      tab.dataset.panel = entry.id;
      tab.dataset.closable = isClosable ? "true" : "false";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", entry.id === activeId ? "true" : "false");
      tab.tabIndex = entry.id === activeId ? 0 : -1;
      // The glyph carries the meaning visually; the name stays as the
      // accessible name and as the tooltip.
      tab.setAttribute("aria-label", label);
      tab.title = label;

      const icon = document.createElement("span");
      icon.className = "panel-tab-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = MOBILE_PANEL_ICONS[entry.id] || MOBILE_PANEL_TOOL_ICON;
      tab.appendChild(icon);

      // Several tools can be open at once, so those keep a name beside the icon.
      if (isTool) {
        const text = document.createElement("span");
        text.className = "panel-tab-text";
        text.textContent = label;
        tab.appendChild(text);
      }

      tab.addEventListener("click", () => {
        setMobilePanel(entry.id);
        const selectedTab = Array.from(host.querySelectorAll('[role="tab"]'))
          .find((candidate) => candidate.dataset.panel === entry.id);
        selectedTab?.focus({ preventScroll: true });
      });
      tab.addEventListener("keydown", (event) => {
        handleHorizontalTabKeydown(event, () => host.querySelectorAll('[role="tab"]'), (next, nextIndex) => {
          setMobilePanel(next.dataset.panel);
          host.querySelectorAll('[role="tab"]')[nextIndex]?.focus();
        });
      });
      tab.addEventListener("contextmenu", (event) => {
        const contextMenu = window.WebMarsFileManager;
        const items = [{ id: "show", label: translateText("Show") }];
        if (isClosable) items.push({ id: "close", label: translateText("Close") });
        event.preventDefault();
        contextMenu.openContextMenu(items, contextMenu.contextMenuPosition(event, tab), (id) => {
          if (id === "close") closeMobilePanelEntry(entry);
          else setMobilePanel(entry.id);
        }, label, tab);
      });
      host.appendChild(tab);
    });
  }

  function layoutMobilePanels() {
    applyResponsiveClasses();
    const entries = getMobilePanelEntries();
    if (!entries.some((entry) => entry.id === mobileActivePanelId)) {
      mobileActivePanelId = entries[0]?.id || "";
    }
    renderMobilePanelTabs(entries, mobileActivePanelId);

    const desktopRect = getDesktopRect();
    entries.forEach((entry) => {
      const active = entry.id === mobileActivePanelId;
      entry.element.classList.toggle("mobile-panel-hidden", !active);
      if (!active) return;
      // The active panel fills the desktop area exactly; CSS pins it to the
      // edges, so only the height needs to follow the measured viewport.
      entry.element.style.left = "0px";
      entry.element.style.top = "0px";
      entry.element.style.width = px(Math.max(0, desktopRect.width));
      entry.element.style.height = px(Math.max(0, desktopRect.height));
    });
    windows.forEach((entry) => {
      if (entries.includes(entry)) return;
      // A pane lent to Execute is deliberately absent from the tab list. Keep
      // its now-empty native window hidden instead of exposing an empty panel.
      entry.element.classList.toggle("mobile-panel-hidden", entry.element.classList.contains("pane-on-loan"));
    });
    desktop.style.height = "";
  }

  function refreshWindowLayout() {
    sharedSplittersFrame = null;
    clearSharedSplitters();
    applyResponsiveClasses();
    if (isStackedMode()) {
      windows.forEach((entry) => {
        if (!entry || entry.kind !== "tool") return;
        entry.element.style.minWidth = "0px";
      });
      layoutStackedWindows();
      return;
    }
    windows.forEach((entry) => entry.element.classList.remove("mobile-panel-hidden"));
    windows.forEach((entry) => {
      clearStackedToolZoom(entry);
      if (entry.kind !== "tool") return;
      if (entry.desktopMinWidth > 0) entry.element.style.minWidth = `${Math.round(entry.desktopMinWidth)}px`;
      else entry.element.style.removeProperty("min-width");
      if (entry.desktopMinHeight > 0) entry.element.style.minHeight = `${Math.round(entry.desktopMinHeight)}px`;
      else entry.element.style.removeProperty("min-height");
    });
    desktop.style.height = "";
    refreshSharedSplitters();
  }

  function clearStackedToolZoom(entry) {
    if (!entry || entry.kind !== "tool") return;
    const content = entry.element.querySelector(".window-content");
    if (!(content instanceof HTMLElement)) return;
    content.style.removeProperty("zoom");
    entry.element.classList.remove("stacked-tool-zoomed");
  }

  function applySnapToMetrics(entry, baseMetrics, directions = "", excludeIds = null) {
    const metrics = clampMetrics(entry, baseMetrics);
    const desktopRect = getDesktopRect();
    const isMoveOperation = directions === "move";
    const hasWest = !isMoveOperation && directions.includes("w");
    const hasEast = !isMoveOperation && directions.includes("e");
    const hasNorth = !isMoveOperation && directions.includes("n");
    const hasSouth = !isMoveOperation && directions.includes("s");
    const targets = [...windows.values()].filter((candidate) => {
      if (candidate === entry || !isVisibleEntry(candidate)) return false;
      if (excludeIds && excludeIds.has(candidate.id)) return false;
      return true;
    });

    const current = {
      left: metrics.left,
      top: metrics.top,
      width: metrics.width,
      height: metrics.height
    };

    const currentRight = () => current.left + current.width;
    const currentBottom = () => current.top + current.height;

    const moveLeft = isMoveOperation || hasWest;
    const moveRight = isMoveOperation || hasEast;
    const moveTop = isMoveOperation || hasNorth;
    const moveBottom = isMoveOperation || hasSouth;
    const originalLeft = current.left;
    const originalRight = currentRight();
    const originalTop = current.top;
    const originalBottom = currentBottom();

    const chooseClosestSnap = (candidates) => {
      let best = null;
      candidates.forEach((candidate) => {
        if (!candidate || !Number.isFinite(candidate.distance) || candidate.distance > SNAP_DISTANCE_PX) return;
        if (!best || candidate.distance < best.distance) best = candidate;
      });
      return best;
    };

    const snapLeftTo = (targetLeft) => {
      if (hasWest && !hasEast) {
        const nextWidth = currentRight() - targetLeft;
        if (nextWidth >= getMinSize(entry).minWidth) {
          current.left = targetLeft;
          current.width = nextWidth;
        }
        return;
      }
      current.left = targetLeft;
    };

    const snapRightTo = (targetRight) => {
      if (hasEast && !hasWest) {
        current.width = Math.max(getMinSize(entry).minWidth, targetRight - current.left);
        return;
      }
      current.left = targetRight - current.width;
    };

    const snapTopTo = (targetTop) => {
      if (hasNorth && !hasSouth) {
        const nextHeight = currentBottom() - targetTop;
        if (nextHeight >= getMinSize(entry).minHeight) {
          current.top = targetTop;
          current.height = nextHeight;
        }
        return;
      }
      current.top = targetTop;
    };

    const snapBottomTo = (targetBottom) => {
      if (hasSouth && !hasNorth) {
        current.height = Math.max(getMinSize(entry).minHeight, targetBottom - current.top);
        return;
      }
      current.top = targetBottom - current.height;
    };

    const leftCandidates = [];
    const rightCandidates = [];
    const topCandidates = [];
    const bottomCandidates = [];

    if (!isMoveOperation) {
      if (moveLeft) leftCandidates.push({ target: 0, distance: Math.abs(originalLeft) });
      if (moveRight) rightCandidates.push({ target: desktopRect.width, distance: Math.abs(desktopRect.width - originalRight) });
      if (moveTop) topCandidates.push({ target: 0, distance: Math.abs(originalTop) });
      if (moveBottom) bottomCandidates.push({ target: desktopRect.height, distance: Math.abs(desktopRect.height - originalBottom) });
    }

    targets.forEach((targetEntry) => {
      const target = readWindowMetrics(targetEntry);
      const targetLeft = target.left;
      const targetRight = target.left + target.width;
      const targetTop = target.top;
      const targetBottom = target.top + target.height;

      if (moveLeft || moveRight) {
        const verticalOverlap = overlapSize(originalTop, originalBottom, targetTop, targetBottom);
        const enoughVerticalOverlap = isMoveOperation ? verticalOverlap >= MOVE_SNAP_MIN_SPAN_PX : verticalOverlap > 0;
        if (enoughVerticalOverlap) {
          if (moveLeft) {
            leftCandidates.push({ target: targetLeft, distance: Math.abs(originalLeft - targetLeft) });
            leftCandidates.push({ target: targetRight, distance: Math.abs(originalLeft - targetRight) });
          }
          if (moveRight) {
            rightCandidates.push({ target: targetLeft, distance: Math.abs(originalRight - targetLeft) });
            rightCandidates.push({ target: targetRight, distance: Math.abs(originalRight - targetRight) });
          }
        }
      }

      if (moveTop || moveBottom) {
        const horizontalOverlap = overlapSize(originalLeft, originalRight, targetLeft, targetRight);
        const enoughHorizontalOverlap = isMoveOperation ? horizontalOverlap >= MOVE_SNAP_MIN_SPAN_PX : horizontalOverlap > 0;
        if (enoughHorizontalOverlap) {
          if (moveTop) {
            topCandidates.push({ target: targetTop, distance: Math.abs(originalTop - targetTop) });
            topCandidates.push({ target: targetBottom, distance: Math.abs(originalTop - targetBottom) });
          }
          if (moveBottom) {
            bottomCandidates.push({ target: targetTop, distance: Math.abs(originalBottom - targetTop) });
            bottomCandidates.push({ target: targetBottom, distance: Math.abs(originalBottom - targetBottom) });
          }
        }
      }
    });

    if (isMoveOperation) {
      const horizontalSnap = chooseClosestSnap([
        ...leftCandidates.map((candidate) => ({ axis: "left", ...candidate })),
        ...rightCandidates.map((candidate) => ({ axis: "right", ...candidate }))
      ]);
      const verticalSnap = chooseClosestSnap([
        ...topCandidates.map((candidate) => ({ axis: "top", ...candidate })),
        ...bottomCandidates.map((candidate) => ({ axis: "bottom", ...candidate }))
      ]);

      if (horizontalSnap) {
        if (horizontalSnap.axis === "left") snapLeftTo(horizontalSnap.target);
        else snapRightTo(horizontalSnap.target);
      }
      if (verticalSnap) {
        if (verticalSnap.axis === "top") snapTopTo(verticalSnap.target);
        else snapBottomTo(verticalSnap.target);
      }
      return clampMetrics(entry, current);
    }

    const leftSnap = moveLeft ? chooseClosestSnap(leftCandidates) : null;
    const rightSnap = moveRight ? chooseClosestSnap(rightCandidates) : null;
    const topSnap = moveTop ? chooseClosestSnap(topCandidates) : null;
    const bottomSnap = moveBottom ? chooseClosestSnap(bottomCandidates) : null;

    if (leftSnap && (!rightSnap || leftSnap.distance <= rightSnap.distance)) snapLeftTo(leftSnap.target);
    else if (rightSnap) snapRightTo(rightSnap.target);

    if (topSnap && (!bottomSnap || topSnap.distance <= bottomSnap.distance)) snapTopTo(topSnap.target);
    else if (bottomSnap) snapBottomTo(bottomSnap.target);

    return clampMetrics(entry, current);
  }

  function clampWindow(entry, clampSize = false, persistNormalized = true) {
    if (!entry || entry.maximized) return;
    const metrics = readWindowMetrics(entry);
    const nextMetrics = clampSize ? clampMetrics(entry, metrics) : metrics;
    setWindowMetrics(entry, nextMetrics, persistNormalized);
  }

  function canUseDesktopLinkedResize(entry) {
    if (!entry || isStackedMode()) return false;
    if (entry.kind !== "native") return false;
    if (!DESKTOP_LINKED_RESIZE_IDS.has(entry.id)) return false;
    if (entry.maximized || entry.minimized || isHiddenEntry(entry)) return false;
    return true;
  }

  function edgeNodeKey(windowId, edge) {
    return `${windowId}:${edge}`;
  }

  function parseEdgeNodeKey(key) {
    const separator = String(key).lastIndexOf(":");
    if (separator <= 0) return null;
    return {
      id: key.slice(0, separator),
      edge: key.slice(separator + 1)
    };
  }

  function getEdgeCoordinate(metrics, edge) {
    if (edge === "w") return metrics.left;
    if (edge === "e") return metrics.left + metrics.width;
    if (edge === "n") return metrics.top;
    return metrics.top + metrics.height;
  }

  function edgesCanClampTogether(aMetrics, aEdge, bMetrics, bEdge) {
    const aVertical = aEdge === "w" || aEdge === "e";
    const bVertical = bEdge === "w" || bEdge === "e";
    if (aVertical !== bVertical) return false;

    if (aVertical) {
      const oppositeSides = (aEdge === "e" && bEdge === "w") || (aEdge === "w" && bEdge === "e");
      if (!oppositeSides) return false;
      if (!nearlyLinkedEdge(getEdgeCoordinate(aMetrics, aEdge), getEdgeCoordinate(bMetrics, bEdge))) return false;
      const overlap = overlapSize(
        aMetrics.top,
        aMetrics.top + aMetrics.height,
        bMetrics.top,
        bMetrics.top + bMetrics.height
      );
      return overlap >= SHARED_SPLITTER_MIN_SPAN_PX;
    }

    const oppositeSides = (aEdge === "s" && bEdge === "n") || (aEdge === "n" && bEdge === "s");
    if (!oppositeSides) return false;
    if (!nearlyLinkedEdge(getEdgeCoordinate(aMetrics, aEdge), getEdgeCoordinate(bMetrics, bEdge))) return false;
    const overlap = overlapSize(
      aMetrics.left,
      aMetrics.left + aMetrics.width,
      bMetrics.left,
      bMetrics.left + bMetrics.width
    );
    return overlap >= SHARED_SPLITTER_MIN_SPAN_PX;
  }

  function connectEdgeNodes(adjacency, fromKey, toKey) {
    if (!adjacency.has(fromKey)) adjacency.set(fromKey, new Set());
    if (!adjacency.has(toKey)) adjacency.set(toKey, new Set());
    adjacency.get(fromKey).add(toKey);
    adjacency.get(toKey).add(fromKey);
  }

  function collectConnectedEdgeNodes(adjacency, startKey) {
    if (!adjacency.has(startKey)) return [];
    const visited = new Set([startKey]);
    const queue = [startKey];
    while (queue.length) {
      const current = queue.shift();
      const neighbors = adjacency.get(current);
      if (!neighbors) continue;
      neighbors.forEach((neighbor) => {
        if (visited.has(neighbor)) return;
        visited.add(neighbor);
        queue.push(neighbor);
      });
    }
    return [...visited];
  }

  function shiftMetricsEdge(metrics, edge, delta) {
    if (!metrics || !Number.isFinite(delta) || delta === 0) return;
    if (edge === "w") {
      metrics.left += delta;
      metrics.width -= delta;
      return;
    }
    if (edge === "e") {
      metrics.width += delta;
      return;
    }
    if (edge === "n") {
      metrics.top += delta;
      metrics.height -= delta;
      return;
    }
    metrics.height += delta;
  }

  function buildLinkedResizeState(entry, direction) {
    if (!canUseDesktopLinkedResize(entry)) return null;
    const edges = new Set(direction.split(""));
    if (!edges.size) return null;

    const startMetricsById = {};
    DESKTOP_NATIVE_ORDER.forEach((id) => {
      const target = windows.get(id);
      if (!target || target.maximized || target.minimized || isHiddenEntry(target)) return;
      startMetricsById[id] = readWindowMetrics(target);
    });
    if (!startMetricsById[entry.id]) return null;

    const sourceStart = startMetricsById[entry.id];
    const adjacency = new Map();
    const ids = Object.keys(startMetricsById);
    ids.forEach((id) => {
      ["w", "e", "n", "s"].forEach((edge) => {
        const key = edgeNodeKey(id, edge);
        if (!adjacency.has(key)) adjacency.set(key, new Set());
      });
    });

    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const idA = ids[i];
        const idB = ids[j];
        const metricsA = startMetricsById[idA];
        const metricsB = startMetricsById[idB];
        const pairs = [
          ["e", "w"],
          ["w", "e"],
          ["s", "n"],
          ["n", "s"]
        ];
        pairs.forEach(([edgeA, edgeB]) => {
          if (!edgesCanClampTogether(metricsA, edgeA, metricsB, edgeB)) return;
          connectEdgeNodes(
            adjacency,
            edgeNodeKey(idA, edgeA),
            edgeNodeKey(idB, edgeB)
          );
        });
      }
    }

    const sourceEdges = [...edges].filter((edge) => ["w", "e", "n", "s"].includes(edge));
    if (!sourceEdges.length) return null;

    const edgeGroups = sourceEdges.map((sourceEdge) => {
      const sourceKey = edgeNodeKey(entry.id, sourceEdge);
      const nodes = collectConnectedEdgeNodes(adjacency, sourceKey);
      return {
        sourceEdge,
        nodes
      };
    }).filter((group) => group.nodes.length > 0);
    if (!edgeGroups.length) return null;

    return {
      sourceId: entry.id,
      sourceDirection: direction,
      sourceStart,
      startMetricsById,
      edgeGroups
    };
  }

  function getLinkedResizeWindowIds(linkedResize) {
    if (!linkedResize?.edgeGroups?.length) return null;
    const ids = new Set();
    linkedResize.edgeGroups.forEach((group) => {
      (group.nodes || []).forEach((nodeKey) => {
        const parsed = parseEdgeNodeKey(nodeKey);
        if (parsed?.id) ids.add(parsed.id);
      });
    });
    return ids.size ? ids : null;
  }

  function computeLinkedDeltaRange(linkedResize, sourceEdge) {
    if (!linkedResize?.edgeGroups?.length) return null;
    const group = linkedResize.edgeGroups.find((entry) => entry.sourceEdge === sourceEdge);
    if (!group) return null;
    const desktopRect = getDesktopRect();
    let minDelta = -Infinity;
    let maxDelta = Infinity;
    group.nodes.forEach((nodeKey) => {
      const parsed = parseEdgeNodeKey(nodeKey);
      if (!parsed) return;
      const target = windows.get(parsed.id);
      const start = linkedResize.startMetricsById[parsed.id];
      if (!target || !start || !canUseDesktopLinkedResize(target)) return;
      const { minWidth, minHeight } = getMinSize(target);
      const effMinW = desktopRect.width > 0 ? Math.min(minWidth, desktopRect.width) : minWidth;
      const effMinH = desktopRect.height > 0 ? Math.min(minHeight, desktopRect.height) : minHeight;
      if (parsed.edge === "w") {
        minDelta = Math.max(minDelta, -start.left);
        maxDelta = Math.min(maxDelta, start.width - effMinW);
      } else if (parsed.edge === "e") {
        minDelta = Math.max(minDelta, effMinW - start.width);
        if (desktopRect.width > 0) {
          maxDelta = Math.min(maxDelta, desktopRect.width - (start.left + start.width));
        }
      } else if (parsed.edge === "n") {
        minDelta = Math.max(minDelta, -start.top);
        maxDelta = Math.min(maxDelta, start.height - effMinH);
      } else if (parsed.edge === "s") {
        minDelta = Math.max(minDelta, effMinH - start.height);
        if (desktopRect.height > 0) {
          maxDelta = Math.min(maxDelta, desktopRect.height - (start.top + start.height));
        }
      }
    });
    if (!Number.isFinite(minDelta)) minDelta = -Infinity;
    if (!Number.isFinite(maxDelta)) maxDelta = Infinity;
    if (minDelta > maxDelta) return { min: 0, max: 0 };
    return { min: minDelta, max: maxDelta };
  }

  function clampSourceMetricsForLinkedResize(linkedResize, sourceMetrics) {
    if (!linkedResize || !sourceMetrics) return sourceMetrics;
    const clamped = { ...sourceMetrics };
    const start = linkedResize.sourceStart;
    linkedResize.edgeGroups.forEach((group) => {
      const range = computeLinkedDeltaRange(linkedResize, group.sourceEdge);
      if (!range) return;
      if (group.sourceEdge === "w") {
        const rawDelta = clamped.left - start.left;
        const delta = Math.max(range.min, Math.min(range.max, rawDelta));
        clamped.left = start.left + delta;
        clamped.width = start.width - delta;
      } else if (group.sourceEdge === "e") {
        const rawDelta = (clamped.left + clamped.width) - (start.left + start.width);
        const delta = Math.max(range.min, Math.min(range.max, rawDelta));
        clamped.width = start.width + delta;
      } else if (group.sourceEdge === "n") {
        const rawDelta = clamped.top - start.top;
        const delta = Math.max(range.min, Math.min(range.max, rawDelta));
        clamped.top = start.top + delta;
        clamped.height = start.height - delta;
      } else if (group.sourceEdge === "s") {
        const rawDelta = (clamped.top + clamped.height) - (start.top + start.height);
        const delta = Math.max(range.min, Math.min(range.max, rawDelta));
        clamped.height = start.height + delta;
      }
    });
    return clamped;
  }

  function applyLinkedResizeState(linkedResize, sourceMetrics) {
    if (!linkedResize || !sourceMetrics) return;
    const sourceStart = linkedResize.sourceStart;
    const delta = {
      w: sourceMetrics.left - sourceStart.left,
      e: (sourceMetrics.left + sourceMetrics.width) - (sourceStart.left + sourceStart.width),
      n: sourceMetrics.top - sourceStart.top,
      s: (sourceMetrics.top + sourceMetrics.height) - (sourceStart.top + sourceStart.height)
    };

    const nextById = {};
    Object.entries(linkedResize.startMetricsById).forEach(([id, metrics]) => {
      nextById[id] = { ...metrics };
    });

    linkedResize.edgeGroups.forEach((group) => {
      const d = delta[group.sourceEdge] || 0;
      if (!d) return;
      group.nodes.forEach((nodeKey) => {
        const parsed = parseEdgeNodeKey(nodeKey);
        if (!parsed) return;
        if (parsed.id === linkedResize.sourceId && parsed.edge === group.sourceEdge) return;
        const target = windows.get(parsed.id);
        if (!canUseDesktopLinkedResize(target)) return;
        const next = nextById[parsed.id];
        if (!next) return;
        shiftMetricsEdge(next, parsed.edge, d);
      });
    });

    Object.entries(nextById).forEach(([id, metrics]) => {
      if (id === linkedResize.sourceId) return;
      const target = windows.get(id);
      if (!canUseDesktopLinkedResize(target)) return;
      const clamped = clampMetrics(target, metrics);
      setWindowMetrics(target, clamped, false);
    });
  }

  function clampDialogPosition(entry) {
    if (!entry || !entry.element.classList.contains("dialog-window")) return false;
    const desktopRect = getDesktopRect();
    if (!(desktopRect.width > 0) || !(desktopRect.height > 0)) return false;
    const metrics = readWindowMetrics(entry);
    const width = Number.isFinite(metrics.width) ? metrics.width : 0;
    const height = Number.isFinite(metrics.height) ? metrics.height : 0;
    const leftLimit = Math.max(0, desktopRect.width - Math.min(width, desktopRect.width));
    const topLimit = Math.max(0, desktopRect.height - Math.min(height, desktopRect.height));
    entry.element.style.left = px(Math.max(0, Math.min(leftLimit, metrics.left)));
    entry.element.style.top = px(Math.max(0, Math.min(topLimit, metrics.top)));
    return true;
  }

  function releasePointerCaptureSafe(target, pointerId) {
    if (!target || typeof target.releasePointerCapture !== "function" || pointerId === undefined) return;
    try {
      if (typeof target.hasPointerCapture !== "function" || target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
    } catch {}
  }

  function setPointerCaptureSafe(target, pointerId) {
    if (!target || typeof target.setPointerCapture !== "function" || pointerId === undefined) return;
    try {
      target.setPointerCapture(pointerId);
    } catch {}
  }

  function stopAllWindowInteractions() {
    stopDragging();
    stopResizing();
    stopSharedSplitterDragging();
    document.body.classList.remove("window-interaction-active");
    document.body.style.cursor = "";
  }

  window.addEventListener("blur", stopAllWindowInteractions);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") stopAllWindowInteractions();
  });

  function onPointerMove(event) {
    if (!dragging) return;
    if (dragging.pointerId !== undefined && event.pointerId !== dragging.pointerId) return;
    if (event.pointerType === "mouse" && typeof event.buttons === "number" && (event.buttons & 1) === 0) {
      stopDragging(event);
      return;
    }
    const activeEntry = dragging.entry;
    if (!activeEntry || activeEntry.maximized) return;
    if (isStackedMode() && isStackedFlowEntry(activeEntry)) return;
    const dx = event.clientX - dragging.startX;
    const dy = event.clientY - dragging.startY;
    if (!dragging.moved && Math.max(Math.abs(dx), Math.abs(dy)) < 3) return;
    dragging.moved = true;
    dragging.lastAltKey = Boolean(event.altKey);
    const metrics = readWindowMetrics(activeEntry);
    const rawNext = {
      left: dragging.startLeft + dx,
      top: dragging.startTop + dy,
      width: metrics.width,
      height: metrics.height
    };
    const nextMetrics = event.altKey
      ? clampMetrics(activeEntry, rawNext)
      : applySnapToMetrics(activeEntry, rawNext, "move");
    setWindowMetrics(activeEntry, nextMetrics, false);
  }

  function stopDragging() {
    if (!dragging) return;
    const state = dragging;
    const activeEntry = state.entry;
    dragging = null;
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", stopDragging);
    document.removeEventListener("pointercancel", stopDragging);
    releasePointerCaptureSafe(state.captureTarget, state.pointerId);
    document.body.classList.remove("window-interaction-active");
    document.body.style.cursor = "";
    if (!activeEntry) return;
    activeEntry.element.classList.remove("window-dragging");
    try {
      if (state.moved) {
        clampWindow(activeEntry, true, true);
      }
    } finally {
      scheduleSharedSplitterRefresh();
      if (!isStackedMode()) scheduleDesktopLayoutSave(80);
    }
  }

  function onResizePointerMove(event) {
    if (!resizing) return;
    if (resizing.pointerId !== undefined && event.pointerId !== resizing.pointerId) return;
    if (event.pointerType === "mouse" && typeof event.buttons === "number" && (event.buttons & 1) === 0) {
      stopResizing();
      return;
    }
    if (isStackedMode() && isStackedFlowEntry(resizing.entry)) return;
    const dx = event.clientX - resizing.startX;
    const dy = event.clientY - resizing.startY;
    const start = resizing.startMetrics;
    const directions = resizing.direction;
    resizing.lastAltKey = Boolean(event.altKey);
    const next = {
      left: start.left,
      top: start.top,
      width: start.width,
      height: start.height
    };

    const desktopRect = getDesktopRect();
    const { minWidth, minHeight } = getMinSize(resizing.entry);
    const effMinW = desktopRect.width > 0 ? Math.min(minWidth, desktopRect.width) : minWidth;
    const effMinH = desktopRect.height > 0 ? Math.min(minHeight, desktopRect.height) : minHeight;

    if (directions.includes("e")) next.width = start.width + dx;
    if (directions.includes("s")) next.height = start.height + dy;
    if (directions.includes("w")) {
      const rightEdge = start.left + start.width;
      const maxWidth = Math.max(effMinW, rightEdge);
      next.width = Math.max(effMinW, Math.min(maxWidth, start.width - dx));
      next.left = rightEdge - next.width;
    }
    if (directions.includes("n")) {
      const bottomEdge = start.top + start.height;
      const maxHeight = Math.max(effMinH, bottomEdge);
      next.height = Math.max(effMinH, Math.min(maxHeight, start.height - dy));
      next.top = bottomEdge - next.height;
    }

    if (next.height !== start.height && resizing.entry.element.classList.contains("interaction-dialog")) {
      resizing.entry.element.classList.add("dialog-user-sized");
    }
    const activeLinked = !event.altKey ? resizing.linkedResize : null;
    const linkedExcludeIds = activeLinked ? getLinkedResizeWindowIds(activeLinked) : null;
    let nextMetrics = event.altKey
      ? clampMetrics(resizing.entry, next)
      : applySnapToMetrics(resizing.entry, next, directions, linkedExcludeIds);
    if (activeLinked) {
      nextMetrics = clampSourceMetricsForLinkedResize(activeLinked, nextMetrics);
    }
    setWindowMetrics(resizing.entry, nextMetrics, false);
    if (activeLinked) {
      applyLinkedResizeState(activeLinked, nextMetrics);
    }
  }

  function stopResizing() {
    if (!resizing) return;
    const state = resizing;
    resizing = null;
    document.removeEventListener("pointermove", onResizePointerMove);
    document.removeEventListener("pointerup", stopResizing);
    document.removeEventListener("pointercancel", stopResizing);
    releasePointerCaptureSafe(state.captureTarget, state.pointerId);
    document.body.classList.remove("window-interaction-active");
    document.body.style.cursor = "";
    if (!state.entry) return;
    state.entry.element.classList.remove("window-dragging");
    try {
      const activeLinked = !state.lastAltKey ? state.linkedResize : null;
      if (!isStackedMode() && !state.lastAltKey) {
        const excludeIds = activeLinked ? getLinkedResizeWindowIds(activeLinked) : null;
        let snapped = applySnapToMetrics(state.entry, readWindowMetrics(state.entry), state.direction, excludeIds);
        if (activeLinked) {
          snapped = clampSourceMetricsForLinkedResize(activeLinked, snapped);
          setWindowMetrics(state.entry, snapped, true);
          applyLinkedResizeState(activeLinked, snapped);
        } else {
          setWindowMetrics(state.entry, snapped, true);
        }
      }
      clampWindow(state.entry, true, true);
      if (activeLinked) {
        const linkedIds = getLinkedResizeWindowIds(activeLinked);
        linkedIds?.forEach((id) => {
          if (id === state.entry.id) return;
          const target = windows.get(id);
          if (target) clampWindow(target, true, true);
        });
      }
    } finally {
      scheduleSharedSplitterRefresh();
      if (!isStackedMode()) scheduleDesktopLayoutSave(80);
    }
  }

  function onSharedSplitterPointerMove(event) {
    if (!sharedDragging) return;
    if (sharedDragging.pointerId !== undefined && event.pointerId !== sharedDragging.pointerId) return;
    if (event.pointerType === "mouse" && typeof event.buttons === "number" && (event.buttons & 1) === 0) {
      stopSharedSplitterDragging();
      return;
    }
    const delta = sharedDragging.orientation === "vertical"
      ? (event.clientX - sharedDragging.startPointer)
      : (event.clientY - sharedDragging.startPointer);

    if (isStackedMode() && sharedDragging.orientation === "horizontal") {
      if (sharedDragging.first.minimized || sharedDragging.second.minimized) return;
      const firstMinHeight = getStackedMinHeight(sharedDragging.first);
      const secondMinHeight = getStackedMinHeight(sharedDragging.second);
      const totalHeight = sharedDragging.firstStart.height + sharedDragging.secondStart.height;
      const nextFirstHeight = Math.max(firstMinHeight, Math.min(totalHeight - secondMinHeight, sharedDragging.firstStart.height + delta));
      const nextSecondHeight = Math.max(secondMinHeight, totalHeight - nextFirstHeight);
      sharedDragging.first.stackedHeight = nextFirstHeight;
      sharedDragging.second.stackedHeight = nextSecondHeight;
      sharedDragging.first.stackedExpandedHeight = nextFirstHeight;
      sharedDragging.second.stackedExpandedHeight = nextSecondHeight;
      sharedDragging.first.stackedUserSized = true;
      sharedDragging.second.stackedUserSized = true;
      sharedDragging.first.stackedMaximized = false;
      sharedDragging.second.stackedMaximized = false;
      layoutStackedWindows(false);
      clearSharedSplitters();
      const entries = getStackedEntries();
      for (let index = 0; index < entries.length - 1; index += 1) {
        const first = entries[index];
        const second = entries[index + 1];
        const firstMetrics = readWindowMetrics(first);
        const secondMetrics = readWindowMetrics(second);
        const boundary = (firstMetrics.top + firstMetrics.height + secondMetrics.top) / 2;
        createSharedSplitter("horizontal", first, second, {
          left: 0,
          top: boundary - (SHARED_SPLITTER_THICKNESS_PX / 2),
          width: Math.max(firstMetrics.width, secondMetrics.width),
          height: SHARED_SPLITTER_THICKNESS_PX
        });
      }
      return;
    }

    if (sharedDragging.linkedResize && !isStackedMode()) {
      const sourceEdge = sharedDragging.orientation === "vertical" ? "e" : "s";
      const range = computeLinkedDeltaRange(sharedDragging.linkedResize, sourceEdge);
      const clampedDelta = range ? Math.max(range.min, Math.min(range.max, delta)) : delta;
      const start = sharedDragging.linkedResize.sourceStart;
      const sourceMetrics = sharedDragging.orientation === "vertical"
        ? { left: start.left, top: start.top, width: start.width + clampedDelta, height: start.height }
        : { left: start.left, top: start.top, width: start.width, height: start.height + clampedDelta };
      setWindowMetrics(sharedDragging.first, sourceMetrics, false);
      applyLinkedResizeState(sharedDragging.linkedResize, sourceMetrics);
      if (sharedDragging.captureTarget?.style) {
        if (sharedDragging.orientation === "vertical") {
          const boundary = sourceMetrics.left + sourceMetrics.width;
          sharedDragging.captureTarget.style.left = px(boundary - (SHARED_SPLITTER_THICKNESS_PX / 2));
        } else {
          const boundary = sourceMetrics.top + sourceMetrics.height;
          sharedDragging.captureTarget.style.top = px(boundary - (SHARED_SPLITTER_THICKNESS_PX / 2));
        }
      }
      return;
    }

    const firstStart = sharedDragging.firstStart;
    const secondStart = sharedDragging.secondStart;
    const firstMin = getMinSize(sharedDragging.first).minWidth;
    const secondMin = getMinSize(sharedDragging.second).minWidth;
    const firstMinHeight = getMinSize(sharedDragging.first).minHeight;
    const secondMinHeight = getMinSize(sharedDragging.second).minHeight;

    if (sharedDragging.orientation === "vertical") {
      const boundaryStart = firstStart.left + firstStart.width;
      const minBoundary = firstStart.left + firstMin;
      const maxBoundary = secondStart.left + secondStart.width - secondMin;
      const boundary = Math.max(minBoundary, Math.min(maxBoundary, boundaryStart + delta));
      setWindowMetrics(sharedDragging.first, {
        left: firstStart.left,
        top: firstStart.top,
        width: boundary - firstStart.left,
        height: firstStart.height
      }, false);
      setWindowMetrics(sharedDragging.second, {
        left: boundary,
        top: secondStart.top,
        width: (secondStart.left + secondStart.width) - boundary,
        height: secondStart.height
      }, false);
      if (sharedDragging.captureTarget?.style) {
        sharedDragging.captureTarget.style.left = px(boundary - (SHARED_SPLITTER_THICKNESS_PX / 2));
      }
      return;
    }

    const boundaryStart = firstStart.top + firstStart.height;
    const minBoundary = firstStart.top + firstMinHeight;
    const maxBoundary = secondStart.top + secondStart.height - secondMinHeight;
    const boundary = Math.max(minBoundary, Math.min(maxBoundary, boundaryStart + delta));
    setWindowMetrics(sharedDragging.first, {
      left: firstStart.left,
      top: firstStart.top,
      width: firstStart.width,
      height: boundary - firstStart.top
    }, false);
    setWindowMetrics(sharedDragging.second, {
      left: secondStart.left,
      top: boundary,
      width: secondStart.width,
      height: (secondStart.top + secondStart.height) - boundary
    }, false);
    if (sharedDragging.captureTarget?.style) {
      sharedDragging.captureTarget.style.top = px(boundary - (SHARED_SPLITTER_THICKNESS_PX / 2));
    }
  }

  function stopSharedSplitterDragging() {
    if (!sharedDragging) return;
    const state = sharedDragging;
    sharedDragging = null;
    document.removeEventListener("pointermove", onSharedSplitterPointerMove);
    document.removeEventListener("pointerup", stopSharedSplitterDragging);
    document.removeEventListener("pointercancel", stopSharedSplitterDragging);
    releasePointerCaptureSafe(state.captureTarget, state.pointerId);
    document.body.classList.remove("window-interaction-active");
    document.body.style.cursor = "";
    try {
      if (isStackedMode() && state.orientation === "horizontal") {
        layoutStackedWindows(true);
      } else if (state.linkedResize) {
        const linkedIds = getLinkedResizeWindowIds(state.linkedResize);
        if (linkedIds?.size) {
          linkedIds.forEach((id) => {
            const target = windows.get(id);
            if (target) clampWindow(target, true, true);
          });
        } else {
          clampWindow(state.first, true, true);
          clampWindow(state.second, true, true);
        }
      } else {
        clampWindow(state.first, true, true);
        clampWindow(state.second, true, true);
      }
    } finally {
      scheduleSharedSplitterRefresh();
      if (!isStackedMode()) scheduleDesktopLayoutSave(100);
    }
  }

  function toggleMinimize(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;

    if (entry.minimized) {
      entry.minimized = false;
      entry.element.classList.remove("window-minimized");
      if (isStackedMode() && isStackedFlowEntry(entry)) {
        const fallbackHeight = STACKED_DEFAULT_HEIGHTS[entry.id] ?? getStackedMinHeight(entry);
        const restoredHeight = entry.stackedExpandedHeight > 0 ? entry.stackedExpandedHeight : fallbackHeight;
        entry.stackedHeight = Math.max(getStackedMinHeight(entry), restoredHeight);
        layoutStackedWindows(true);
      }
      clampWindow(entry, true, true);
      focus(windowId, { skipRestore: true });
      scheduleSharedSplitterRefresh();
      if (!isStackedMode()) scheduleDesktopLayoutSave(100);
      return;
    }

    if (entry.maximized) {
      toggleMaximize(windowId);
    }

    entry.minimized = true;
    entry.stackedMaximized = false;
    if (isStackedMode() && isStackedFlowEntry(entry)) {
      entry.stackedExpandedHeight = Math.max(getMinSize(entry).minHeight, readWindowMetrics(entry).height);
      entry.stackedHeight = getStackedCollapsedHeight(entry);
      layoutStackedWindows(true);
    }
    entry.element.classList.add("window-minimized");
    entry.element.classList.remove("window-maximized");
    if (activeWindowId === entry.id) {
      entry.element.classList.remove("window-active");
      promoteTopVisibleWindow(entry.id);
    }
    syncWindowControlLabels(entry);
    scheduleSharedSplitterRefresh();
    if (!isStackedMode()) scheduleDesktopLayoutSave(100);
  }

  function toggleMaximize(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;
    if (isStackedMode() && isStackedFlowEntry(entry)) {
      const canToggleStackedMaximize = entry.kind === "tool" || entry.id === "window-main";
      if (!canToggleStackedMaximize) return;
      if (entry.minimized) {
        entry.minimized = false;
        entry.element.classList.remove("window-minimized");
      }
      const minHeight = getStackedMinHeight(entry);
      const desktopRect = getDesktopRect();
      const mainFullHeight = Math.max(
        minHeight,
        Math.round(window.innerHeight - Math.max(0, desktopRect.top))
      );
      if (entry.stackedMaximized) {
        const fallbackHeight = STACKED_DEFAULT_HEIGHTS[entry.id] ?? minHeight;
        const restoredHeight = entry.stackedRestoreHeight > 0
          ? entry.stackedRestoreHeight
          : (entry.stackedExpandedHeight > 0 ? entry.stackedExpandedHeight : fallbackHeight);
        entry.stackedMaximized = false;
        entry.stackedHeight = Math.max(minHeight, restoredHeight);
        entry.stackedExpandedHeight = entry.stackedHeight;
      } else {
        const currentHeight = Math.max(minHeight, readWindowMetrics(entry).height);
        entry.stackedRestoreHeight = currentHeight;
        entry.stackedMaximized = true;
        entry.stackedHeight = entry.id === "window-main"
          ? mainFullHeight
          : Math.max(minHeight, Math.round(window.innerHeight * 0.72));
        entry.stackedExpandedHeight = entry.stackedHeight;
      }
      entry.element.classList.remove("window-maximized");
      layoutStackedWindows(true);
      focus(windowId, { skipRestore: true });
      scheduleSharedSplitterRefresh();
      return;
    }

    if (entry.maximized) {
      const bounds = entry.restoreBounds;
      entry.maximized = false;
      entry.element.classList.remove("window-maximized");
      if (bounds) {
        entry.element.style.left = `${bounds.left}px`;
        entry.element.style.top = `${bounds.top}px`;
        entry.element.style.width = `${bounds.width}px`;
        entry.element.style.height = `${bounds.height}px`;
      }
      clampWindow(entry, true, true);
      focus(windowId, { skipRestore: true });
      scheduleDesktopLayoutSave(100);
      return;
    }

    if (entry.minimized) {
      entry.minimized = false;
      entry.element.classList.remove("window-minimized");
    }

    const desktopRect = getDesktopRect();
    const rect = entry.element.getBoundingClientRect();
    const left = parseFloat(entry.element.style.left || `${rect.left - desktopRect.left}`);
    const top = parseFloat(entry.element.style.top || `${rect.top - desktopRect.top}`);
    const width = parseFloat(entry.element.style.width || `${rect.width}`);
    const height = parseFloat(entry.element.style.height || `${rect.height}`);

    entry.restoreBounds = { left, top, width, height };
    entry.stackedMaximized = false;
    entry.maximized = true;
    entry.element.classList.add("window-maximized");
    entry.element.style.left = "0px";
    entry.element.style.top = "0px";
    entry.element.style.width = `${Math.round(desktopRect.width)}px`;
    entry.element.style.height = `${Math.round(desktopRect.height)}px`;
    focus(windowId, { skipRestore: true });
    scheduleSharedSplitterRefresh();
    scheduleDesktopLayoutSave(100);
  }

  function bindDragging(entry) {
    const bar = entry.element.querySelector(".window-titlebar");
    if (!bar) return;
    bar.style.touchAction = "none";

    bar.addEventListener("lostpointercapture", () => {
      if (dragging?.entry === entry) stopDragging();
    });

    bar.addEventListener("dblclick", (event) => {
      if (event.button !== 0) return;
      if (event.target instanceof HTMLElement && event.target.closest("button")) return;
      if (!entry.element.querySelector('[data-win-action="max"]')) return;
      if (isStackedMode() && isStackedFlowEntry(entry)) return;
      event.preventDefault();
      toggleMaximize(entry.id);
    });

    bar.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.target instanceof HTMLElement && event.target.closest("button")) return;
      if (entry.maximized) return;
      if (isStackedMode() && isStackedFlowEntry(entry)) return;
      event.preventDefault();
      stopAllWindowInteractions();

      const { left, top } = readWindowMetrics(entry);
      dragging = {
        entry,
        pointerId: event.pointerId,
        captureTarget: bar,
        startX: event.clientX,
        startY: event.clientY,
        startLeft: left,
        startTop: top,
        moved: false,
        lastAltKey: Boolean(event.altKey)
      };

      setPointerCaptureSafe(bar, event.pointerId);
      entry.element.classList.add("window-dragging");
      document.body.classList.add("window-interaction-active");
      focus(entry.id, { skipRestore: true });
      document.addEventListener("pointermove", onPointerMove);
      document.addEventListener("pointerup", stopDragging);
      document.addEventListener("pointercancel", stopDragging);
      document.body.style.cursor = "move";
    });
  }

  function createResizeHandles(entry) {
    const directions = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
    directions.forEach((direction) => {
      const handle = document.createElement("div");
      handle.className = `window-resize-handle resize-${direction}`;
      handle.dataset.resizeDirection = direction;
      handle.addEventListener("lostpointercapture", () => {
        if (resizing?.entry === entry) stopResizing();
      });
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || entry.maximized || entry.minimized) return;
        if (isStackedMode() && isStackedFlowEntry(entry)) return;
        event.preventDefault();
        event.stopPropagation();
        stopAllWindowInteractions();
        focus(entry.id, { skipRestore: true });
        entry.element.classList.add("window-dragging");
        document.body.classList.add("window-interaction-active");
        resizing = {
          entry,
          direction,
          pointerId: event.pointerId,
          captureTarget: handle,
          startX: event.clientX,
          startY: event.clientY,
          startMetrics: readWindowMetrics(entry),
          linkedResize: buildLinkedResizeState(entry, direction),
          lastAltKey: Boolean(event.altKey)
        };
        setPointerCaptureSafe(handle, event.pointerId);
        document.addEventListener("pointermove", onResizePointerMove);
        document.addEventListener("pointerup", stopResizing);
        document.addEventListener("pointercancel", stopResizing);
        document.body.style.cursor = window.getComputedStyle(handle).cursor;
      });
      entry.element.appendChild(handle);
    });
  }

  function clearSharedSplitters() {
    sharedSplitters.forEach((splitter) => splitter.remove());
    sharedSplitters.clear();
  }

  function createSharedSplitter(orientation, first, second, metrics, extraEntries = []) {
    const splitter = document.createElement("div");
    splitter.className = `desktop-shared-splitter ${orientation === "vertical" ? "splitter-vertical" : "splitter-horizontal"}`;
    const groupEntries = [first, second, ...extraEntries].filter(Boolean);
    const maxZ = groupEntries.reduce(
      (best, entry) => Math.max(best, Number.parseInt(entry?.element?.style?.zIndex || "0", 10) || WINDOW_Z_BASE),
      WINDOW_Z_BASE
    );
    splitter.style.zIndex = `${Math.max(WINDOW_Z_BASE, Math.min(WINDOW_Z_MAX - 1, maxZ + 1))}`;
    splitter.style.left = px(metrics.left);
    splitter.style.top = px(metrics.top);
    splitter.style.width = px(metrics.width);
    splitter.style.height = px(metrics.height);
    splitter.addEventListener("lostpointercapture", () => {
      if (sharedDragging?.captureTarget === splitter) stopSharedSplitterDragging();
    });
    splitter.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (isStackedMode() && orientation === "horizontal" && (first.minimized || second.minimized)) return;
      event.preventDefault();
      event.stopPropagation();
      stopAllWindowInteractions();
      const sourceDirection = orientation === "vertical" ? "e" : "s";
      sharedDragging = {
        orientation,
        first,
        second,
        linkedResize: isStackedMode() ? null : buildLinkedResizeState(first, sourceDirection),
        pointerId: event.pointerId,
        captureTarget: splitter,
        startPointer: orientation === "vertical" ? event.clientX : event.clientY,
        firstStart: readWindowMetrics(first),
        secondStart: readWindowMetrics(second)
      };
      setPointerCaptureSafe(splitter, event.pointerId);
      document.body.classList.add("window-interaction-active");
      document.addEventListener("pointermove", onSharedSplitterPointerMove);
      document.addEventListener("pointerup", stopSharedSplitterDragging);
      document.addEventListener("pointercancel", stopSharedSplitterDragging);
      document.body.style.cursor = orientation === "vertical" ? "col-resize" : "row-resize";
    });
    desktop.appendChild(splitter);
    sharedSplitters.add(splitter);
  }

  function refreshSharedSplitters() {
    const entries = [...windows.values()].filter((entry) => entry.kind === "native" && isVisibleEntry(entry) && !entry.maximized);
    const segments = [];
    for (let i = 0; i < entries.length; i += 1) {
      for (let j = i + 1; j < entries.length; j += 1) {
        const a = entries[i];
        const b = entries[j];
        const aMetrics = readWindowMetrics(a);
        const bMetrics = readWindowMetrics(b);

        if (nearlyLinkedEdge(aMetrics.left + aMetrics.width, bMetrics.left) || nearlyLinkedEdge(bMetrics.left + bMetrics.width, aMetrics.left)) {
          const leftEntry = (aMetrics.left <= bMetrics.left) ? a : b;
          const rightEntry = leftEntry === a ? b : a;
          const leftMetrics = leftEntry === a ? aMetrics : bMetrics;
          const rightMetrics = rightEntry === a ? aMetrics : bMetrics;
          const spanStart = Math.max(leftMetrics.top, rightMetrics.top);
          const spanEnd = Math.min(leftMetrics.top + leftMetrics.height, rightMetrics.top + rightMetrics.height);
          const overlap = spanEnd - spanStart;
          if (overlap >= SHARED_SPLITTER_MIN_SPAN_PX) {
            const boundary = (leftMetrics.left + leftMetrics.width + rightMetrics.left) / 2;
            segments.push({
              orientation: "vertical",
              first: leftEntry,
              second: rightEntry,
              boundary,
              spanStart,
              spanEnd,
              entries: [leftEntry, rightEntry]
            });
          }
        }

        if (nearlyLinkedEdge(aMetrics.top + aMetrics.height, bMetrics.top) || nearlyLinkedEdge(bMetrics.top + bMetrics.height, aMetrics.top)) {
          const topEntry = (aMetrics.top <= bMetrics.top) ? a : b;
          const bottomEntry = topEntry === a ? b : a;
          const topMetrics = topEntry === a ? aMetrics : bMetrics;
          const bottomMetrics = bottomEntry === a ? aMetrics : bMetrics;
          const spanStart = Math.max(topMetrics.left, bottomMetrics.left);
          const spanEnd = Math.min(topMetrics.left + topMetrics.width, bottomMetrics.left + bottomMetrics.width);
          const overlap = spanEnd - spanStart;
          if (overlap >= SHARED_SPLITTER_MIN_SPAN_PX) {
            const boundary = (topMetrics.top + topMetrics.height + bottomMetrics.top) / 2;
            segments.push({
              orientation: "horizontal",
              first: topEntry,
              second: bottomEntry,
              boundary,
              spanStart,
              spanEnd,
              entries: [topEntry, bottomEntry]
            });
          }
        }
      }
    }

    // Merge collinear contiguous segments (e.g., Principal|Registers and Messages|Registers)
    // into one unified splitter handle so the entire shared edge behaves identically.
    const merged = [];
    const mergeGapTolerance = LINKED_EDGE_TOLERANCE_PX + 2;
    for (const orientation of ["vertical", "horizontal"]) {
      const group = segments
        .filter((seg) => seg.orientation === orientation)
        .sort((a, b) => (a.boundary - b.boundary) || (a.spanStart - b.spanStart));
      for (const seg of group) {
        const target = merged.find((item) => (
          item.orientation === orientation
          && Math.abs(item.boundary - seg.boundary) <= LINKED_EDGE_TOLERANCE_PX
          && seg.spanStart <= item.spanEnd + mergeGapTolerance
          && seg.spanEnd >= item.spanStart - mergeGapTolerance
        ));
        if (!target) {
          merged.push({ ...seg, entries: [...seg.entries] });
        } else {
          target.boundary = (target.boundary + seg.boundary) / 2;
          target.spanStart = Math.min(target.spanStart, seg.spanStart);
          target.spanEnd = Math.max(target.spanEnd, seg.spanEnd);
          seg.entries.forEach((entry) => {
            if (!target.entries.includes(entry)) target.entries.push(entry);
          });
        }
      }
    }

    merged.forEach((seg) => {
      const extras = seg.entries.filter((entry) => entry !== seg.first && entry !== seg.second);
      if (seg.orientation === "vertical") {
        createSharedSplitter("vertical", seg.first, seg.second, {
          left: seg.boundary - (SHARED_SPLITTER_THICKNESS_PX / 2),
          top: seg.spanStart,
          width: SHARED_SPLITTER_THICKNESS_PX,
          height: seg.spanEnd - seg.spanStart
        }, extras);
      } else {
        createSharedSplitter("horizontal", seg.first, seg.second, {
          left: seg.spanStart,
          top: seg.boundary - (SHARED_SPLITTER_THICKNESS_PX / 2),
          width: seg.spanEnd - seg.spanStart,
          height: SHARED_SPLITTER_THICKNESS_PX
        }, extras);
      }
    });
  }

  function scheduleSharedSplitterRefresh() {
    if (sharedSplittersFrame !== null) return;
    sharedSplittersFrame = window.requestAnimationFrame(refreshWindowLayout);
  }

  function bindControls(entry) {
    syncWindowControlLabels(entry);
    entry.element.querySelectorAll("[data-win-action]").forEach((button) => {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const action = button.dataset.winAction;
        if (action === "min") toggleMinimize(entry.id);
        if (action === "max") toggleMaximize(entry.id);
        if (action === "close") {
          hide(entry.id);
          try {
            entry.element.dispatchEvent(new CustomEvent("webmars:window-closed", { detail: { id: entry.id } }));
          } catch {
            // Ignore CustomEvent failures in minimal test harnesses.
          }
        }
      });
    });
  }

  function syncWindowControlLabels(entry) {
    if (!entry?.element) return;
    const maximized = entry.maximized || entry.stackedMaximized;
    entry.element.querySelectorAll("[data-win-action]").forEach((button) => {
      const action = button.dataset.winAction;
      const label = action === "min"
        ? (entry.minimized ? "Restore" : "Minimize")
        : action === "max"
          ? (maximized ? "Restore" : "Maximize")
          : action === "close" ? "Close" : "";
      if (label) button.setAttribute("aria-label", translateText(label));
    });
  }

  function registerWindow(win) {
    if (!(win instanceof HTMLElement) || !win.id || windows.has(win.id)) return;

    const kind = getKind(win);
    const closable = Boolean(win.querySelector('[data-win-action="close"]'));
    win.classList.toggle("window-closable", closable);
    const entry = {
      id: win.id,
      kind,
      closable,
      element: win,
      minimized: false,
      maximized: false,
      restoreBounds: null,
      normalizedBounds: null,
      desktopPreferredBounds: null,
      desktopMinWidth: 0,
      desktopMinHeight: 0,
      stackedHeight: 0,
      stackedExpandedHeight: 0,
      stackedMaximized: false,
      stackedRestoreHeight: 0,
      stackedUserSized: false,
      resizeFrame: null
    };
    windows.set(win.id, entry);

    const seededMetrics = {
      left: parseFloat(win.style.left || "NaN"),
      top: parseFloat(win.style.top || "NaN"),
      width: parseFloat(win.style.width || "NaN"),
      height: parseFloat(win.style.height || "NaN")
    };
    const seededMinWidth = parseFloat(win.style.minWidth || "NaN");
    const seededMinHeight = parseFloat(win.style.minHeight || "NaN");
    if (Number.isFinite(seededMinWidth) && seededMinWidth > 0) entry.desktopMinWidth = seededMinWidth;
    if (Number.isFinite(seededMinHeight) && seededMinHeight > 0) entry.desktopMinHeight = seededMinHeight;
    if (kind === "tool"
      && Number.isFinite(seededMetrics.width) && seededMetrics.width > 0
      && Number.isFinite(seededMetrics.height) && seededMetrics.height > 0) {
      entry.desktopPreferredBounds = {
        left: Number.isFinite(seededMetrics.left) ? seededMetrics.left : 0,
        top: Number.isFinite(seededMetrics.top) ? seededMetrics.top : 0,
        width: seededMetrics.width,
        height: seededMetrics.height
      };
    }

    const desktopRect = getDesktopRect();
    const rect = win.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      win.style.left = px(Math.max(0, rect.left - desktopRect.left));
      win.style.top = px(Math.max(0, rect.top - desktopRect.top));
      win.style.width = px(rect.width);
      win.style.height = px(rect.height);
      if (kind === "tool" && !entry.desktopPreferredBounds) {
        entry.desktopPreferredBounds = {
          left: Math.max(0, rect.left - desktopRect.left),
          top: Math.max(0, rect.top - desktopRect.top),
          width: rect.width,
          height: rect.height
        };
      }
    }

    if (kind === "tool" && !isStackedMode()) {
      const current = readWindowMetrics(entry);
      const { minWidth, minHeight } = getMinSize(entry);
      const widthLimit = getDesktopToolWidthLimit(entry, desktopRect, minWidth);
      const width = Math.max(minWidth, Math.min(widthLimit, current.width));
      const height = Math.max(minHeight, Math.min(Math.max(minHeight, desktopRect.height - 12), current.height));
      const left = Math.max(0, Math.min(Math.max(0, desktopRect.width - width), current.left));
      const top = Math.max(0, Math.min(Math.max(0, desktopRect.height - height), current.top));
      win.style.left = px(left);
      win.style.top = px(top);
      win.style.width = px(width);
      win.style.height = px(height);
      entry.desktopPreferredBounds = { left, top, width, height };
    }

    win.style.zIndex = `${nextZ(kind, entry)}`;
    bindDragging(entry);
    createResizeHandles(entry);
    bindControls(entry);

    win.addEventListener("pointerdown", () => focus(win.id, { skipRestore: true }), true);
    win.addEventListener("focusin", () => focus(win.id, { skipRestore: true }), true);
    bindFrameFocus(entry);
    win.addEventListener("pointerup", () => {
      if (entry.minimized) return;
      if (isStackedMode() && isStackedFlowEntry(entry)) {
        layoutStackedWindows(true);
      }
    });

    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => {
        if (entry.maximized || dragging || resizing || sharedDragging) return;
        if (isStackedMode() && isStackedFlowEntry(entry)) return;
        if (entry.resizeFrame !== null) window.cancelAnimationFrame(entry.resizeFrame);
        entry.resizeFrame = window.requestAnimationFrame(() => {
          entry.resizeFrame = null;
          if (entry.maximized || dragging || resizing || sharedDragging) return;
          clampWindow(entry, true, false);
        });
      });
      observer.observe(win);
      entry.resizeObserver = observer;
    }

    const pendingState = pendingSessionWindowState.get(entry.id);
    if (pendingState) {
      applySessionWindowEntry(entry, pendingState, {
        skipLayoutRefresh: true,
        skipDesktopPersist: true
      });
      pendingSessionWindowState.delete(entry.id);
    }

    const pendingSavedState = pendingSavedLayoutState.get(entry.id);
    if (pendingSavedState) {
      applySavedLayoutEntry(entry, pendingSavedState, {
        skipLayoutRefresh: true,
        skipDesktopPersist: true
      });
      pendingSavedLayoutState.delete(entry.id);
    }

    clampWindow(entry, true, true);
  }

  function unregisterWindow(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return false;
    if (entry.kind === "native") return false;

    restoreMobilePanelAfterDialog(entry);
    mobileDialogReturnPanels.delete(entry.id);
    mobileWindowReturnFocus.delete(entry.id);

    if (dragging?.entry === entry) stopDragging();
    if (resizing?.entry === entry) stopResizing();
    if (sharedDragging && (sharedDragging.first === entry || sharedDragging.second === entry)) {
      stopSharedSplitterDragging();
    }

    if (entry.resizeFrame !== null) {
      window.cancelAnimationFrame(entry.resizeFrame);
      entry.resizeFrame = null;
    }
    if (entry.resizeObserver) {
      entry.resizeObserver.disconnect();
      entry.resizeObserver = null;
    }

    pendingSessionWindowState.delete(entry.id);
    pendingSavedLayoutState.delete(entry.id);
    windows.delete(entry.id);
    if (activeWindowId === entry.id) promoteTopVisibleWindow(entry.id);
    if (entry.element instanceof HTMLElement) entry.element.remove();

    scheduleSharedSplitterRefresh();
    if (!isStackedMode()) scheduleDesktopLayoutSave(120);
    return true;
  }

  function show(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;
    const activeElement = document.activeElement;
    if (isStackedMode() && activeElement instanceof HTMLElement
      && !entry.element.contains(activeElement) && activeElement.getClientRects().length > 0) {
      mobileWindowReturnFocus.set(entry.id, activeElement);
    }
    entry.element.classList.remove("window-hidden");
    if (entry.minimized) {
      entry.minimized = false;
      entry.element.classList.remove("window-minimized");
    }
    if (entry.element.classList.contains("dialog-window") && !entry.maximized) {
      const metrics = readWindowMetrics(entry);
      if (Number.isFinite(metrics.width) && metrics.width > 0 && Number.isFinite(metrics.height) && metrics.height > 0) {
        entry.desktopPreferredBounds = {
          left: Number(metrics.left) || 0,
          top: Number(metrics.top) || 0,
          width: Number(metrics.width) || 0,
          height: Number(metrics.height) || 0
        };
      }
    }
    activateMobilePanelForEntry(entry);
    focus(windowId);
    scheduleSharedSplitterRefresh();
    if (!isStackedMode()) scheduleDesktopLayoutSave(120);
  }

  function hide(windowId) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return;
    const returnFocus = mobileWindowReturnFocus.get(entry.id);
    mobileWindowReturnFocus.delete(entry.id);
    const wasActiveStackedPanel = isStackedMode() && mobileActivePanelId === entry.id;
    restoreMobilePanelAfterDialog(entry);
    if (!isStackedMode() && entry.element.classList.contains("dialog-window")) mobileDialogReturnPanels.delete(entry.id);
    entry.element.classList.add("window-hidden");
    if (activeWindowId === entry.id) {
      entry.element.classList.remove("window-active");
      promoteTopVisibleWindow(entry.id);
    }
    if (wasActiveStackedPanel) {
      if (mobileActivePanelId === entry.id) {
        const nextPanel = getMobilePanelEntries()[0];
        mobileActivePanelId = nextPanel?.id || "";
      }
      refreshWindowLayout();
      const selectedTab = Array.from(refs.windows.panelTabs?.querySelectorAll('[role="tab"]') || [])
        .find((tab) => tab.dataset.panel === mobileActivePanelId);
      const modeTab = refs.windows.modeBar?.querySelector('.mobile-mode-btn[aria-selected="true"]');
      const focusTarget = returnFocus?.isConnected && returnFocus.getClientRects().length > 0
        ? returnFocus
        : (selectedTab?.getClientRects().length > 0 ? selectedTab : modeTab);
      focusTarget?.focus({ preventScroll: true });
      return;
    }
    scheduleSharedSplitterRefresh();
    if (isStackedMode() && entry.element.contains(document.activeElement)) {
      const modeTab = refs.windows.modeBar?.querySelector('.mobile-mode-btn[aria-selected="true"]');
      const focusTarget = returnFocus?.isConnected && returnFocus.getClientRects().length > 0 ? returnFocus : modeTab;
      focusTarget?.focus({ preventScroll: true });
    }
    if (!isStackedMode()) scheduleDesktopLayoutSave(120);
  }

  // Tools that host a fixed-size virtual display size their own window. Routing
  // that through the same clamp a hand resize uses keeps the window inside the
  // desktop and remembers the result as its preferred desktop bounds.
  function resizeWindow(windowId, size = {}) {
    const entry = windows.get(resolveWindowId(windowId));
    if (!entry || entry.maximized || entry.minimized || isHiddenEntry(entry)) return null;
    if (isStackedMode() && isStackedFlowEntry(entry)) return null;
    const current = readWindowMetrics(entry);
    const requestedWidth = Number(size.width);
    const requestedHeight = Number(size.height);
    const metrics = clampMetrics(entry, {
      left: current.left,
      top: current.top,
      width: Number.isFinite(requestedWidth) ? requestedWidth : current.width,
      height: Number.isFinite(requestedHeight) ? requestedHeight : current.height
    });
    setWindowMetrics(entry, metrics, true);
    return metrics;
  }

  function shouldPersistSessionWindow(entry) {
    return entry?.kind === "tool" && shouldPersistSavedLayoutWindow(entry);
  }

  function shouldPersistSavedLayoutWindow(entry) {
    return Boolean(entry) && !entry.element.classList.contains("dialog-window");
  }

  function normalizeSavedLayoutSnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return null;
    const windowsPayload = Array.isArray(snapshot.windows)
      ? snapshot.windows.slice(0, MAX_SAVED_LAYOUT_WINDOWS).filter((entry) => entry && typeof entry === "object")
      : [];
    if (!windowsPayload.length) return null;
    return {
      version: Number.isFinite(snapshot.version) ? (snapshot.version | 0) : 1,
      layoutMode: String(snapshot.layoutMode || ""),
      windows: windowsPayload
    };
  }

  function isNativeLayoutModeCompatible(savedLayoutMode) {
    const savedMode = String(savedLayoutMode || "").trim().toLowerCase();
    if (!savedMode) return true;
    const currentIsDesktop = !isStackedMode();
    const savedIsDesktop = savedMode === "desktop";
    return currentIsDesktop === savedIsDesktop;
  }

  function exportWindowState(shouldPersist) {
    const payload = {
      version: 1,
      layoutMode,
      windows: []
    };
    windows.forEach((entry) => {
      if (!shouldPersist(entry)) return;
      const metrics = readWindowMetrics(entry);
      payload.windows.push({
        id: entry.id,
        kind: entry.kind,
        toolId: String(entry.element.dataset.toolId || ""),
        hidden: Boolean(entry.element.classList.contains("window-hidden")),
        minimized: Boolean(entry.minimized),
        maximized: Boolean(entry.maximized),
        zIndex: Number.parseInt(entry.element.style.zIndex || "0", 10) || 0,
        left: metrics.left,
        top: metrics.top,
        width: metrics.width,
        height: metrics.height,
        stackedHeight: Number.isFinite(entry.stackedHeight) ? entry.stackedHeight : 0,
        stackedExpandedHeight: Number.isFinite(entry.stackedExpandedHeight) ? entry.stackedExpandedHeight : 0,
        stackedMaximized: Boolean(entry.stackedMaximized)
      });
    });
    return payload;
  }

  function exportSessionWindowState() {
    return exportWindowState(shouldPersistSessionWindow);
  }

  function exportSavedLayoutState() {
    return exportWindowState(shouldPersistSavedLayoutWindow);
  }

  function applySessionWindowEntry(entry, saved, options) {
    if (shouldPersistSessionWindow(entry)) applySavedLayoutEntry(entry, saved, options);
  }

  function applySavedLayoutEntry(entry, saved, options = {}) {
    if (!entry || !saved || typeof saved !== "object") return;
    if (!shouldPersistSavedLayoutWindow(entry)) return;

    entry.maximized = false;
    entry.element.classList.remove("window-maximized");

    const left = Number(saved.left);
    const top = Number(saved.top);
    const width = Number(saved.width);
    const height = Number(saved.height);
    if (Number.isFinite(left) && Number.isFinite(top) && Number.isFinite(width) && Number.isFinite(height) && width > 8 && height > 8) {
      entry.element.style.left = px(left);
      entry.element.style.top = px(top);
      entry.element.style.width = px(width);
      entry.element.style.height = px(height);
      if (entry.kind === "tool") {
        entry.desktopPreferredBounds = { left, top, width, height };
      }
    }

    entry.stackedHeight = Number.isFinite(saved.stackedHeight) ? Math.max(0, saved.stackedHeight) : entry.stackedHeight;
    entry.stackedExpandedHeight = Number.isFinite(saved.stackedExpandedHeight) ? Math.max(0, saved.stackedExpandedHeight) : entry.stackedExpandedHeight;
    entry.stackedMaximized = Boolean(saved.stackedMaximized);

    if (entry.kind === "native") {
      entry.minimized = false;
      entry.element.classList.remove("window-minimized");
      entry.element.classList.remove("window-hidden");
    } else {
      entry.minimized = Boolean(saved.minimized);
      entry.element.classList.toggle("window-minimized", entry.minimized);
      if (saved.hidden) entry.element.classList.add("window-hidden");
      else entry.element.classList.remove("window-hidden");
    }

    const hidden = entry.element.classList.contains("window-hidden");
    if (!isStackedMode() && !entry.minimized && !hidden && saved.maximized) {
      const metrics = readWindowMetrics(entry);
      entry.restoreBounds = { ...metrics };
      entry.maximized = true;
      entry.element.classList.add("window-maximized");
      const desktopRect = getDesktopRect();
      entry.element.style.left = "0px";
      entry.element.style.top = "0px";
      entry.element.style.width = `${Math.round(desktopRect.width)}px`;
      entry.element.style.height = `${Math.round(desktopRect.height)}px`;
    }

    if (Number.isFinite(saved.zIndex)) {
      const clampedZ = Math.max(WINDOW_Z_BASE, Math.min(WINDOW_Z_MAX - 1, saved.zIndex | 0));
      entry.element.style.zIndex = `${clampedZ}`;
    }

    clampWindow(entry, true, false);
    updateNormalizedBounds(entry);
    syncWindowControlLabels(entry);
    if (!options.skipLayoutRefresh) scheduleSharedSplitterRefresh();
    if (!isStackedMode() && !options.skipDesktopPersist) scheduleDesktopLayoutSave(80);
  }

  function applySessionWindowState(snapshot, options = {}) {
    if (!snapshot || typeof snapshot !== "object") return false;
    const savedWindows = Array.isArray(snapshot.windows) ? snapshot.windows : [];
    const nativeModeCompatible = isNativeLayoutModeCompatible(snapshot.layoutMode);
    pendingSessionWindowState.clear();

    savedWindows.forEach((saved) => {
      if (!saved || typeof saved !== "object") return;
      const id = String(saved.id || "");
      if (!id) return;
      pendingSessionWindowState.set(id, saved);
      const existing = windows.get(id);
      if (existing) {
        if (!nativeModeCompatible && existing.kind === "native") return;
        applySessionWindowEntry(existing, saved, {
          skipLayoutRefresh: true,
          skipDesktopPersist: true
        });
      }
    });

    if (!isStackedMode()) {
      enforceNativeDesktopDocking(false);
    }
    if (!options.skipLayoutRefresh) scheduleSharedSplitterRefresh();
    return true;
  }

  function applySavedLayoutState(snapshot, options = {}) {
    const normalized = normalizeSavedLayoutSnapshot(snapshot);
    if (!normalized) return false;
    const savedWindows = normalized.windows;
    const nativeModeCompatible = isNativeLayoutModeCompatible(normalized.layoutMode);
    pendingSavedLayoutState.clear();

    savedWindows.forEach((saved) => {
      const id = String(saved.id || "");
      if (!id) return;
      pendingSavedLayoutState.set(id, saved);
      const existing = windows.get(id);
      if (existing) {
        if (!nativeModeCompatible && existing.kind === "native") return;
        applySavedLayoutEntry(existing, saved, {
          skipLayoutRefresh: true,
          skipDesktopPersist: true
        });
      }
    });

    if (!isStackedMode()) {
      enforceNativeDesktopDocking(false);
    }
    if (!options.skipLayoutRefresh) scheduleSharedSplitterRefresh();
    if (!isStackedMode() && !options.skipDesktopPersist) scheduleDesktopLayoutSave(120);
    return true;
  }

  function saveLayoutToStorage() {
    const snapshot = exportSavedLayoutState();
    try {
      localStorage.setItem(SAVED_LAYOUT_STORAGE_KEY, JSON.stringify(snapshot));
      return { saved: true, snapshot };
    } catch {
      return { saved: false, snapshot: null };
    }
  }

  function loadLayoutFromStorage(options = {}) {
    try {
      const raw = localStorage.getItem(SAVED_LAYOUT_STORAGE_KEY);
      if (!raw) return { loaded: false, snapshot: null };
      const snapshot = normalizeSavedLayoutSnapshot(parseBoundedStorageJson(raw, MAX_LOCAL_LAYOUT_JSON_CHARS));
      if (!snapshot) return { loaded: false, snapshot: null };
      if (options.apply !== false) {
        applySavedLayoutState(snapshot, options);
      }
      return { loaded: true, snapshot };
    } catch {
      return { loaded: false, snapshot: null };
    }
  }

  function resetBaseLayoutToDefault(options = {}) {
    pendingSavedLayoutState.clear();
    DESKTOP_NATIVE_ORDER.forEach((id) => {
      const entry = windows.get(id);
      if (!entry) return;
      const normalized = DEFAULT_DESKTOP_NATIVE_BOUNDS[id];
      if (normalized) {
        entry.normalizedBounds = {
          left: clamp01(normalized.left),
          top: clamp01(normalized.top),
          width: clamp01(normalized.width),
          height: clamp01(normalized.height)
        };
      }
      entry.maximized = false;
      entry.minimized = false;
      entry.stackedMaximized = false;
      entry.element.classList.remove("window-maximized");
      entry.element.classList.remove("window-minimized");
      entry.element.classList.remove("window-hidden");
    });

    if (isStackedMode()) {
      DESKTOP_NATIVE_ORDER.forEach((id) => {
        const entry = windows.get(id);
        if (!entry) return;
        entry.stackedUserSized = false;
        entry.stackedMaximized = false;
        entry.stackedRestoreHeight = 0;
        const minHeight = getStackedMinHeight(entry);
        const fallback = STACKED_DEFAULT_HEIGHTS[id] ?? minHeight;
        const height = Math.max(minHeight, fallback);
        entry.stackedHeight = height;
        entry.stackedExpandedHeight = height;
      });
      layoutStackedWindows(true);
      if (!options.skipLayoutRefresh) scheduleSharedSplitterRefresh();
      return true;
    }

    applyDefaultNativeDesktopLayout();
    if (!options.skipLayoutRefresh) scheduleSharedSplitterRefresh();
    if (!options.skipDesktopPersist) scheduleDesktopLayoutSave(120);
    return true;
  }

  function getOpenToolWindowIds() {
    const openIds = [];
    windows.forEach((entry) => {
      if (!shouldPersistSessionWindow(entry)) return;
      if (entry.element.classList.contains("window-hidden")) return;
      const toolId = String(entry.element.dataset.toolId || "").trim();
      if (!toolId) return;
      openIds.push(toolId);
    });
    return openIds;
  }

  function getWindowTitle(entry) {
    if (!entry || !(entry.element instanceof HTMLElement)) return "";
    const titleNode = entry.element.querySelector(".window-title");
    const title = String(titleNode?.textContent || "").trim();
    return title || entry.id;
  }

  function getWindowEntries() {
    return [...windows.values()].map((entry) => {
      const metrics = readWindowMetrics(entry);
      const hidden = entry.element.classList.contains("window-hidden");
      return {
        id: entry.id,
        kind: entry.kind,
        title: getWindowTitle(entry),
        hidden,
        minimized: Boolean(entry.minimized),
        maximized: Boolean(entry.maximized),
        visible: !hidden && !entry.minimized,
        isDialog: entry.element.classList.contains("dialog-window"),
        toolId: String(entry.element.dataset.toolId || "").trim(),
        metrics: {
          left: metrics.left,
          top: metrics.top,
          width: metrics.width,
          height: metrics.height
        }
      };
    });
  }

  function reveal(windowId, options = {}) {
    const resolvedId = resolveWindowId(windowId);
    const entry = windows.get(resolvedId);
    if (!entry) return false;

    if (options.show !== false) show(resolvedId);
    else focus(resolvedId, { skipRestore: true });

    if (isStackedMode() && options.scroll !== false && entry.element instanceof HTMLElement) {
      const behavior = options.behavior === "smooth" ? "smooth" : "auto";
      entry.element.scrollIntoView({
        behavior,
        block: "start",
        inline: "nearest"
      });
    }
    return true;
  }

  syncVisualViewport(false);
  desktop.querySelectorAll(".desktop-window").forEach((win) => registerWindow(win));
  windows.forEach((entry) => ensureDesktopNormalizedBounds(entry));
  applyResponsiveClasses();
  if (isStackedMode()) {
    syncStackedHeightsFromCurrentLayout();
  } else if (!restoreDesktopLayoutForViewport()) {
    applyDefaultNativeDesktopLayout();
    captureDesktopLayoutSnapshot();
  }
  scheduleSharedSplitterRefresh();
  setupMobileModeBar();

  // The Execute split can borrow the messages pane, which changes what the
  // panel tabs should offer.
  window.addEventListener("webmars:mobile-panels-changed", () => {
    if (isStackedMode()) refreshWindowLayout();
  });
  window.visualViewport?.addEventListener("resize", scheduleVisualViewportSync);
  window.visualViewport?.addEventListener("scroll", scheduleVisualViewportSync);
  window.addEventListener("orientationchange", scheduleVisualViewportSync);
  document.addEventListener("focusin", scheduleVisualViewportSync);
  document.addEventListener("focusout", scheduleVisualViewportSync);

  window.addEventListener("resize", () => {
    scheduleVisualViewportSync();
    const nextLayoutMode = getViewportMode();
    const wasStacked = isStackedMode();
    if (!wasStacked && nextLayoutMode !== "desktop") {
      const focusedPanel = document.activeElement?.closest(".mobile-panel-window:not(.window-hidden)");
      const openDialogs = [...windows.values()]
        .filter((entry) => entry.element.classList.contains("dialog-window") && !isHiddenEntry(entry))
        .sort((a, b) => Number.parseInt(a.element.style.zIndex || "0", 10) - Number.parseInt(b.element.style.zIndex || "0", 10));
      const openDialog = openDialogs[openDialogs.length - 1];
      if (openDialog) {
        const returnPanelId = focusedPanel && focusedPanel.id !== openDialog.id ? focusedPanel.id : mobileActivePanelId;
        if (!mobileDialogReturnPanels.has(openDialog.id)) mobileDialogReturnPanels.set(openDialog.id, returnPanelId);
        mobileActivePanelId = openDialog.id;
      }
      else if (focusedPanel && windows.has(focusedPanel.id)) mobileActivePanelId = focusedPanel.id;
      captureDesktopLayoutSnapshot();
      syncStackedHeightsFromCurrentLayout();
      windows.forEach((entry) => {
        if (!isStackedFlowEntry(entry) || !entry.maximized) return;
        entry.maximized = false;
        entry.element.classList.remove("window-maximized");
      });
    }
    const switchingToDesktop = wasStacked && nextLayoutMode === "desktop";
    layoutMode = nextLayoutMode;
    applyResponsiveClasses();

    if (nextLayoutMode === "desktop") {
      // Clear stacked content height before any desktop geometry math.
      desktop.style.height = "";
    }

    let restoredDesktopLayout = false;
    if (switchingToDesktop) {
      windows.forEach((entry) => ensureDesktopNormalizedBounds(entry));
      restoredDesktopLayout = restoreDesktopFromNormalizedBounds();
      if (!restoredDesktopLayout) {
        restoredDesktopLayout = restoreDesktopLayoutForViewport();
      }
      if (!restoredDesktopLayout) {
        applyDefaultNativeDesktopLayout();
        restoredDesktopLayout = true;
      }
      restoreToolsAfterStackedToDesktop();
    }

    windows.forEach((entry) => {
      if (isStackedMode() && isStackedFlowEntry(entry)) return;
      if (entry.maximized) {
        const desktopRect = getDesktopRect();
        entry.element.style.width = `${Math.round(desktopRect.width)}px`;
        entry.element.style.height = `${Math.round(desktopRect.height)}px`;
        entry.element.style.left = "0px";
        entry.element.style.top = "0px";
        return;
      }
      if (entry.element.classList.contains("dialog-window")) {
        clampDialogPosition(entry);
        return;
      }
      if (!restoredDesktopLayout) {
        if (entry.kind === "tool") {
          if (!applyToolDesktopPreferredBounds(entry)) applyNormalizedBounds(entry);
        } else {
          applyNormalizedBounds(entry);
        }
      }
      clampWindow(entry, true, false);
    });
    if (!isStackedMode()) {
      enforceNativeDesktopDocking(true);
    }
    scheduleSharedSplitterRefresh();
    if (!isStackedMode()) scheduleDesktopLayoutSave(260);
  });

  function cascadeToolWindows() {
    if (isStackedMode()) return 0;
    const desktopRect = getDesktopRect();
    const visibleTools = [...windows.values()].filter((entry) => (
      entry.kind === "tool"
      && !isDialogEntry(entry)
      && !entry.element.classList.contains("window-hidden")
      && !entry.minimized
    ));
    const stepX = 28;
    const stepY = 26;
    visibleTools.forEach((entry, index) => {
      if (entry.maximized) toggleMaximize(entry.id);
      const metrics = readWindowMetrics(entry);
      const maxLeft = Math.max(0, desktopRect.width - metrics.width);
      const maxTop = Math.max(0, desktopRect.height - metrics.height);
      const left = Math.min(maxLeft, 24 + ((index * stepX) % Math.max(stepX, maxLeft || stepX)));
      const top = Math.min(maxTop, 24 + ((index * stepY) % Math.max(stepY, maxTop || stepY)));
      setWindowMetrics(entry, { left, top, width: metrics.width, height: metrics.height }, true);
      entry.element.style.zIndex = `${nextZ(entry.kind, entry)}`;
    });
    if (visibleTools.length) {
      setActiveWindowVisual(visibleTools[visibleTools.length - 1]);
      scheduleSharedSplitterRefresh();
      scheduleDesktopLayoutSave(100);
    }
    return visibleTools.length;
  }

  return {
    focus,
    bringToFront: focus,
    focusForExecution,
    pulse,
    registerWindow,
    unregisterWindow,
    show,
    reveal,
    hide,
    cascadeToolWindows,
    getActiveWindowId() {
      return activeWindowId;
    },
    fitDialog(windowId) {
      const entry = windows.get(windowId);
      if (entry && !isStackedMode() && !isHiddenEntry(entry)) clampDialogPosition(entry);
    },
    resizeWindow,
    toggleMinimize,
    toggleMaximize,
    getLastFocusedElement() {
      return lastFocusedElement;
    },
    refreshControlLabels() {
      windows.forEach(syncWindowControlLabels);
    },
    exportSessionWindowState,
    applySessionWindowState,
    exportSavedLayoutState,
    applySavedLayoutState,
    saveLayoutToStorage,
    loadLayoutFromStorage,
    resetBaseLayoutToDefault,
    getOpenToolWindowIds,
    getWindowEntries
  };
}

function setupEditor(refs, store, options = {}) {
  const root = typeof window !== "undefined" ? window : globalThis;
  return root.WebMarsModules.createEditor(refs, store, options, {
    normalizeFilename, escapeHtml, translateText,
    getI18n: () => root.WebMarsI18n,
    getInstructionReference: () => root.WebMarsReferenceData,
    versionUrl: (path) => root.WebMarsAppVersion?.withVersion?.(path) || path
  });
}

function createDialogSystem(windowManager, desktop, options = {}) {
  const windowId = String(options.windowId || "window-dialog-system").trim() || "window-dialog-system";
  const defaultLeft = String(options.left || "220px");
  const defaultTop = String(options.top || "150px");
  const defaultWidth = String(options.width || "460px");
  const defaultHeight = String(options.height || "200px");
  const windowTitle = String(options.title || "Dialog");
  const win = document.createElement("section");
  // Desktop still renders this as a floating dialog. In stacked/mobile mode it
  // participates in the same tab, focus and close lifecycle as every other window.
  win.className = "desktop-window window-hidden tool-window dialog-window mobile-panel-window interaction-dialog";
  win.id = windowId;
  win.style.left = defaultLeft;
  win.style.top = defaultTop;
  win.style.width = defaultWidth;
  win.style.height = defaultHeight;
  win.innerHTML = `
    <div class="window-titlebar">
      <span class="window-title" data-dialog-role="title">${escapeHtml(windowTitle)}</span>
      <div class="window-controls">
        <button class="win-btn win-btn-close" data-win-action="close" type="button" aria-label="Close">x</button>
      </div>
    </div>
    <div class="window-content dialog-window-content">
      <div class="dialog-body">
        <div data-dialog-role="message" class="dialog-message" aria-live="polite" hidden></div>
        <div data-dialog-role="form" class="dialog-form" hidden></div>
      </div>
      <div class="dialog-entry" hidden>
        <input data-dialog-role="input" class="run-io-input dialog-input" type="text" inputmode="text" enterkeyhint="done" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
      </div>
      <div class="dialog-actions">
        <button class="tool-btn" data-dialog-role="cancel" type="button">Cancel</button>
        <button class="tool-btn primary" data-dialog-role="confirm" type="button">OK</button>
      </div>
    </div>
  `;

  desktop.appendChild(win);
  windowManager.registerWindow(win);
  const refreshDialogTranslations = translateStaticTree(win);

  const titleNode = win.querySelector('[data-dialog-role="title"]');
  const messageNode = win.querySelector('[data-dialog-role="message"]');
  const bodyNode = win.querySelector(".dialog-body");
  const entryNode = win.querySelector(".dialog-entry");
  const actionsNode = win.querySelector(".dialog-actions");
  const formNode = win.querySelector('[data-dialog-role="form"]');
  const inputNode = win.querySelector('[data-dialog-role="input"]');
  const confirmButton = win.querySelector('[data-dialog-role="confirm"]');
  const cancelButton = win.querySelector('[data-dialog-role="cancel"]');
  const titleCloseButton = win.querySelector('[data-win-action="close"]');

  const queue = [];
  let active = null;
  let returnFocusTarget = null;
  const fieldIdPrefix = `dialog-field-${windowId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const dialogTitleId = `${fieldIdPrefix}-title`;
  titleNode.id = dialogTitleId;
  messageNode.id = `${fieldIdPrefix}-message`;
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-labelledby", dialogTitleId);
  messageNode.setAttribute("aria-labelledby", dialogTitleId);
  inputNode.setAttribute("aria-labelledby", dialogTitleId);
  const defaultSize = {
    width: win.style.width || "460px",
    height: win.style.height || "200px"
  };

  function setMessageContent(text, tone = "") {
    messageNode.textContent = String(text || "");
    messageNode.hidden = !messageNode.textContent.trim();
    if (messageNode.hidden) win.removeAttribute("aria-describedby");
    else win.setAttribute("aria-describedby", messageNode.id);
    messageNode.classList.remove("info", "success", "error");
    const normalizedTone = String(tone || "").trim().toLowerCase();
    if (normalizedTone === "info" || normalizedTone === "success" || normalizedTone === "error") {
      messageNode.classList.add(normalizedTone);
    }
    if (normalizedTone === "error") bodyNode.scrollTop = 0;
    windowManager.fitDialog(win.id);
  }

  function setFormDisabled(disabled) {
    if (!(formNode instanceof HTMLElement)) return;
    formNode.querySelectorAll("input, select, textarea, button").forEach((node) => {
      if (!(node instanceof HTMLElement)) return;
      if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement || node instanceof HTMLButtonElement) {
        node.disabled = disabled;
      }
    });
  }

  function syncActiveButtons() {
    if (!active) return;
    const confirmHidden = active.hideConfirm === true;
    const cancelHidden = active.hideCancel === true;
    const allowCancelWhilePending = active.pendingConfirm === true && active.allowCancelWhilePending === true;
    confirmButton.hidden = confirmHidden;
    cancelButton.hidden = cancelHidden;
    actionsNode.hidden = confirmHidden && cancelHidden;
    confirmButton.disabled = active.confirmDisabled === true || active.pendingConfirm === true;
    cancelButton.disabled = active.cancelDisabled === true || (active.pendingConfirm === true && !allowCancelWhilePending);
    titleCloseButton.disabled = active.closeDisabled === true || (active.pendingConfirm === true && !allowCancelWhilePending);
  }

  function createActiveFormController(activeDialog) {
    return {
      getValues() {
        return collectFormValues();
      },
      setMessage(text, tone = "") {
        if (active !== activeDialog) return;
        activeDialog.message = String(text || "");
        activeDialog.messageTone = String(tone || "");
        setMessageContent(activeDialog.message, activeDialog.messageTone);
      },
      setBusy(busy = true, options = {}) {
        if (active !== activeDialog) return;
        const isBusy = busy === true;
        const allowCancelWhilePending = isBusy && options && typeof options === "object" && options.allowCancel === true;
        activeDialog.pendingConfirm = isBusy;
        activeDialog.allowCancelWhilePending = allowCancelWhilePending;
        activeDialog.confirmDisabled = isBusy;
        activeDialog.cancelDisabled = isBusy && !allowCancelWhilePending;
        activeDialog.closeDisabled = isBusy && !allowCancelWhilePending;
        setFormDisabled(isBusy);
        syncActiveButtons();
      },
      setActions(options = {}) {
        if (active !== activeDialog || !options || typeof options !== "object") return;
        if (Object.prototype.hasOwnProperty.call(options, "confirmLabel")) activeDialog.confirmLabel = String(options.confirmLabel || "");
        if (Object.prototype.hasOwnProperty.call(options, "cancelLabel")) activeDialog.cancelLabel = String(options.cancelLabel || "");
        if (Object.prototype.hasOwnProperty.call(options, "confirmDisabled")) activeDialog.confirmDisabled = options.confirmDisabled === true;
        if (Object.prototype.hasOwnProperty.call(options, "cancelDisabled")) activeDialog.cancelDisabled = options.cancelDisabled === true;
        if (Object.prototype.hasOwnProperty.call(options, "closeDisabled")) activeDialog.closeDisabled = options.closeDisabled === true;
        if (Object.prototype.hasOwnProperty.call(options, "hideConfirm")) activeDialog.hideConfirm = options.hideConfirm === true;
        if (Object.prototype.hasOwnProperty.call(options, "hideCancel")) activeDialog.hideCancel = options.hideCancel === true;
        confirmButton.textContent = activeDialog.confirmLabel || "OK";
        cancelButton.textContent = activeDialog.cancelLabel || "Cancel";
        syncActiveButtons();
      },
      setCloseOnly(label = "Close") {
        if (active !== activeDialog) return;
        activeDialog.pendingConfirm = false;
        activeDialog.hideConfirm = true;
        activeDialog.hideCancel = false;
        activeDialog.confirmDisabled = true;
        activeDialog.cancelDisabled = false;
        activeDialog.closeDisabled = false;
        activeDialog.cancelLabel = String(label || "Close");
        setFormDisabled(true);
        confirmButton.textContent = activeDialog.confirmLabel || "OK";
        cancelButton.textContent = activeDialog.cancelLabel || "Cancel";
        syncActiveButtons();
      },
      setFinalResult(result) {
        if (active !== activeDialog) return;
        activeDialog.finalResult = result;
      },
      setCancelHandler(handler = null) {
        if (active !== activeDialog) return;
        activeDialog.cancelHandler = typeof handler === "function" ? handler : null;
      },
      close(result) {
        if (active !== activeDialog) return;
        resolveActive(result ?? activeDialog.finalResult ?? { ok: false, value: null });
      }
    };
  }

  function renderSocialProviderIcon(provider) {
    switch (String(provider || "").toLowerCase()) {
      case "google":
        return '<img class="dialog-social-icon" src="assets/google-sign-in.png" width="18" height="18" alt="" aria-hidden="true">';
      case "github":
        return '<svg class="dialog-social-icon" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.55v-2.16c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.13v3.16c0 .3.21.66.8.55A11.5 11.5 0 0 0 12 .5Z"/></svg>';
      case "microsoft":
        return '<svg class="dialog-social-icon" viewBox="0 0 21 21" width="18" height="18" aria-hidden="true"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>';
      case "apple":
        return '<svg class="dialog-social-icon" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M16.36 12.69c.02 2.4 2.11 3.2 2.13 3.21-.02.06-.33 1.14-1.1 2.26-.66.97-1.35 1.93-2.43 1.95-1.06.02-1.4-.63-2.62-.63-1.22 0-1.6.61-2.6.65-1.04.04-1.84-1.04-2.5-2-1.36-1.97-2.4-5.56-1-7.99.69-1.2 1.93-1.96 3.27-1.98 1.02-.02 1.98.69 2.61.69.62 0 1.79-.85 3.02-.72.51.02 1.96.21 2.89 1.56-.07.05-1.72 1-1.67 3Zm-1.98-6.06c.55-.67.93-1.6.83-2.53-.8.03-1.77.53-2.34 1.2-.51.59-.96 1.54-.84 2.45.89.07 1.8-.45 2.35-1.12Z"/></svg>';
      case "facebook":
        return '<svg class="dialog-social-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1877f2"/><path fill="#fff" d="M13.5 19v-6.2h2.1l.32-2.43h-2.42V8.82c0-.7.2-1.18 1.2-1.18h1.28V5.47A17 17 0 0 0 14.1 5.38c-1.85 0-3.12 1.13-3.12 3.2v1.79H8.88v2.43h2.1V19h2.52Z"/></svg>';
      case "discord":
        return '<svg class="dialog-social-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#5865f2" d="M20.32 4.37a19.8 19.8 0 0 0-4.9-1.52.07.07 0 0 0-.08.04c-.21.37-.45.86-.61 1.24a18.3 18.3 0 0 0-5.47 0 12.6 12.6 0 0 0-.62-1.24.08.08 0 0 0-.08-.04c-1.7.29-3.34.81-4.9 1.52a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06c0 .02.01.04.03.05a19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.89.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.08.08 0 0 1 .08-.01c3.93 1.8 8.18 1.8 12.06 0a.08.08 0 0 1 .08.01c.12.1.24.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.98 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z"/></svg>';
      default:
        return "";
    }
  }

  const SOCIAL_ICON_PROVIDERS = new Set(["google", "github", "microsoft", "apple", "facebook", "discord"]);

  function renderForm(activeDialog) {
    if (!(formNode instanceof HTMLElement)) return;
    const sections = Array.isArray(activeDialog.sections) ? activeDialog.sections : [];
    formNode.classList.toggle("dialog-form-columns", activeDialog.layout === "columns");
    formNode.innerHTML = sections.map((section, sectionIndex) => {
      const title = String(section?.title || "").trim();
      const description = String(section?.description || "").trim();
      const sectionLayout = String(section?.layout || "").trim().toLowerCase();
      const sectionClassName = String(section?.className || "").trim();
      const fields = Array.isArray(section?.fields) ? section.fields : [];
      const sectionClasses = ["dialog-form-section", sectionClassName].filter(Boolean).join(" ");
      const renderedParts = [];
      let fieldIndex = 0;
      const isSocialField = (candidate) => {
        if (String(candidate?.type || "") !== "button") return false;
        const key = String(candidate?.socialProvider || candidate?.icon || "").toLowerCase();
        return SOCIAL_ICON_PROVIDERS.has(key);
      };
      while (fieldIndex < fields.length) {
        if (isSocialField(fields[fieldIndex])) {
          const socialGroup = [];
          while (fieldIndex < fields.length && isSocialField(fields[fieldIndex])) {
            socialGroup.push(fields[fieldIndex]);
            fieldIndex += 1;
          }
          const socialHtml = socialGroup.map((field) => {
            const provider = String(field.socialProvider || field.icon || "").toLowerCase();
            const label = escapeHtml(String(field?.label || field?.name || ""));
            const iconMarkup = renderSocialProviderIcon(provider);
            const aliasClass = provider === "google" ? " dialog-google-button" : "";
            const isConnected = field.connected === true;
            const connectedClass = isConnected ? " dialog-social-connected" : "";
            const disabledAttr = (isConnected || field.disabled === true) ? ' disabled aria-disabled="true"' : "";
            const checkBadge = isConnected ? '<span class="dialog-social-check" aria-hidden="true">✓</span>' : "";
            return `<button class="tool-btn dialog-social-button${aliasClass}${connectedClass}" type="button" data-dialog-action="${escapeHtml(String(field.name))}" data-social-provider="${escapeHtml(provider)}"${disabledAttr}>${iconMarkup}<span>${label}</span>${checkBadge}</button>`;
          }).join("");
          renderedParts.push(`<div class="dialog-social-grid" data-count="${socialGroup.length}">${socialHtml}</div>`);
          if (fieldIndex < fields.length && fields.slice(fieldIndex).some((candidate) => ["text", "number", "password", "textarea", "select"].includes(String(candidate?.type || "text")))) {
            renderedParts.push(`<div class="dialog-social-divider"><span>${escapeHtml(translateText("or"))}</span></div>`);
          }
          continue;
        }
        const field = fields[fieldIndex];
        const currentFieldIndex = fieldIndex;
        fieldIndex += 1;
        const fieldId = `${fieldIdPrefix}-${sectionIndex}-${currentFieldIndex}`;
        const type = String(field?.type || "text");
        const label = escapeHtml(String(field?.label || field?.name || ""));
        const help = String(field?.help || "").trim();
        const description = help ? ` aria-describedby="${fieldId}-help"` : "";
        const withHelp = (markup) => help
          ? `<div class="dialog-form-field">${markup}<p class="dialog-form-help" id="${fieldId}-help">${escapeHtml(help)}</p></div>`
          : markup;
        const value = field?.value;
        if (type === "checkbox") {
          renderedParts.push(withHelp(`
            <label class="dialog-form-check" for="${fieldId}">
              <input id="${fieldId}" data-field-name="${escapeHtml(String(field?.name || ""))}" type="checkbox"${description} ${value ? "checked" : ""}>
              <span>${label}</span>
            </label>`));
          continue;
        }
        if (type === "select") {
          const options = Array.isArray(field?.options) ? field.options : [];
          renderedParts.push(withHelp(`
            <label class="dialog-form-row${sectionLayout === "table" ? " dialog-form-row-inline" : ""}" for="${fieldId}">
              <span class="dialog-form-label">${label}</span>
              <select id="${fieldId}" data-field-name="${escapeHtml(String(field?.name || ""))}" class="dialog-form-control"${description}>
                ${options.map((option) => {
                  const optionValue = String(option?.value ?? "");
                  const optionLabel = String(option?.label ?? optionValue);
                  return `<option value="${escapeHtml(optionValue)}" ${String(value ?? "") === optionValue ? "selected" : ""}>${escapeHtml(optionLabel)}</option>`;
                }).join("")}
              </select>
            </label>`));
          continue;
        }
        if (type === "button") {
          const appearance = field.appearance === "text" ? " dialog-text-action" : "";
          renderedParts.push(`<button class="tool-btn${appearance}" type="button" data-dialog-action="${escapeHtml(String(field.name))}"><span>${label}</span></button>`);
          continue;
        }
        if (type === "file") {
          renderedParts.push(withHelp(`<label class="dialog-form-row" for="${fieldId}">
            <span class="dialog-form-label">${label}</span>
            <input id="${fieldId}" data-field-name="${escapeHtml(String(field.name))}" type="file"
              class="dialog-form-control" accept="${escapeHtml(String(field.accept || ""))}"${description}${field.multiple ? " multiple" : ""}>
          </label>`));
          continue;
        }
        if (type === "textarea") {
          renderedParts.push(withHelp(`<label class="dialog-form-row${sectionLayout === "table" ? " dialog-form-row-inline" : ""}" for="${fieldId}">
            <span class="dialog-form-label">${label}</span>
            <textarea id="${fieldId}" data-field-name="${escapeHtml(String(field.name))}" class="dialog-form-control" rows="3"${description}${field.readOnly === true ? " readonly" : ""}>${escapeHtml(String(value ?? ""))}</textarea>
          </label>`));
          continue;
        }
        const min = Number.isFinite(field?.min) ? ` min="${field.min}"` : "";
        const max = Number.isFinite(field?.max) ? ` max="${field.max}"` : "";
        const step = Number.isFinite(field?.step) ? ` step="${field.step}"` : "";
        const isPin = type === "pin";
        const inputType = type === "number"
          ? "number"
          : (type === "password" ? "password" : "text");
        const revealPassword = (inputType === "password" || isPin) && field.reveal === true;
        const fieldName = String(field?.name || "").toLowerCase();
        const inferredInputMode = isPin
          ? "numeric"
          : (inputType === "number"
            ? (Number.isFinite(field?.step) && !Number.isInteger(field.step) ? "decimal" : "numeric")
            : (fieldName.includes("email")
              ? "email"
              : (fieldName.includes("url") || fieldName.includes("uri") || fieldName.includes("apibase")
                ? "url"
                : "text")));
        const inputMode = String(field?.inputMode || inferredInputMode);
        const hasFollowingInput = fields.slice(currentFieldIndex + 1).some((candidate) => {
          const candidateType = String(candidate?.type || "text");
          return ["text", "number", "password", "pin", "textarea"].includes(candidateType);
        });
        const enterKeyHint = String(field?.enterKeyHint || (hasFollowingInput ? "next" : "done"));
        const autocomplete = String(field?.autocomplete || "off");
        const autocapitalize = String(field?.autocapitalize || "off");
        const maxLengthAttr = Number.isInteger(field?.maxLength) && field.maxLength > 0
          ? ` maxlength="${field.maxLength}"`
          : "";
        const patternAttr = field?.pattern
          ? ` pattern="${escapeHtml(String(field.pattern))}"`
          : "";
        const pinIgnoreAttrs = isPin
          ? ' data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other"'
          : "";
        const placeholder = field?.placeholder === undefined
          ? ""
          : ` placeholder="${escapeHtml(String(field.placeholder))}"`;
        renderedParts.push(withHelp(`
          <label class="dialog-form-row${sectionLayout === "table" ? " dialog-form-row-inline" : ""}" for="${fieldId}">
            <span class="dialog-form-label">${label}</span>
            ${revealPassword ? '<span class="dialog-password-control">' : ""}
            <input
              id="${fieldId}"
              data-field-name="${escapeHtml(String(field?.name || ""))}"
              class="dialog-form-control${isPin ? " dialog-pin-control" : ""}"
              type="${inputType}"
              inputmode="${escapeHtml(inputMode)}"
              enterkeyhint="${escapeHtml(enterKeyHint)}"
              autocomplete="${escapeHtml(autocomplete)}"
              autocapitalize="${escapeHtml(autocapitalize)}"
              autocorrect="off"
              spellcheck="false"
              value="${escapeHtml(String(value ?? ""))}"
              ${min}${max}${step}${maxLengthAttr}${patternAttr}${pinIgnoreAttrs}${placeholder}${description}
            >
            ${revealPassword ? `<button type="button" class="tool-btn" data-password-target="${fieldId}" aria-pressed="false" aria-label="${escapeHtml(translateText("Show password"))}">${escapeHtml(translateText("Show"))}</button></span>` : ""}
          </label>`));
      }
      const fieldsMarkup = renderedParts.join("");
      return `
        <section class="${escapeHtml(sectionClasses)}">
          ${title ? `<h3 class="dialog-form-section-title">${escapeHtml(title)}</h3>` : ""}
          ${description ? `<p class="dialog-form-section-description">${escapeHtml(description)}</p>` : ""}
          <div class="dialog-form-fields">${fieldsMarkup}</div>
        </section>
      `;
    }).join("");
  }

  function collectFormValues() {
    if (!(formNode instanceof HTMLElement)) return {};
    const values = {};
    formNode.querySelectorAll("[data-field-name]").forEach((node) => {
      if (!(node instanceof HTMLInputElement) && !(node instanceof HTMLSelectElement) && !(node instanceof HTMLTextAreaElement)) return;
      const name = String(node.dataset.fieldName || "").trim();
      if (!name) return;
      values[name] = node instanceof HTMLInputElement && node.type === "checkbox"
        ? node.checked
        : node instanceof HTMLInputElement && node.type === "file" ? Array.from(node.files || []) : node.value;
    });
    return values;
  }

  function updatePasswordToggle(button, visible) {
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", translateText(visible ? "Hide password" : "Show password"));
    button.textContent = translateText(visible ? "Hide" : "Show");
  }

  function applyActiveDialog({ refresh = false } = {}) {
    if (!active) {
      windowManager.hide(win.id);
      return;
    }

    if (!refresh) {
      win.style.width = active.width || defaultSize.width;
      win.style.height = active.height || defaultSize.height;
    }
    titleNode.textContent = active.title || "Dialog";
    const baseMessage = String(active.message || "");
    const contextText = String(active.contextText || "");
    const contextLabel = String(active.contextLabel || "");
    if (!contextText) {
      setMessageContent(baseMessage, active.messageTone || "");
    } else {
      const contextBlock = contextLabel ? `${contextLabel}:\n${contextText}` : contextText;
      setMessageContent(baseMessage ? `${baseMessage}\n\n${contextBlock}` : contextBlock, active.messageTone || "");
    }
    confirmButton.textContent = active.confirmLabel || "OK";
    cancelButton.textContent = active.cancelLabel || "Cancel";
    syncActiveButtons();
    if (refresh) {
      formNode.querySelectorAll("[data-password-target]").forEach(button => {
        updatePasswordToggle(button, button.getAttribute("aria-pressed") === "true");
      });
      return;
    }

    entryNode.hidden = active.kind !== "prompt";

    if (active.kind === "prompt") {
      formNode.hidden = true;
      formNode.innerHTML = "";
      inputNode.value = active.defaultValue || "";
      inputNode.placeholder = active.placeholder || "";
      inputNode.inputMode = active.inputMode || "text";
      inputNode.enterKeyHint = active.enterKeyHint || "done";
      inputNode.autocomplete = active.autocomplete || "off";
      inputNode.autocapitalize = active.autocapitalize || "off";
      setFormDisabled(false);
    } else if (active.kind === "form") {
      renderForm(active);
      formNode.hidden = !active.sections.length;
      inputNode.value = "";
      inputNode.placeholder = "";
      setFormDisabled(active.formDisabled === true);
    } else {
      formNode.hidden = true;
      formNode.innerHTML = "";
      inputNode.value = "";
      inputNode.placeholder = "";
      setFormDisabled(false);
    }

    windowManager.show(win.id);
    windowManager.fitDialog(win.id);
    bodyNode.scrollTop = 0;
    if (active.kind === "form") {
      const current = active;
      for (const section of current.sections) {
        for (const field of section.fields || []) {
          if (field.type !== "button" || typeof field.onClick !== "function") continue;
          const button = Array.from(formNode.querySelectorAll("[data-dialog-action]"))
            .find((node) => node.dataset.dialogAction === String(field.name));
          button?.addEventListener("click", async () => {
            if (active !== current || current.pendingConfirm) return;
            const controller = createActiveFormController(current);
            current.pendingConfirm = true;
            setFormDisabled(true);
            syncActiveButtons();
            try {
              const result = await field.onClick(controller);
              if (active !== current) return;
              if (result?.close === true) resolveActive(result.result || { ok: true, value: true });
            } catch (error) {
              controller.setMessage(String(error?.message || "Operation failed."), "error");
            } finally {
              if (active === current) {
                current.pendingConfirm = false;
                setFormDisabled(false);
                syncActiveButtons();
              }
            }
          });
        }
      }
    }
    if (active.kind === "prompt") {
      inputNode.focus({ preventScroll: true });
      inputNode.select();
    } else {
      const firstField = formNode.querySelector("[data-field-name]:not(:disabled)")
        || formNode.querySelector("[data-dialog-action]:not(:disabled)");
      const firstAction = [confirmButton, cancelButton, titleCloseButton].find((button) => !button.hidden && !button.disabled);
      (firstField || firstAction)?.focus({ preventScroll: true });
    }
  }

  function dequeueNext() {
    if (active || !queue.length) return;
    active = queue.shift();
    if (!returnFocusTarget && !win.contains(document.activeElement)) {
      const current = document.activeElement;
      returnFocusTarget = current instanceof HTMLElement && current !== document.body
        ? current
        : windowManager.getLastFocusedElement?.() || null;
    }
    win.classList.remove("dialog-user-sized");
    applyActiveDialog();
  }

  function restoreFocusAfterDialogQueue() {
    const target = returnFocusTarget;
    returnFocusTarget = null;
    if (!(target instanceof HTMLElement) || !target.isConnected || target === document.body) return;
    const restore = (framesLeft) => {
      const current = document.activeElement;
      if (!win.contains(current) && current !== document.body && current !== document.documentElement) return;
      if (!target.isConnected) return;
      const isAvailable = (element) => element instanceof HTMLElement
        && element.isConnected
        && !element.matches(":disabled,[hidden]")
        && element.getClientRects().length > 0;
      let candidate = isAvailable(target) ? target : null;
      if (!candidate && target.id === "btn-go") {
        const executeMode = document.querySelector("#mode-execute");
        if (isAvailable(executeMode)) candidate = executeMode;
      }
      if (!candidate) {
        const scope = target.closest(".toolbar") || target.closest(".desktop-window") || document;
        candidate = Array.from(scope.querySelectorAll('button:not(:disabled):not([hidden]),input:not(:disabled):not([hidden]),select:not(:disabled):not([hidden]),textarea:not(:disabled):not([hidden]),[tabindex]:not([tabindex="-1"])'))
          .find((element) => isAvailable(element) && !element.closest(".dialog-window")) || null;
      }
      if (!candidate) {
        const fallback = document.querySelector("#mode-execute");
        if (isAvailable(fallback)) candidate = fallback;
      }
      if (candidate) {
        candidate.focus({ preventScroll: true });
        return;
      }
      if (framesLeft > 0) window.requestAnimationFrame(() => restore(framesLeft - 1));
    };
    queueMicrotask(() => restore(4));
  }

  function resolveActive(result) {
    if (!active) return;
    const current = active;
    active = null;
    windowManager.hide(win.id);
    try {
      current.resolve(result);
    } finally {
      dequeueNext();
    }
  }

  function closeAsCancel() {
    if (!active) return;
    const allowCancelWhilePending = active.pendingConfirm === true && active.allowCancelWhilePending === true;
    if (active.closeDisabled === true) return;
    if (active.pendingConfirm === true && !allowCancelWhilePending) return;
    if (typeof active.cancelHandler === "function") {
      try {
        active.cancelHandler();
      } catch {}
    }
    resolveActive(active.finalResult ?? { ok: false, value: null });
  }

  confirmButton?.addEventListener("click", async () => {
    if (!active) return;
    if (active.kind === "prompt") {
      resolveActive({ ok: true, value: inputNode.value });
      return;
    }
    if (active.kind === "form") {
      if (typeof active.beforeResolve === "function") {
        const activeDialog = active;
        const controller = createActiveFormController(activeDialog);
        const values = collectFormValues();
        try {
          activeDialog.pendingConfirm = true;
          syncActiveButtons();
          const resolution = await activeDialog.beforeResolve(values, controller);
          if (active !== activeDialog) return;
          activeDialog.pendingConfirm = false;
          syncActiveButtons();
          if (resolution && typeof resolution === "object" && Object.prototype.hasOwnProperty.call(resolution, "result")) {
            resolveActive(resolution.result);
            return;
          }
          if (resolution && resolution.close === false) return;
        } catch (error) {
          if (active !== activeDialog) return;
          activeDialog.pendingConfirm = false;
          syncActiveButtons();
          controller.setMessage(String(error?.message || error || "Operation failed."), "error");
          return;
        }
      }
      resolveActive({ ok: true, value: collectFormValues() });
      return;
    }
    resolveActive({ ok: true, value: true });
  });

  cancelButton?.addEventListener("click", closeAsCancel);
  titleCloseButton?.addEventListener("click", closeAsCancel);

  win.addEventListener("keydown", (event) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAsCancel();
      return;
    }
    if (event.key === "Enter" && event.target instanceof HTMLInputElement
      && ["text", "number", "password"].includes(event.target.type) && !confirmButton.hidden) {
      event.preventDefault();
      confirmButton?.click();
    }
  });

  formNode?.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("[data-password-target]") : null;
    if (!(button instanceof HTMLButtonElement) || button.disabled) return;
    event.preventDefault();
    const input = document.getElementById(button.dataset.passwordTarget);
    if (!(input instanceof HTMLInputElement) || !formNode.contains(input)) return;
    const isPinInput = input.classList.contains("dialog-pin-control");
    if (isPinInput) {
      const visible = !input.classList.contains("is-revealed");
      input.classList.toggle("is-revealed", visible);
      updatePasswordToggle(button, visible);
      return;
    }
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    updatePasswordToggle(button, visible);
  });

  return {
    prompt(options = {}) {
      return new Promise((resolve) => {
        queue.push({
          kind: "prompt",
          title: String(options.title || translateText("Input")),
          message: String(options.message || ""),
          contextText: String(options.contextText || ""),
          contextLabel: options.contextLabel === undefined
            ? translateText("Recent Run I/O")
            : String(options.contextLabel ?? ""),
          defaultValue: String(options.defaultValue || ""),
          placeholder: String(options.placeholder || ""),
          inputMode: String(options.inputMode || "text"),
          enterKeyHint: String(options.enterKeyHint || "done"),
          autocomplete: String(options.autocomplete || "off"),
          autocapitalize: String(options.autocapitalize || "off"),
          confirmLabel: String(options.confirmLabel || translateText("OK")),
          cancelLabel: String(options.cancelLabel || translateText("Cancel")),
          resolve
        });
        dequeueNext();
      });
    },
    confirm(options = {}) {
      return new Promise((resolve) => {
        queue.push({
          kind: "confirm",
          title: String(options.title || translateText("Confirm")),
          message: String(options.message || ""),
          contextText: String(options.contextText || ""),
          contextLabel: options.contextLabel === undefined
            ? translateText("Recent Run I/O")
            : String(options.contextLabel ?? ""),
          confirmLabel: String(options.confirmLabel || translateText("OK")),
          cancelLabel: String(options.cancelLabel || translateText("Cancel")),
          resolve
        });
        dequeueNext();
      }).then((result) => Boolean(result?.ok));
    },
    form(options = {}) {
      return new Promise((resolve) => {
        queue.push({
          kind: "form",
          title: String(options.title || translateText("Dialog")),
          message: String(options.message || ""),
          contextText: String(options.contextText || ""),
          contextLabel: options.contextLabel === undefined
            ? translateText("Recent Run I/O")
            : String(options.contextLabel ?? ""),
          confirmLabel: String(options.confirmLabel || translateText("OK")),
          cancelLabel: String(options.cancelLabel || translateText("Cancel")),
          width: String(options.width || "520px"),
          height: String(options.height || "430px"),
          layout: options.layout,
          sections: Array.isArray(options.sections) ? options.sections : [],
          beforeResolve: typeof options.beforeResolve === "function" ? options.beforeResolve : null,
          messageTone: String(options.messageTone || ""),
          hideConfirm: options.hideConfirm === true,
          hideCancel: options.hideCancel === true,
          confirmDisabled: options.confirmDisabled === true,
          cancelDisabled: options.cancelDisabled === true,
          closeDisabled: options.closeDisabled === true,
          allowCancelWhilePending: false,
          cancelHandler: null,
          formDisabled: options.formDisabled === true,
          finalResult: Object.prototype.hasOwnProperty.call(options, "finalResult") ? options.finalResult : null,
          resolve
        });
        dequeueNext();
      });
    },
    close() {
      const pending = queue.splice(0, queue.length);
      if (active) {
        const current = active;
        active = null;
        if (typeof current.cancelHandler === "function") {
          try { current.cancelHandler(); } catch {}
        }
        try { current.resolve(current.finalResult ?? { ok: false, value: null }); } catch {}
      }
      pending.forEach((item) => {
        try { item.resolve(item.finalResult ?? { ok: false, value: null }); } catch {}
      });
      windowManager.hide(win.id);
    },
    destroy() {
      const pending = queue.splice(0, queue.length);
      if (active) {
        const current = active;
        active = null;
        if (typeof current.cancelHandler === "function") {
          try { current.cancelHandler(); } catch {}
        }
        try { current.resolve(current.finalResult ?? { ok: false, value: null }); } catch {}
      }
      pending.forEach((item) => {
        try { item.resolve(item.finalResult ?? { ok: false, value: null }); } catch {}
      });
      windowManager.hide(win.id);
      if (typeof windowManager.unregisterWindow === "function") {
        windowManager.unregisterWindow(win.id);
      } else {
        win.remove();
      }
      if (!active) restoreFocusAfterDialogQueue();
    },
    refreshTranslations() {
      refreshDialogTranslations();
      if (active) applyActiveDialog({ refresh: true });
    }
  };
}
function createModeController(refs, windowManager) {
  const fileKindsModule = ((typeof window !== "undefined" ? window.WebMarsModules : globalThis.WebMarsModules) || {}).fileKinds || {};
  const projectButton = refs.mode.project;
  const editorButton = refs.mode.editor;
  const executeButton = refs.mode.execute;
  const projectPanel = refs.mode.panelProject;
  const editorPanel = refs.mode.panelEditor;
  const executePanel = refs.mode.panelExecute;
  const editorWorkspace = refs.mode.editorWorkspace;
  const editorHost = refs.mode.hostEditor;
  let authoringMode = "assembly";
  let mode = "editor";

  function normalizeMode(nextMode) {
    const raw = String(nextMode || "").trim().toLowerCase();
    if (raw === "run") return "execute";
    if (raw === "project" || raw === "execute" || raw === "editor") return raw;
    if (raw === "edit" || raw === "authoring" || raw === "assembly" || raw === "c0") return "editor";
    return "editor";
  }

  function moveEditorWorkspace() {
    if (!(editorWorkspace instanceof HTMLElement)) return;
    if (!(editorHost instanceof HTMLElement)) return;
    if (editorWorkspace.parentElement === editorHost) return;
    editorHost.appendChild(editorWorkspace);
  }

  function apply(nextMode, options = {}) {
    const raw = String(nextMode || "").trim().toLowerCase();
    if (raw === "c0" || raw === "assembly") authoringMode = raw;
    mode = normalizeMode(nextMode);
    if (mode === "editor") moveEditorWorkspace();

    projectButton?.classList.toggle("active", mode === "project");
    editorButton?.classList.toggle("active", mode === "editor");
    executeButton?.classList.toggle("active", mode === "execute");

    projectPanel?.classList.toggle("active", mode === "project");
    editorPanel?.classList.toggle("active", mode === "editor");
    executePanel?.classList.toggle("active", mode === "execute");

    // Clicking a mode button is a request to look at the main window. Every
    // run command also sets the mode, and that is not: in stacked mode it
    // replaced whatever panel the user was reading on each Step, which is the
    // single most common way to lose your place while following a program.
    if (options.userInitiated === true || typeof windowManager.focusForExecution !== "function") {
      windowManager.focus("window-main");
    } else {
      windowManager.focusForExecution("window-main");
    }
  }

  function syncForFileName(fileName, options = {}) {
    const name = String(fileName || "").trim();
    if (!name) return authoringMode;
    let target = null;
    const classification = typeof fileKindsModule.classifyFileName === "function"
      ? fileKindsModule.classifyFileName(name)
      : {
          isCFamily: /\.(c|c0|h|h0)$/i.test(name),
          isAssemblySource: /\.(s|asm|mips)$/i.test(name)
        };
    if (classification.isCFamily) target = "c0";
    else if (classification.isAssemblySource) target = "assembly";
    if (!target) return authoringMode;
    authoringMode = target;
    if (options.activate !== false) apply("editor");
    return target;
  }

  projectButton?.addEventListener("click", () => apply("project", { userInitiated: true }));
  editorButton?.addEventListener("click", () => apply("editor", { userInitiated: true }));
  executeButton?.addEventListener("click", () => apply("execute", { userInitiated: true }));

  apply("editor");

  return {
    setMode: apply,
    getMode: () => mode,
    getAuthoringMode: () => authoringMode,
    syncForFileName
  };
}
function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function scrollElementWithinContainer(target, container, options = {}) {
  if (!(target instanceof HTMLElement) || !(container instanceof HTMLElement)) return;
  const topInset = Number.isFinite(options.topInset) ? Math.max(0, options.topInset) : 0;
  const bottomInset = Number.isFinite(options.bottomInset) ? Math.max(0, options.bottomInset) : 0;
  const margin = Number.isFinite(options.margin) ? Math.max(0, options.margin) : 4;
  const containerRect = container.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const targetTop = targetRect.top - containerRect.top + container.scrollTop;
  const targetBottom = targetRect.bottom - containerRect.top + container.scrollTop;
  const viewTop = container.scrollTop + topInset;
  const viewBottom = container.scrollTop + container.clientHeight - bottomInset;

  if ((targetTop - margin) < viewTop) {
    container.scrollTop = Math.max(0, targetTop - topInset - margin);
    return;
  }
  if ((targetBottom + margin) > viewBottom) {
    container.scrollTop = Math.max(0, targetBottom + bottomInset + margin - container.clientHeight);
  }
}

  function createExecutePane(refs, engine) {
  const { execute } = refs;
  const DATA_COLUMNS_DESKTOP = 8;
  const DATA_COLUMNS_STACKED = 4;
  const DATA_ROWS_PER_PAGE = 16;
  const WORD_SIZE_BYTES = 4;
  const DATA_VIEW_MAX_RANGE = 0x01000000;

  // A phone cannot show eight words across, so the row is halved. Everything
  // downstream - row stride, page size, alignment, paging and the header - is
  // derived from this rather than assuming eight.
  function getDataColumns() {
    const desktop = refs.windows?.desktop;
    const stacked = desktop?.classList?.contains("desktop-stacked") === true;
    return stacked ? DATA_COLUMNS_STACKED : DATA_COLUMNS_DESKTOP;
  }

  function getDataRowBytes() {
    return getDataColumns() * WORD_SIZE_BYTES;
  }

  function getDataPageBytes() {
    return getDataColumns() * DATA_ROWS_PER_PAGE * WORD_SIZE_BYTES;
  }

  function alignToDataRow(address) {
    const value = Number(address) >>> 0;
    return (value - (value % getDataRowBytes())) >>> 0;
  }

  const DATA_BASE_PRESETS = [
    { key: "data", label: "0x10010000 (.data)", resolve: () => DEFAULT_MEMORY_MAP.dataBase >>> 0 },
    { key: "extern", label: "0x10000000 (.extern)", resolve: () => 0x10000000 },
    { key: "heap", label: "0x10040000 (heap)", resolve: () => DEFAULT_MEMORY_MAP.heapBase >>> 0 },
    { key: "gp", label: "current $gp", resolve: (snapshot) => alignToDataRow(getRegisterUnsigned(snapshot, "$gp", 0x10008000)) },
    { key: "sp", label: "current $sp", resolve: (snapshot) => alignToDataRow(getRegisterUnsigned(snapshot, "$sp", DEFAULT_MEMORY_MAP.stackBase >>> 0)) },
    { key: "text", label: "0x00400000 (.text)", resolve: () => DEFAULT_MEMORY_MAP.textBase >>> 0 },
    { key: "kdata", label: "0x90000000 (.kdata)", resolve: () => 0x90000000 },
    { key: "mmio", label: "0xffff0000 (MMIO)", resolve: () => DEFAULT_MEMORY_MAP.mmioBase >>> 0 }
  ];

  const PRESET_KEYS = new Set(DATA_BASE_PRESETS.map((preset) => preset.key));

  function getRegisterUnsigned(snapshot, name, fallback) {
    if (snapshot?.registers?.length) {
      const register = snapshot.registers.find((entry) => entry.name === name);
      if (register && Number.isFinite(register.valueUnsigned)) return register.valueUnsigned >>> 0;
      if (register && Number.isFinite(register.value)) return register.value >>> 0;
    }
    return fallback >>> 0;
  }

  function normalizeBaseSelection(value) {
    const key = String(value ?? "").trim();
    return PRESET_KEYS.has(key) ? key : "data";
  }

  function resolveBaseAddress(selection, snapshot) {
    const preset = DATA_BASE_PRESETS.find((entry) => entry.key === selection);
    if (!preset) return DEFAULT_MEMORY_MAP.dataBase >>> 0;
    const resolved = preset.resolve(snapshot);
    return Number.isFinite(resolved) ? (resolved >>> 0) : (DEFAULT_MEMORY_MAP.dataBase >>> 0);
  }

  const dataState = {
    baseSelection: normalizeBaseSelection(execute.dataBaseSelect?.value ?? "data"),
    pageOffset: 0,
    followWrites: true,
    hexAddresses: execute.dataHexAddresses?.checked !== false,
    hexValues: execute.dataHexValues?.checked !== false,
    ascii: execute.dataAscii?.checked === true
  };

  if (execute.dataBaseSelect) {
    execute.dataBaseSelect.value = dataState.baseSelection;
  }

  let lastSnapshot = null;
  let lastRenderOptions = {};

  const executeSplitState = {
    ratio: 0.56,
    minPaneHeight: 120,
    splitterHeight: 6
  };

  function applyExecuteSplit() {
    const executeWrap = refs.root.querySelector("#main-panel-execute .execute-wrap");
    if (!executeWrap || !execute.splitter) return;
    const total = executeWrap.clientHeight;
    if (total <= (executeSplitState.minPaneHeight * 2 + executeSplitState.splitterHeight)) {
      executeWrap.style.gridTemplateRows = `minmax(${executeSplitState.minPaneHeight}px, 1fr) ${executeSplitState.splitterHeight}px minmax(${executeSplitState.minPaneHeight}px, 1fr)`;
      return;
    }

    const available = total - executeSplitState.splitterHeight;
    const top = Math.round(Math.max(
      executeSplitState.minPaneHeight,
      Math.min(available - executeSplitState.minPaneHeight, available * executeSplitState.ratio)
    ));

    executeWrap.style.gridTemplateRows = `${top}px ${executeSplitState.splitterHeight}px minmax(${executeSplitState.minPaneHeight}px, 1fr)`;
  }

  (function setupExecuteSplitter() {
    const executeWrap = refs.root.querySelector("#main-panel-execute .execute-wrap");
    const splitter = execute.splitter;
    if (!executeWrap || !splitter) return;

    let dragState = null;

    const onPointerMove = (event) => {
      if (!dragState) return;
      event.preventDefault();
      const delta = event.clientY - dragState.startY;
      const available = dragState.wrapHeight - executeSplitState.splitterHeight;
      const nextTop = Math.max(
        executeSplitState.minPaneHeight,
        Math.min(available - executeSplitState.minPaneHeight, dragState.startTop + delta)
      );
      executeSplitState.ratio = nextTop / available;
      applyExecuteSplit();
    };

    const stopDrag = () => {
      if (!dragState) return;
      dragState = null;
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", stopDrag);
      window.removeEventListener("pointercancel", stopDrag);
    };

    splitter.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const rows = getComputedStyle(executeWrap).gridTemplateRows.split(" ");
      const currentTop = Number.parseFloat(rows[0]) || (executeWrap.clientHeight * executeSplitState.ratio);
      dragState = {
        startY: event.clientY,
        startTop: currentTop,
        wrapHeight: executeWrap.clientHeight
      };
      document.body.style.cursor = "row-resize";
      window.addEventListener("pointermove", onPointerMove, { passive: false });
      window.addEventListener("pointerup", stopDrag);
      window.addEventListener("pointercancel", stopDrag);
      splitter.addEventListener("lostpointercapture", stopDrag, { once: true });
      splitter.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });

    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => applyExecuteSplit());
      observer.observe(executeWrap);
    } else {
      window.addEventListener("resize", applyExecuteSplit);
    }

    applyExecuteSplit();
  })();

  const signed32 = (value) => value | 0;

  function asciiFromWord(value) {
    let text = "";
    for (let i = 3; i >= 0; i -= 1) {
      const code = (value >>> (i * 8)) & 0xff;
      text += code >= 32 && code <= 126 ? String.fromCharCode(code) : DEFAULT_SETTINGS.asciiNonPrint;
    }
    return text;
  }

  function formatAddress(address) {
    return dataState.hexAddresses ? toHex(address >>> 0) : `${address >>> 0}`;
  }

  function formatProgramAddress(address, addressHex, displayAddressesHex) {
    if (displayAddressesHex !== false) {
      if (typeof addressHex === "string" && addressHex.trim().length) return addressHex;
      return toHex(Number.isFinite(address) ? (address >>> 0) : 0);
    }
    return `${Number.isFinite(address) ? (address >>> 0) : 0}`;
  }

  function formatValue(value) {
    if (dataState.ascii) return asciiFromWord(value >>> 0);
    return dataState.hexValues ? toHex(value >>> 0) : `${signed32(value)}`;
  }

  function getPageStart(snapshot) {
    const baseAddress = resolveBaseAddress(dataState.baseSelection, snapshot);
    return (baseAddress + dataState.pageOffset) >>> 0;
  }

  function updateDataNavButtons() {
    if (execute.dataNavPrev) execute.dataNavPrev.disabled = dataState.pageOffset === 0;
    if (execute.dataNavNext) execute.dataNavNext.disabled = dataState.pageOffset >= (DATA_VIEW_MAX_RANGE - getDataPageBytes());
  }

  function rerender() {
    if (!lastSnapshot) return;
    api.render(lastSnapshot, { ...lastRenderOptions, keepDataPage: true });
  }

  function browseDataPage() {
    dataState.followWrites = false;
    rerender();
    const dataTableWrap = execute.dataBody.closest(".data-table-wrap");
    if (dataTableWrap) dataTableWrap.scrollTop = 0;
  }

  function refreshBaseOptions(snapshot) {
    if (!execute.dataBaseSelect) return;
    DATA_BASE_PRESETS.forEach((preset) => {
      const option = execute.dataBaseSelect.querySelector(`option[value="${preset.key}"]`);
      if (!option) return;
      if (preset.key === "gp" || preset.key === "sp") {
        const current = resolveBaseAddress(preset.key, snapshot);
        option.textContent = translateText("{label} ({address})", {
          label: translateText(preset.label),
          address: toHex(current)
        });
        return;
      }
      option.textContent = translateText(preset.label);
    });
    execute.dataBaseSelect.value = dataState.baseSelection;
  }

  function addressInSelectedRange(address, selection, snapshot) {
    const base = resolveBaseAddress(selection, snapshot);
    if (address < base) return false;
    return (address - base) < DATA_VIEW_MAX_RANGE;
  }

  function pickSelectionForAddress(address, snapshot) {
    if (addressInSelectedRange(address, dataState.baseSelection, snapshot)) return dataState.baseSelection;
    for (const preset of DATA_BASE_PRESETS) {
      if (addressInSelectedRange(address, preset.key, snapshot)) return preset.key;
    }
    return dataState.baseSelection;
  }

  function getLatestChangedAddress(changedDataAddresses) {
    let latest = null;
    changedDataAddresses.forEach((address) => {
      latest = address >>> 0;
    });
    return latest;
  }

  function isCompactDataControlsMode() {
    return refs.root?.classList?.contains("desktop-stacked") === true
      || refs.windows?.desktop?.classList?.contains("desktop-stacked") === true
      || (window.innerWidth || 0) < 800;
  }

  function refreshDataControlLabels() {
    const compact = isCompactDataControlsMode();
    if (execute.dataHexAddressesLabel instanceof HTMLElement) {
      execute.dataHexAddressesLabel.lastChild?.remove?.();
      execute.dataHexAddressesLabel.append(` ${translateText(compact ? "Hex Addr." : "Hexadecimal Addresses")}`);
    }
    if (execute.dataHexValuesLabel instanceof HTMLElement) {
      execute.dataHexValuesLabel.lastChild?.remove?.();
      execute.dataHexValuesLabel.append(` ${translateText(compact ? "Hex. Val." : "Hexadecimal Values")}`);
    }

    const suffixes = ["0", "4", "8", "c", "10", "14", "18", "1c"];
    const columns = getDataColumns();
    execute.dataHeaders?.forEach((header, index) => {
      if (!(header instanceof HTMLElement)) return;
      // The markup always carries eight headers; the narrow layout renders
      // four cells per row, so the rest are taken out of the table.
      header.hidden = index >= columns;
      if (index >= columns) return;
      const suffix = suffixes[index] || "0";
      header.textContent = translateText(compact ? "Value+{offset}" : "Value (+{offset})", { offset: suffix });
    });
  }

  execute.dataNavPrev?.addEventListener("click", () => {
    dataState.pageOffset = Math.max(0, dataState.pageOffset - getDataPageBytes());
    browseDataPage();
  });

  execute.dataNavNext?.addEventListener("click", () => {
    dataState.pageOffset = Math.min(DATA_VIEW_MAX_RANGE - getDataPageBytes(), dataState.pageOffset + getDataPageBytes());
    browseDataPage();
  });

  execute.dataBaseSelect?.addEventListener("change", () => {
    dataState.baseSelection = normalizeBaseSelection(execute.dataBaseSelect.value);
    dataState.pageOffset = 0;
    browseDataPage();
  });

  execute.dataHexAddresses?.addEventListener("change", () => {
    dataState.hexAddresses = execute.dataHexAddresses.checked;
    rerender();
  });

  execute.dataHexValues?.addEventListener("change", () => {
    dataState.hexValues = execute.dataHexValues.checked;
    rerender();
  });

  execute.dataAscii?.addEventListener("change", () => {
    dataState.ascii = execute.dataAscii.checked;
    rerender();
  });

  // On a phone the Execute split can show the messages pane in its bottom half
  // instead of the data segment. The pane is moved rather than copied, so it
  // keeps its listeners and carries on updating wherever it sits.
  const bottomSwitch = document.querySelector("#execute-bottom-switch");
  let bottomPane = "data";

  function getMessagesPane() {
    return document.querySelector("#window-messages .messages-pane")
      || document.querySelector(".messages-pane");
  }

  function setBottomPane(next) {
    const target = next === "messages" ? "messages" : "data";
    const body = execute.dataBody?.closest(".data-subwindow-body")
      || document.querySelector(".data-subwindow-body");
    const pane = getMessagesPane();
    const dataWrap = body?.querySelector(".data-table-wrap");
    const messagesWindow = document.getElementById("window-messages");
    if (!body || !pane || !dataWrap || !messagesWindow) return;

    bottomPane = target;
    if (target === "messages") {
      if (pane.parentElement !== body) body.appendChild(pane);
    } else if (pane.parentElement === body) {
      messagesWindow.appendChild(pane);
    }
    // Hide every sibling, not just the table: the base selector, the paging
    // arrows and the display-base checkboxes live beside it and would
    // otherwise sit on top of the messages pane.
    [...body.children].forEach((child) => {
      child.hidden = child !== pane && target === "messages";
    });
    pane.hidden = false;
    // The messages window would otherwise offer an empty panel while its
    // content is on loan to the split.
    messagesWindow.classList.toggle("pane-on-loan", target === "messages");

    bottomSwitch?.querySelectorAll(".execute-bottom-btn").forEach((button) => {
      const active = button.dataset.bottom === target;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", active ? "true" : "false");
    });

    // The window manager owns the panel tabs and has to drop or restore the
    // messages entry; it listens for this rather than being reached into.
    window.dispatchEvent(new CustomEvent("webmars:mobile-panels-changed"));
  }

  bottomSwitch?.querySelectorAll(".execute-bottom-btn").forEach((button) => {
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => setBottomPane(button.dataset.bottom));
  });

  window.addEventListener("webmars:mobile-mode-changed", (event) => {
    // Execute can temporarily host the Messages pane in its lower half. If
    // the user leaves that mobile mode, return the pane before hiding the
    // Execute switcher or the Messages tab would disappear with it.
    if (event.detail?.mode !== "run" && bottomPane === "messages") setBottomPane("data");
  });

  const VIRTUAL_TEXT_THRESHOLD = 150;
  const VIRTUAL_TEXT_OVERSCAN = 12;
  const VIRTUAL_TEXT_DEFAULT_ROW_HEIGHT = 20;
  let lastDataColumns = getDataColumns();
  let textRowMap = new Map();
  let lastCurrentTextRow = null;
  let lastScrolledTextRow = null;
  let lastScrolledDataAddress = null;
  let dataCellCache = null;
  let cachedTextHeaderHeight = -1;
  let cachedDataHeaderHeight = -1;
  let executeScrollFrame = null;
  let pendingTextScrollRow = null;
  let pendingDataScrollCell = null;
  let virtualTextState = null;
  let virtualScrollBound = false;
  let virtualScrollFrame = null;
  let lastVirtualPc = null;

  function buildTextRowHtml(row, isCurrent, disableHighlights, displayAddressesHex) {
    const checked = row.breakpoint ? "checked" : "";
    const classes = [];
    if (isCurrent && !disableHighlights) classes.push("current-row", "updated-row");
    const cls = classes.join(" ");
    return `<tr class="${cls}" data-text-address="${row.address}"><td><input type="checkbox" data-breakpoint-address="${row.address}" ${checked}></td><td>${formatProgramAddress(row.address, row.addressHex, displayAddressesHex)}</td><td>${escapeHtml(row.code)}</td><td>${escapeHtml(row.basic)}</td><td>${escapeHtml(row.source)}</td></tr>`;
  }

  function renderVirtualTextSlice(force = false) {
    const state = virtualTextState;
    if (!state) return null;
    const wrap = state.wrap;
    const total = state.rows.length;
    const rowH = state.rowHeight;
    const viewH = Math.max(180, wrap.clientHeight || 320);
    const scrollTop = Math.max(0, wrap.scrollTop || 0);
    const visibleStart = Math.max(0, Math.floor(scrollTop / rowH));
    const visibleCount = Math.max(10, Math.ceil(viewH / rowH));
    const start = Math.max(0, visibleStart - VIRTUAL_TEXT_OVERSCAN);
    const end = Math.min(total, visibleStart + visibleCount + VIRTUAL_TEXT_OVERSCAN);
    if (!force && start === state.lastStart && end === state.lastEnd) {
      return lastCurrentTextRow;
    }
    state.lastStart = start;
    state.lastEnd = end;
    const topH = start * rowH;
    const bottomH = Math.max(0, (total - end) * rowH);
    const activePc = state.disableHighlights || !Number.isFinite(state.activePc) ? -1 : (state.activePc >>> 0);
    const parts = [];
    if (topH > 0) {
      parts.push(`<tr class="virtual-spacer" aria-hidden="true"><td colspan="5" style="height:${topH}px;padding:0;border:0"></td></tr>`);
    }
    for (let i = start; i < end; i += 1) {
      const row = state.rows[i];
      parts.push(buildTextRowHtml(row, (row.address >>> 0) === activePc, state.disableHighlights, state.displayAddressesHex));
    }
    if (bottomH > 0) {
      parts.push(`<tr class="virtual-spacer" aria-hidden="true"><td colspan="5" style="height:${bottomH}px;padding:0;border:0"></td></tr>`);
    }
    execute.textBody.innerHTML = parts.join("");
    textRowMap = new Map();
    lastCurrentTextRow = null;
    if (execute.textBody.rows) {
      const domRows = execute.textBody.rows;
      for (let i = 0; i < domRows.length; i += 1) {
        const tr = domRows[i];
        const rawAddr = tr.dataset?.textAddress;
        if (rawAddr != null && rawAddr !== "") {
          const addr = Number(rawAddr) >>> 0;
          textRowMap.set(addr, tr);
          if (tr.classList?.contains("current-row")) lastCurrentTextRow = tr;
        }
      }
      if (!state.rowHeightMeasured) {
        const sample = domRows[topH > 0 ? 1 : 0];
        const measured = sample?.getBoundingClientRect?.().height || 0;
        if (measured >= 12 && measured <= 48) {
          state.rowHeight = measured;
          state.rowHeightMeasured = true;
        }
      }
    }
    return lastCurrentTextRow;
  }

  function ensureVirtualScrollListener(wrap) {
    if (virtualScrollBound || !wrap || typeof wrap.addEventListener !== "function") return;
    virtualScrollBound = true;
    wrap.addEventListener("scroll", () => {
      if (!virtualTextState || virtualScrollFrame !== null) return;
      if (typeof window.requestAnimationFrame !== "function") {
        renderVirtualTextSlice(false);
        return;
      }
      virtualScrollFrame = window.requestAnimationFrame(() => {
        virtualScrollFrame = null;
        renderVirtualTextSlice(false);
      });
    }, { passive: true });
  }

  function clearExecuteScrollState() {
    if (executeScrollFrame !== null && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(executeScrollFrame);
    }
    executeScrollFrame = null;
    pendingTextScrollRow = null;
    pendingDataScrollCell = null;
  }

  function scheduleExecuteScroll(textRow, dataCell) {
    if (textRow) pendingTextScrollRow = textRow;
    if (dataCell) pendingDataScrollCell = dataCell;
    if (!pendingTextScrollRow && !pendingDataScrollCell) return;
    if (typeof window.requestAnimationFrame !== "function") return;
    if (executeScrollFrame !== null) return;
    executeScrollFrame = window.requestAnimationFrame(() => {
      executeScrollFrame = null;
      const tRow = pendingTextScrollRow;
      const dCell = pendingDataScrollCell;
      pendingTextScrollRow = null;
      pendingDataScrollCell = null;
      if (tRow && tRow.isConnected) {
        const textTableWrap = execute.textBody.closest?.(".text-table-wrap");
        if (textTableWrap) {
          if (cachedTextHeaderHeight < 0) {
            const textHeader = textTableWrap.querySelector?.("thead");
            cachedTextHeaderHeight = textHeader instanceof HTMLElement ? textHeader.getBoundingClientRect().height : 0;
          }
          scrollElementWithinContainer(tRow, textTableWrap, {
            topInset: cachedTextHeaderHeight,
            margin: 6
          });
        }
      }
      if (dCell && dCell.isConnected) {
        const dataTableWrap = execute.dataBody.closest?.(".data-table-wrap");
        if (dataTableWrap) {
          if (cachedDataHeaderHeight < 0) {
            const dataHeader = dataTableWrap.querySelector?.("thead");
            cachedDataHeaderHeight = dataHeader instanceof HTMLElement ? dataHeader.getBoundingClientRect().height : 0;
          }
          scrollElementWithinContainer(dCell, dataTableWrap, {
            topInset: cachedDataHeaderHeight,
            margin: 6
          });
        }
      }
    });
  }

  window.addEventListener("resize", () => {
    cachedTextHeaderHeight = -1;
    cachedDataHeaderHeight = -1;
    refreshDataControlLabels();
    // The desktop split has no switcher, so anything on loan goes home.
    if (getDataColumns() === DATA_COLUMNS_DESKTOP && bottomPane !== "data") setBottomPane("data");
    const columns = getDataColumns();
    if (columns === lastDataColumns) return;
    lastDataColumns = columns;
    dataCellCache = null;
    // Halving the row also halves the page, so the current offset has to land
    // on a boundary of the new geometry before the table is drawn again.
    const pageBytes = getDataPageBytes();
    dataState.pageOffset = Math.floor(dataState.pageOffset / pageBytes) * pageBytes;
    rerender();
  });

  const api = {
    render(snapshot, options = {}) {
      const changedDataAddresses = options.changedDataAddresses ?? new Set();
      const focusDataAddress = Number.isFinite(options.focusDataAddress) ? (options.focusDataAddress >>> 0) : null;
      const disableHighlights = options.disableHighlights === true;
      const disableAutoScroll = options.disableAutoScroll === true;
      const displayAddressesHex = options.displayAddressesHex !== false;
      const sameAssembly = Boolean(lastSnapshot)
        && Number(snapshot?.runtimeRevision) === Number(lastSnapshot?.runtimeRevision);
      if (!sameAssembly) dataState.followWrites = true;
      const preservesProgramRows = snapshot?.textRowsIncluded === false
        && lastSnapshot
        && snapshot?.assembled === true
        && sameAssembly;
      if (preservesProgramRows) {
        snapshot = {
          ...lastSnapshot,
          ...snapshot,
          textRows: Array.isArray(lastSnapshot.textRows) ? lastSnapshot.textRows : [],
          labels: snapshot?.labelsIncluded === false && Array.isArray(lastSnapshot.labels)
            ? lastSnapshot.labels
            : (Array.isArray(snapshot.labels) ? snapshot.labels : [])
        };
      } else if (
        // One assembly never loses its rows halfway: a snapshot that claims to
        // carry them but arrives empty would blank a program that is still loaded.
        snapshot?.assembled === true
        && sameAssembly
        && Array.isArray(snapshot.textRows) && snapshot.textRows.length === 0
        && Array.isArray(lastSnapshot.textRows) && lastSnapshot.textRows.length > 0
      ) {
        snapshot = {
          ...snapshot,
          textRows: lastSnapshot.textRows,
          labels: Array.isArray(snapshot.labels) && snapshot.labels.length
            ? snapshot.labels
            : (Array.isArray(lastSnapshot.labels) ? lastSnapshot.labels : [])
        };
      }
      // The incremental path only moves highlights, so it has to be sure the table
      // on screen is still the program this snapshot describes.
      const renderedRowCount = execute.textBody.dataset?.rowCount != null
        ? Number(execute.textBody.dataset.rowCount)
        : execute.textBody.querySelectorAll("tr[data-text-address]").length;
      const incrementalRuntime = options.incrementalRuntime === true
        && lastSnapshot
        && sameAssembly
        && renderedRowCount > 0
        && (!Array.isArray(lastSnapshot.textRows) || lastSnapshot.textRows.length === renderedRowCount);
      if (incrementalRuntime) {
        snapshot = {
          ...lastSnapshot,
          ...snapshot,
          textRows: snapshot?.textRowsIncluded === false && Array.isArray(lastSnapshot.textRows)
            ? lastSnapshot.textRows
            : (Array.isArray(snapshot.textRows) ? snapshot.textRows : []),
          labels: snapshot?.labelsIncluded === false && Array.isArray(lastSnapshot.labels)
            ? lastSnapshot.labels
            : (Array.isArray(snapshot.labels) ? snapshot.labels : [])
        };
      }
      lastSnapshot = snapshot;
      lastRenderOptions = {
        ...options,
        changedDataAddresses: new Set(changedDataAddresses),
        focusDataAddress
      };

      let currentTextRow = null;
      if (incrementalRuntime && virtualTextState) {
        const nextPc = Number.isFinite(snapshot.pc) ? (snapshot.pc >>> 0) : null;
        virtualTextState.activePc = nextPc;
        virtualTextState.disableHighlights = disableHighlights;
        if (lastCurrentTextRow) {
          lastCurrentTextRow.classList.remove("current-row", "updated-row");
          lastCurrentTextRow = null;
        }
        if (!disableHighlights && nextPc !== null) {
          currentTextRow = textRowMap.get(nextPc) || null;
          if (currentTextRow) {
            currentTextRow.classList.add("current-row", "updated-row");
            lastCurrentTextRow = currentTextRow;
          } else if (!disableAutoScroll && nextPc !== lastVirtualPc) {
            const idx = virtualTextState.addrToIndex.get(nextPc);
            if (idx != null) {
              const rowH = virtualTextState.rowHeight;
              const viewH = Math.max(180, virtualTextState.wrap.clientHeight || 320);
              virtualTextState.wrap.scrollTop = Math.max(0, (idx * rowH) - (viewH * 0.35));
              currentTextRow = renderVirtualTextSlice(true);
            }
          }
        }
        lastVirtualPc = nextPc;
      } else if (incrementalRuntime) {
        if (textRowMap.size > 0) {
          if (lastCurrentTextRow) {
            lastCurrentTextRow.classList.remove("current-row", "updated-row");
            lastCurrentTextRow = null;
          }
          if (!disableHighlights && Number.isFinite(snapshot.pc)) {
            currentTextRow = textRowMap.get(snapshot.pc >>> 0) || null;
            if (currentTextRow) {
              currentTextRow.classList.add("current-row", "updated-row");
              lastCurrentTextRow = currentTextRow;
            }
          }
        } else {
          execute.textBody.querySelectorAll("tr.current-row, tr.updated-row").forEach((row) => {
            row.classList.remove("current-row", "updated-row");
          });
          if (!disableHighlights && Number.isFinite(snapshot.pc)) {
            currentTextRow = execute.textBody.querySelector(`tr[data-text-address="${snapshot.pc >>> 0}"]`);
            currentTextRow?.classList.add("current-row", "updated-row");
            lastCurrentTextRow = currentTextRow;
          }
        }
      } else {
        const textWrap = typeof document?.createElement === "function"
          ? execute.textBody.closest?.(".text-table-wrap")
          : null;
        if (textWrap && snapshot.textRows.length > VIRTUAL_TEXT_THRESHOLD) {
          const addrToIndex = new Map();
          let activePc = Number.isFinite(snapshot.pc) ? (snapshot.pc >>> 0) : null;
          for (let i = 0; i < snapshot.textRows.length; i += 1) {
            const row = snapshot.textRows[i];
            addrToIndex.set(row.address >>> 0, i);
            if (row.isCurrent && activePc === null) activePc = row.address >>> 0;
          }
          virtualTextState = {
            rows: snapshot.textRows,
            addrToIndex,
            wrap: textWrap,
            displayAddressesHex,
            disableHighlights,
            activePc,
            rowHeight: VIRTUAL_TEXT_DEFAULT_ROW_HEIGHT,
            rowHeightMeasured: false,
            lastStart: -1,
            lastEnd: -1
          };
          lastVirtualPc = activePc;
          ensureVirtualScrollListener(textWrap);
          if (execute.textBody.dataset) execute.textBody.dataset.rowCount = String(snapshot.textRows.length);
          currentTextRow = renderVirtualTextSlice(true);
          lastScrolledTextRow = null;
        } else {
          virtualTextState = null;
          lastVirtualPc = null;
          execute.textBody.innerHTML = snapshot.textRows.length
            ? snapshot.textRows.map((row) => buildTextRowHtml(row, row.isCurrent, disableHighlights, displayAddressesHex)).join("")
            : `<tr><td colspan="5" class="muted">${escapeHtml(translateText("No text segment loaded."))}</td></tr>`;
          if (execute.textBody.dataset) execute.textBody.dataset.rowCount = String(snapshot.textRows.length);
          textRowMap = new Map();
          lastCurrentTextRow = null;
          lastScrolledTextRow = null;
          if (execute.textBody.rows && execute.textBody.rows.length > 0 && snapshot.textRows.length > 0) {
            const domRows = execute.textBody.rows;
            for (let i = 0; i < domRows.length; i += 1) {
              const tr = domRows[i];
              const rawAddr = tr.dataset?.textAddress;
              if (rawAddr != null && rawAddr !== "") {
                const addr = Number(rawAddr) >>> 0;
                textRowMap.set(addr, tr);
                if (tr.classList?.contains("current-row")) {
                  lastCurrentTextRow = tr;
                  currentTextRow = tr;
                }
              }
            }
          }
        }

        execute.labelsList.innerHTML = snapshot.labels.length
          ? snapshot.labels.map((entry) => `<li>${escapeHtml(entry.label)} = ${formatProgramAddress(entry.address, entry.addressHex, displayAddressesHex)}</li>`).join("")
          : `<li class="muted">${escapeHtml(translateText("No labels"))}</li>`;

        refreshBaseOptions(snapshot);
      }

      const latestChangedAddress = getLatestChangedAddress(changedDataAddresses);
      const activeDataAddress = focusDataAddress ?? latestChangedAddress;
      const currentWriteAddress = changedDataAddresses.size
        ? ((focusDataAddress != null && changedDataAddresses.has(focusDataAddress)) ? focusDataAddress : latestChangedAddress)
        : null;
      const followWrite = dataState.followWrites && !disableAutoScroll && options.keepDataPage !== true
        && currentWriteAddress != null;
      if (followWrite) {
        const nextSelection = pickSelectionForAddress(currentWriteAddress, snapshot);
        if (nextSelection !== dataState.baseSelection) {
          dataState.baseSelection = nextSelection;
          if (execute.dataBaseSelect) execute.dataBaseSelect.value = nextSelection;
        }

        const baseAddress = resolveBaseAddress(dataState.baseSelection, snapshot);
        if (currentWriteAddress >= baseAddress && (currentWriteAddress - baseAddress) < DATA_VIEW_MAX_RANGE) {
          const relative = currentWriteAddress - baseAddress;
          dataState.pageOffset = Math.floor(relative / getDataPageBytes()) * getDataPageBytes();
        }
      }

      const pageStart = getPageStart(snapshot);
      const dataCols = getDataColumns();
      const memoryWords = snapshot.memoryWords instanceof Map ? snapshot.memoryWords : new Map(snapshot.memoryWords ?? []);
      const canPatchDataDom = typeof document?.createElement === "function" && execute.dataBody.rows;
      let focusDataCell = null;

      if (
        canPatchDataDom
        && dataCellCache
        && dataCellCache.pageStart === pageStart
        && dataCellCache.cols === dataCols
        && dataCellCache.displayHex === dataState.hexAddresses
        && dataCellCache.cellTds.length === DATA_ROWS_PER_PAGE * dataCols
      ) {
        if (dataCellCache.activeTd) {
          dataCellCache.activeTd.classList.remove("active-data-cell");
          dataCellCache.activeTd = null;
        }
        if (dataCellCache.updatedTd) {
          dataCellCache.updatedTd.classList.remove("updated-cell");
          dataCellCache.updatedTd = null;
        }
        const valFormatChanged = dataCellCache.valHex !== dataState.hexValues || dataCellCache.ascii !== dataState.ascii;
        dataCellCache.valHex = dataState.hexValues;
        dataCellCache.ascii = dataState.ascii;
        let cellIdx = 0;
        for (let rowIndex = 0; rowIndex < DATA_ROWS_PER_PAGE; rowIndex += 1) {
          const rowAddress = (pageStart + rowIndex * dataCols * WORD_SIZE_BYTES) >>> 0;
          for (let col = 0; col < dataCols; col += 1) {
            const cellAddress = (rowAddress + col * WORD_SIZE_BYTES) >>> 0;
            const rawValue = memoryWords.get(cellAddress) ?? 0;
            if (valFormatChanged || dataCellCache.lastRaw[cellIdx] !== rawValue) {
              dataCellCache.lastRaw[cellIdx] = rawValue;
              const formatted = formatValue(rawValue);
              const span = dataCellCache.cellSpans[cellIdx];
              if (span && span.textContent !== formatted) span.textContent = formatted;
            }
            if (!disableHighlights && activeDataAddress != null && cellAddress === activeDataAddress) {
              const td = dataCellCache.cellTds[cellIdx];
              td.classList.add("active-data-cell");
              dataCellCache.activeTd = td;
            }
            if (!disableHighlights && currentWriteAddress != null && cellAddress === currentWriteAddress) {
              const td = dataCellCache.cellTds[cellIdx];
              td.classList.add("updated-cell");
              dataCellCache.updatedTd = td;
              focusDataCell = td;
            } else if (followWrite && currentWriteAddress != null && cellAddress === currentWriteAddress) {
              focusDataCell = dataCellCache.cellTds[cellIdx];
            }
            cellIdx += 1;
          }
        }
      } else {
        const rows = [];
        const rawSnapshot = canPatchDataDom ? [] : null;
        for (let rowIndex = 0; rowIndex < DATA_ROWS_PER_PAGE; rowIndex += 1) {
          const rowAddress = (pageStart + rowIndex * dataCols * WORD_SIZE_BYTES) >>> 0;
          const valueCells = [];

          for (let col = 0; col < dataCols; col += 1) {
            const cellAddress = (rowAddress + col * WORD_SIZE_BYTES) >>> 0;
            const rawValue = memoryWords.get(cellAddress) ?? 0;
            if (rawSnapshot) rawSnapshot.push(rawValue);
            const isActiveCell = activeDataAddress != null && cellAddress === activeDataAddress;
            const cellUpdated = currentWriteAddress != null && cellAddress === currentWriteAddress;

            const cellClasses = [];
            if (!disableHighlights && isActiveCell) cellClasses.push("active-data-cell");
            if (!disableHighlights && cellUpdated) cellClasses.push("updated-cell");
            const cellClass = cellClasses.join(" ");

            valueCells.push(`<td class="${cellClass}" data-data-address="${cellAddress}"><span class="data-cell-text">${escapeHtml(formatValue(rawValue))}</span></td>`);
          }

          rows.push(`<tr data-row-address="${rowAddress}"><td>${formatAddress(rowAddress)}</td>${valueCells.join("")}</tr>`);
        }

        execute.dataBody.innerHTML = rows.join("");
        if (canPatchDataDom && execute.dataBody.rows.length === DATA_ROWS_PER_PAGE) {
          const cellTds = [];
          const cellSpans = [];
          let activeTd = null;
          let updatedTd = null;
          let cellIdx = 0;
          for (let r = 0; r < DATA_ROWS_PER_PAGE; r += 1) {
            const tr = execute.dataBody.rows[r];
            for (let c = 0; c < dataCols; c += 1) {
              const td = tr.cells[c + 1];
              cellTds.push(td);
              cellSpans.push(td?.firstChild || td);
              if (td?.classList?.contains("active-data-cell")) activeTd = td;
              if (td?.classList?.contains("updated-cell")) {
                updatedTd = td;
                focusDataCell = td;
              }
              cellIdx += 1;
            }
          }
          dataCellCache = {
            pageStart,
            cols: dataCols,
            displayHex: dataState.hexAddresses,
            valHex: dataState.hexValues,
            ascii: dataState.ascii,
            cellTds,
            cellSpans,
            lastRaw: rawSnapshot,
            activeTd,
            updatedTd
          };
        } else {
          dataCellCache = null;
        }
      }
      refreshDataControlLabels();

      if (!disableAutoScroll) {
        const nextTextScroll = (currentTextRow && currentTextRow !== lastScrolledTextRow) ? currentTextRow : null;
        if (nextTextScroll) lastScrolledTextRow = nextTextScroll;
        const nextDataScroll = (followWrite && currentWriteAddress != null && currentWriteAddress !== lastScrolledDataAddress)
          ? (focusDataCell || execute.dataBody.querySelector?.(`td[data-data-address="${currentWriteAddress}"]`) || null)
          : null;
        if (followWrite && currentWriteAddress != null) lastScrolledDataAddress = currentWriteAddress;
        if (nextTextScroll || nextDataScroll) {
          if (typeof window.requestAnimationFrame === "function") {
            scheduleExecuteScroll(nextTextScroll, nextDataScroll);
          } else {
            if (nextTextScroll) {
              const textTableWrap = execute.textBody.closest?.(".text-table-wrap");
              const textHeader = textTableWrap?.querySelector?.("thead");
              if (textTableWrap) {
                scrollElementWithinContainer(nextTextScroll, textTableWrap, {
                  topInset: textHeader instanceof HTMLElement ? textHeader.getBoundingClientRect().height : 0,
                  margin: 6
                });
              }
            }
            if (nextDataScroll) {
              const dataTableWrap = execute.dataBody.closest?.(".data-table-wrap");
              const dataHeader = dataTableWrap?.querySelector?.("thead");
              if (dataTableWrap) {
                scrollElementWithinContainer(nextDataScroll, dataTableWrap, {
                  topInset: dataHeader instanceof HTMLElement ? dataHeader.getBoundingClientRect().height : 0,
                  margin: 6
                });
              }
            }
          }
        }
      } else {
        clearExecuteScrollState();
      }

      updateDataNavButtons();
    },

    onToggleBreakpoint(handler) {
      execute.textBody.addEventListener("change", (event) => {
        const target = event.target;
        if (!(target instanceof HTMLInputElement)) return;
        const addr = target.dataset.breakpointAddress;
        if (!addr) return;
        const numericAddr = Number(addr);
        if (virtualTextState) {
          const idx = virtualTextState.addrToIndex.get(numericAddr >>> 0);
          if (idx != null && virtualTextState.rows[idx]) {
            virtualTextState.rows[idx].breakpoint = target.checked;
          }
        }
        handler(numericAddr);
      });
    }
  };

  return api;
}

function formatNumericDisplay(value) {
  if (!Number.isFinite(value)) return String(value);
  const abs = Math.abs(value);
  if ((abs >= 1e6 || (abs > 0 && abs < 1e-4)) && abs !== 0) return value.toExponential(5);
  return String(value);
}

function formatCop1Float(rawValue) {
  const buffer = new ArrayBuffer(4);
  const view = new DataView(buffer);
  view.setInt32(0, rawValue | 0, false);
  return formatNumericDisplay(view.getFloat32(0, false));
}

function formatCop1Double(lowWord, highWord) {
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setInt32(0, highWord | 0, false);
  view.setInt32(4, lowWord | 0, false);
  return formatNumericDisplay(view.getFloat64(0, false));
}

function createRegistersPane(refs) {
  const cop0RowsLikeMars = [
    { number: 8, name: "$8 (vaddr)" },
    { number: 12, name: "$12 (status)" },
    { number: 13, name: "$13 (cause)" },
    { number: 14, name: "$14 (epc)" }
  ];
  const cop0RowsSystemMode = [
    { number: 0, name: "$0 (Index)" },
    { number: 1, name: "$1 (Random)" },
    { number: 2, name: "$2 (EntryLo0)" },
    { number: 3, name: "$3 (EntryLo1)" },
    { number: 4, name: "$4 (Context)" },
    { number: 5, name: "$5 (PageMask)" },
    { number: 6, name: "$6 (Wired)" },
    { number: 8, name: "$8 (BadVAddr)" },
    { number: 9, name: "$9 (Count)" },
    { number: 10, name: "$10 (EntryHi)" },
    { number: 11, name: "$11 (Compare)" },
    { number: 12, name: "$12 (Status)" },
    { number: 13, name: "$13 (Cause)" },
    { number: 14, name: "$14 (EPC)" },
    { number: 15, name: "$15 (PRId)" },
    { number: 16, name: "$16 (Config)" },
    { number: 30, name: "$30 (ErrorEPC)" }
  ];
  const marsRegisterOrder = [
    "$zero", "$at", "$v0", "$v1", "$a0", "$a1", "$a2", "$a3",
    "$t0", "$t1", "$t2", "$t3", "$t4", "$t5", "$t6", "$t7",
    "$s0", "$s1", "$s2", "$s3", "$s4", "$s5", "$s6", "$s7",
    "$t8", "$t9", "$k0", "$k1", "$gp", "$sp", "$fp", "$ra",
    "$pc", "$hi", "$lo"
  ];
  const marsRegisterOrderIndex = new Map(marsRegisterOrder.map((name, index) => [name, index]));
  const sortRegistersLikeMars = (rows) => {
    const list = Array.isArray(rows) ? rows.slice() : [];
    return list.sort((a, b) => {
      const aName = String(a?.name || "");
      const bName = String(b?.name || "");
      const aRank = marsRegisterOrderIndex.has(aName) ? marsRegisterOrderIndex.get(aName) : Number.POSITIVE_INFINITY;
      const bRank = marsRegisterOrderIndex.has(bName) ? marsRegisterOrderIndex.get(bName) : Number.POSITIVE_INFINITY;
      if (aRank !== bRank) return aRank - bRank;

      const aIndex = Number.isFinite(a?.index) ? Number(a.index) : Number.POSITIVE_INFINITY;
      const bIndex = Number.isFinite(b?.index) ? Number(b.index) : Number.POSITIVE_INFINITY;
      if (aIndex !== bIndex) return aIndex - bIndex;
      return aName.localeCompare(bName);
    });
  };
  const isStackedLayout = () => (
    refs.root?.classList?.contains("desktop-stacked") === true
    || refs.windows?.desktop?.classList?.contains("desktop-stacked") === true
  );

  let previousCop0 = null;
  let previousCop1 = null;
  let previousFlags = null;
  let lastCopDisplayHex = null;
  let lastCopHighlightsDisabled = null;
  let lastCop0SystemMode = false;
  let lastFlagsRendered = false;
  let cop1FlagToggleHandler = null;
  let registerRowMap = new Map();
  let lastScrolledRegRow = null;
  let regScrollFrame = null;
  let pendingRegScrollRow = null;

  function scheduleRegisterScroll(row) {
    if (!row || typeof window.requestAnimationFrame !== "function") return;
    pendingRegScrollRow = row;
    if (regScrollFrame !== null) return;
    regScrollFrame = window.requestAnimationFrame(() => {
      regScrollFrame = null;
      const target = pendingRegScrollRow;
      pendingRegScrollRow = null;
      if (!target || !target.isConnected || isStackedLayout()) return;
      const registerBody = target.closest?.(".register-body");
      if (registerBody) scrollElementWithinContainer(target, registerBody);
    });
  }

  function arrayEquals(a, b, len) {
    if (!a || !b) return false;
    for (let i = 0; i < len; i += 1) {
      if ((a[i] | 0) !== (b[i] | 0)) return false;
    }
    return true;
  }

  refs.registers.cop1Flags?.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const index = Number.parseInt(String(target.dataset.cop1Flag ?? ""), 10);
    if (!Number.isFinite(index) || index < 0 || index > 7) return;
    cop1FlagToggleHandler?.(index, target.checked ? 1 : 0);
  });

  return {
    onToggleCop1Flag(handler) {
      cop1FlagToggleHandler = typeof handler === "function" ? handler : null;
    },
    render(snapshotOrRows, changedRegisters = new Set(), options = {}) {
      const disableHighlights = options.disableHighlights === true;
      const disableAutoScroll = options.disableAutoScroll === true;
      const displayValuesHex = options.displayValuesHex === true;
      const snapshot = Array.isArray(snapshotOrRows)
        ? { registers: snapshotOrRows }
        : (snapshotOrRows && typeof snapshotOrRows === "object" ? snapshotOrRows : { registers: [] });
      const incrementalRuntime = options.incrementalRuntime === true
        && refs.registers.body.querySelector("tr[data-register-key]");

      const registerRows = sortRegistersLikeMars(Array.isArray(snapshot.registers) ? snapshot.registers : []);
      let firstChangedRow = null;
      if (incrementalRuntime) {
        const renderedRows = registerRowMap.size > 0
          ? registerRowMap
          : new Map(
              Array.from(refs.registers.body.querySelectorAll("tr[data-register-key]"))
                .map((row) => [String(row.dataset.registerKey || ""), row])
            );
        for (let i = 0; i < registerRows.length; i += 1) {
          const register = registerRows[i];
          const key = register.name === "$pc" ? "pc" : String(register.index);
          const changed = !disableHighlights && (changedRegisters.has(key) || changedRegisters.has(register.name));
          const row = renderedRows.get(key);
          if (!row) continue;
          row.classList.toggle("updated-row", changed);
          if (changed && !firstChangedRow) firstChangedRow = row;
          const cells = row.cells;
          if (cells[2] && cells[2].textContent !== register.valueHex) cells[2].textContent = register.valueHex;
          const decimalValue = String(register.value);
          if (cells[3] && cells[3].textContent !== decimalValue) cells[3].textContent = decimalValue;
        }
      } else {
        const REGISTER_TOOLTIPS = {
          $zero: "constant 0",
          $at: "reserved for assembler",
          $v0: "expression evaluation and results of a function",
          $v1: "expression evaluation and results of a function",
          $a0: "argument 1",
          $a1: "argument 2",
          $a2: "argument 3",
          $a3: "argument 4",
          $t0: "temporary (not preserved across call)",
          $t1: "temporary (not preserved across call)",
          $t2: "temporary (not preserved across call)",
          $t3: "temporary (not preserved across call)",
          $t4: "temporary (not preserved across call)",
          $t5: "temporary (not preserved across call)",
          $t6: "temporary (not preserved across call)",
          $t7: "temporary (not preserved across call)",
          $s0: "saved temporary (preserved across call)",
          $s1: "saved temporary (preserved across call)",
          $s2: "saved temporary (preserved across call)",
          $s3: "saved temporary (preserved across call)",
          $s4: "saved temporary (preserved across call)",
          $s5: "saved temporary (preserved across call)",
          $s6: "saved temporary (preserved across call)",
          $s7: "saved temporary (preserved across call)",
          $t8: "temporary (not preserved across call)",
          $t9: "temporary (not preserved across call)",
          $k0: "reserved for OS kernel",
          $k1: "reserved for OS kernel",
          $gp: "pointer to global area",
          $sp: "stack pointer",
          $fp: "frame pointer",
          $ra: "return address (used by function call)",
          $pc: "program counter (next instruction address)",
          $hi: "high-order multiply/divide register",
          $lo: "low-order multiply/divide register"
        };
        refs.registers.body.innerHTML = registerRows
          .map((register) => {
            const key = register.name === "$pc" ? "pc" : String(register.index);
            const changed = !disableHighlights && (changedRegisters.has(key) || changedRegisters.has(register.name));
            const cls = changed ? "updated-row" : "";
            const isSpecial = register.name === "$pc" || register.name === "$hi" || register.name === "$lo";
            const numberCell = isSpecial ? "" : register.index;
            const displayName = register.name === "$pc"
              ? "pc"
              : (register.name === "$hi" ? "hi" : (register.name === "$lo" ? "lo" : register.name));
            const rawTip = REGISTER_TOOLTIPS[register.name];
            const tip = rawTip ? `${displayName} — ${translateText(rawTip)}` : displayName;
            return `<tr class="${cls}" data-register-key="${escapeHtml(key)}" title="${escapeHtml(tip)}"><td>${displayName}</td><td>${numberCell}</td><td>${register.valueHex}</td><td>${register.value}</td></tr>`;
          })
          .join("");
        registerRowMap = new Map();
        lastScrolledRegRow = null;
        if (refs.registers.body.rows && refs.registers.body.rows.length > 0) {
          const domRows = refs.registers.body.rows;
          for (let i = 0; i < domRows.length; i += 1) {
            const row = domRows[i];
            const key = String(row.dataset?.registerKey || "");
            if (key) {
              registerRowMap.set(key, row);
              if (!firstChangedRow && row.classList?.contains("updated-row")) firstChangedRow = row;
            }
          }
        }
      }

      if (!disableAutoScroll && firstChangedRow && firstChangedRow !== lastScrolledRegRow && !isStackedLayout()) {
        lastScrolledRegRow = firstChangedRow;
        scheduleRegisterScroll(firstChangedRow);
      }

      const copFormatChanged = lastCopDisplayHex !== displayValuesHex || lastCopHighlightsDisabled !== disableHighlights;
      const cop1Values = Array.isArray(snapshot.cop1) ? snapshot.cop1 : [];
      if (refs.registers.cop1Body && (copFormatChanged || !arrayEquals(previousCop1, cop1Values, 32))) {
        const cop1Rows = [];
        for (let i = 0; i < 32; i += 1) {
          const raw = cop1Values[i] | 0;
          const changed = !disableHighlights && previousCop1 && previousCop1[i] !== raw;
          const cls = changed ? "updated-row" : "";
          const floatText = displayValuesHex ? toHex(raw >>> 0) : formatCop1Float(raw);
          const doubleText = (i % 2 === 0 && (i + 1) < cop1Values.length)
            ? (displayValuesHex
              ? `0x${((cop1Values[i + 1] >>> 0).toString(16).padStart(8, "0"))}${((cop1Values[i] >>> 0).toString(16).padStart(8, "0"))}`
              : formatCop1Double(cop1Values[i] | 0, cop1Values[i + 1] | 0))
            : "";
          cop1Rows.push(`<tr class="${cls}" data-cop1-index="${i}"><td>$f${i}</td><td>${escapeHtml(floatText)}</td><td>${escapeHtml(doubleText)}</td></tr>`);
        }
        refs.registers.cop1Body.innerHTML = cop1Rows.join("");
        previousCop1 = cop1Values.slice(0, 32);
      } else if (!previousCop1) {
        previousCop1 = cop1Values.slice(0, 32);
      }

      const cop0Values = Array.isArray(snapshot.cop0) ? snapshot.cop0 : [];
      const cop0SystemMode = snapshot.systemSummary != null || snapshot.systemState != null;
      const cop0ModeChanged = lastCop0SystemMode !== cop0SystemMode;
      if (refs.registers.cop0Body && (copFormatChanged || cop0ModeChanged || !arrayEquals(previousCop0, cop0Values, 32))) {
        const activeCop0Rows = cop0SystemMode ? cop0RowsSystemMode : cop0RowsLikeMars;
        const cop0Rows = activeCop0Rows.map((entry) => {
          const i = entry.number;
          const raw = cop0Values[i] | 0;
          const changed = !disableHighlights && previousCop0 && previousCop0[i] !== raw;
          const cls = changed ? "updated-row" : "";
          const valueText = displayValuesHex ? toHex(raw >>> 0) : String(raw | 0);
          return `<tr class="${cls}" data-cop0-index="${i}"><td>${entry.name}</td><td>${i}</td><td>${valueText}</td></tr>`;
        });
        refs.registers.cop0Body.innerHTML = cop0Rows.join("");
        previousCop0 = cop0Values.slice(0, 32);
        lastCop0SystemMode = cop0SystemMode;
      } else if (!previousCop0) {
        previousCop0 = cop0Values.slice(0, 32);
        lastCop0SystemMode = cop0SystemMode;
      }
      lastCopDisplayHex = displayValuesHex;
      lastCopHighlightsDisabled = disableHighlights;

      const flags = Array.isArray(snapshot.fpuFlags) ? snapshot.fpuFlags : [];
      const flagsChanged = !lastFlagsRendered || !arrayEquals(previousFlags, flags, 8);
      if (refs.registers.cop1Flags && flagsChanged) {
        refs.registers.cop1Flags.innerHTML = `<span>${escapeHtml(translateText("Condition Flags:"))}</span>${[0, 1, 2, 3, 4, 5, 6, 7].map((index) => {
          const on = flags[index] ? "cop0-flag on" : "cop0-flag";
          return `<label class="${on}"><input type="checkbox" data-cop1-flag="${index}" ${flags[index] ? "checked" : ""}>${index}</label>`;
        }).join("")}`;

        if (!disableHighlights && previousFlags && flags.some((value, index) => value !== previousFlags[index])) {
          refs.registers.cop1Flags.classList.add("updated-row");
          window.setTimeout(() => refs.registers.cop1Flags.classList.remove("updated-row"), 160);
        }
        lastFlagsRendered = true;
        previousFlags = flags.slice(0, 8);
      } else if (!previousFlags) {
        previousFlags = flags.slice(0, 8);
      }
    }
  };
}
function createMessagesPane(refs, limit) {
  const trimCut = Math.max(1, Math.floor(limit / 10));
  const trim = (text) => {
    if (text.length <= limit) return text;
    const overflow = text.length - limit;
    return text.slice(Math.max(trimCut, overflow));
  };
  const queuedInputs = [];
  const MAX_QUEUED_INPUT_COUNT = 1024;
  const MAX_QUEUED_INPUT_CHARACTERS = 1024 * 1024;
  let queuedInputCharacters = 0;
  let pendingPrompt = "";
  let onInputSubmitted = null;
  const buffers = new Map();
  let flushPending = false;
  const activePanelId = () => refs.tabs.messages.getActivePanel?.() || "panel-mars-messages";

  function getNodeValue(node) {
    if (!node) return "";
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) {
      return node.value || "";
    }
    return node.textContent || "";
  }

  function setNodeValue(node, value) {
    if (!node) return;
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) {
      if (node.value !== value) node.value = value;
      return;
    }
    if (node.textContent !== value) node.textContent = value;
  }

  function getBuffer(node) {
    if (!node) return "";
    if (!buffers.has(node)) buffers.set(node, getNodeValue(node));
    return buffers.get(node) || "";
  }

  function setBuffer(node, value) {
    if (!node) return;
    buffers.set(node, trim(value));
  }

  function flush() {
    flushPending = false;
    buffers.forEach((value, node) => {
      if (!node) return;
      setNodeValue(node, value);
      if (typeof node.setSelectionRange === "function") {
        const end = getNodeValue(node).length;
        try { node.setSelectionRange(end, end); } catch {}
      }
      node.scrollTop = node.scrollHeight;
    });
  }

  function scheduleFlush() {
    if (flushPending) return;
    flushPending = true;
    window.requestAnimationFrame(flush);
  }

  const maybeTranslate = (msg, translate = true) => (
    translate ? translateText(msg) : String(msg ?? "")
  );

  const append = (node, msg) => {
    if (!node) return;
    const current = getBuffer(node);
    setBuffer(node, `${current}${msg}`);
    scheduleFlush();
  };

  const appendMany = (node, messages) => {
    if (!node || !Array.isArray(messages) || messages.length === 0) return;
    const parts = messages.map((message) => String(message ?? ""));
    const current = getBuffer(node);
    let retainedLength = current.length;
    let droppedLength = 0;
    for (const part of parts) {
      retainedLength += part.length;
      if (retainedLength > limit) {
        // Mirror trim() after each append without repeatedly concatenating the
        // full buffer. Keep its hysteresis so existing output trimming stays
        // unchanged when many small messages arrive in one tick.
        const drop = Math.min(retainedLength, Math.max(trimCut, retainedLength - limit));
        droppedLength += drop;
        retainedLength -= drop;
      }
    }
    if (droppedLength === 0) {
      setBuffer(node, `${current}${parts.join("")}`);
    } else {
      // Retain only the final suffix, without first creating a potentially
      // huge current-buffer-plus-output string.
      let skip = droppedLength;
      const suffix = [];
      if (skip < current.length) {
        suffix.push(current.slice(skip));
        skip = 0;
      } else {
        skip -= current.length;
      }
      for (const part of parts) {
        if (skip >= part.length) {
          skip -= part.length;
          continue;
        }
        suffix.push(part.slice(skip));
        skip = 0;
      }
      setBuffer(node, suffix.join(""));
    }
    scheduleFlush();
  };

  const refreshInputPlaceholder = () => {
    if (!refs.messages.runInput) return;
    const suffix = pendingPrompt
      ? translateText(" ({prompt})", { prompt: pendingPrompt })
      : "";
    refs.messages.runInput.placeholder = `${translateText("Type input for syscall and press Enter")}${suffix}`;
    refs.messages.runInput.setAttribute?.("aria-label", translateText("Type input for syscall and press Enter"));
  };

  const getRecentRunLines = (count = 4) => {
    const text = getBuffer(refs.messages.run);
    if (!text) return "";
    const lines = text.split(/\r?\n/);
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines.slice(-Math.max(1, count | 0)).join("\n");
  };

  const queueInput = () => {
    const field = refs.messages.runInput;
    if (!(field instanceof HTMLInputElement)) return;
    const value = field.value;
    if (queuedInputs.length >= MAX_QUEUED_INPUT_COUNT
        || value.length > MAX_QUEUED_INPUT_CHARACTERS - queuedInputCharacters) {
      field.setCustomValidity?.(translateText("Input queue is full. Wait for the program to consume queued input."));
      field.reportValidity?.();
      return;
    }
    field.setCustomValidity?.("");
    queuedInputs.push(value);
    queuedInputCharacters += value.length;
    field.value = "";
    pendingPrompt = "";
    refreshInputPlaceholder();
    append(refs.messages.run, `${String(value ?? "")}\n`);
    if (typeof onInputSubmitted === "function") {
      try { onInputSubmitted(value); } catch {}
    }
  };

  refs.messages.clearMars?.addEventListener("click", () => {
    setBuffer(refs.messages.mars, "");
    scheduleFlush();
  });
  refs.messages.clearRun?.addEventListener("click", () => {
    setBuffer(refs.messages.run, "");
    scheduleFlush();
  });
  refs.messages.runSend?.addEventListener("click", queueInput);
  refs.messages.runInput?.addEventListener("input", () => {
    refs.messages.runInput?.setCustomValidity?.("");
  });
  refs.messages.runInput?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    queueInput();
  });

  refreshInputPlaceholder();

  return {
    postMars: (msg, options = {}) => {
      append(refs.messages.mars, maybeTranslate(msg, options.translate !== false));
      if (options.activate !== false) refs.tabs.messages.activate("panel-mars-messages");
    },
    postRun: (msg, options = {}) => {
      append(refs.messages.run, maybeTranslate(msg, options.translate !== false));
      if (options.activate !== false) refs.tabs.messages.activate("panel-run-io");
    },
    postRunBatch: (entries) => {
      if (!Array.isArray(entries) || entries.length === 0) return;
      const messages = entries.map((entry) => {
        if (entry && typeof entry === "object") {
          return maybeTranslate(entry.text || "", entry.translate !== false);
        }
        return maybeTranslate(entry || "");
      });
      appendMany(refs.messages.run, messages);
      refs.tabs.messages.activate("panel-run-io");
    },
    clear() {
      if (activePanelId() === "panel-run-io") {
        setBuffer(refs.messages.run, "");
      } else {
        setBuffer(refs.messages.mars, "");
      }
      scheduleFlush();
    },
    clearMars() {
      setBuffer(refs.messages.mars, "");
      scheduleFlush();
    },
    clearRun() {
      setBuffer(refs.messages.run, "");
      scheduleFlush();
    },
    requestInput(promptText = "", options = {}) {
      pendingPrompt = String(promptText || "");
      if (refs.messages.runInput instanceof HTMLInputElement) {
        refs.messages.runInput.inputMode = String(options.inputMode || "text");
        refs.messages.runInput.enterKeyHint = String(options.enterKeyHint || "send");
      }
      refreshInputPlaceholder();
      refs.tabs.messages.activate("panel-run-io");
      refs.messages.runInput?.focus();
    },
    consumeInput() {
      if (!queuedInputs.length) return null;
      const value = queuedInputs.shift();
      queuedInputCharacters = Math.max(0, queuedInputCharacters - value.length);
      return value;
    },
    clearInputRequest({ discardQueued = false } = {}) {
      pendingPrompt = "";
      if (discardQueued) {
        queuedInputs.length = 0;
        queuedInputCharacters = 0;
      }
      if (refs.messages.runInput instanceof HTMLInputElement) {
        if (discardQueued) refs.messages.runInput.value = "";
        refs.messages.runInput.setCustomValidity("");
        refs.messages.runInput.inputMode = "text";
        refs.messages.runInput.enterKeyHint = "send";
      }
      refreshInputPlaceholder();
    },
    refreshTranslations() {
      refreshInputPlaceholder();
    },
    focusRunInput() {
      refs.tabs.messages.activate("panel-run-io");
      refs.messages.runInput?.focus();
    },
    selectMarsTab() {
      refs.tabs.messages.activate("panel-mars-messages");
    },
    selectRunTab() {
      refs.tabs.messages.activate("panel-run-io");
    },
    setInputSubmittedHandler(handler) {
      onInputSubmitted = typeof handler === "function" ? handler : null;
    },
    marsEndsWithNewline() {
      const text = getBuffer(refs.messages.mars);
      return !text || text.endsWith("\n");
    },
    runEndsWithNewline() {
      const text = getBuffer(refs.messages.run);
      return !text || text.endsWith("\n");
    },
    getRecentRunLines
  };
}
const STORAGE_KEY = "mars45-web-preferences";
const DEFAULT_PREFERENCES = {
  language: (typeof window !== "undefined" ? window.WebMarsI18n : globalThis.WebMarsI18n)?.getLanguage?.() || "en",
  theme: "system",
  menuPosition: "top",
  showBenchmarkPanel: false,
  showLabelsWindow: true,
  programArguments: false,
  popupSyscallInput: true,
  displayAddressesHex: true,
  displayValuesHex: true,
  assembleOnOpen: false,
  assembleAll: false,
  warningsAreErrors: false,
  startAtMain: false,
  extendedAssembler: true,
  delayedBranching: false,
  strictMarsCompatibility: false,
  systemMode: false,
  selfModifyingCode: false,
  splitMessagesRunIo: false,
  programArgumentsText: "",
  editorAutoIndent: true,
  editorFontSize: 12,
  editorLineHeight: 1.25,
  highlightTextUpdates: true,
  highlightDataUpdates: true,
  highlightRegisterUpdates: true,
  exceptionHandlerAddress: "0x80000180",
  memoryConfiguration: "Default",
  maxMemoryGb: 2,
  maxBacksteps: 100,
  cloudApiBase: "",
  miniCSubset: "C99",
  miniCTargetAbi: "o32",
  miniCOpenOutputWindow: true,
  miniCEmitScaffoldingComments: true
};

function loadPreferences() {
  try {
    const rawPrefs = localStorage.getItem(STORAGE_KEY);
    if (!rawPrefs) return { ...DEFAULT_PREFERENCES };
    const loaded = { ...DEFAULT_PREFERENCES, ...parseBoundedStorageJson(rawPrefs, MAX_LOCAL_PREFERENCES_JSON_CHARS) };
    delete loaded.assemblerBackendMode;
    delete loaded.simulatorBackendMode;
    delete loaded.coreBackend;
    return loaded;
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function savePreferences(prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function downloadText(filename, content) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeFilename(name) {
  const value = (name || "").trim();
  if (!value) return "untitled.s";
  if (/\.(asm|s|mips|c|c0|h|h0|txt|p|ld)$/i.test(value)) return value;
  const base = value.replace(/\\/g, "/").split("/").pop() || "";
  if (/^(?:Makefile|Kconfig|defconfig|\.config)(?:_\d+)?$/.test(base)) return value;
  return `${value}.s`;
}

const TOOLBAR_ICONS = {
  new: "New16.png",
  open: "Open16.png",
  save: "Save16.png",
  undo: "Undo16.png",
  redo: "Redo16.png",
  assemble: "Assemble16.png",
  "compile-c0": "Assemble16.png",
  go: "Play16.png",
  step: "StepForward16.png",
  backstep: "StepBack16.png",
  reset: "Reset16.png",
  pause: "Pause16.png",
  stop: "Stop16.png"
};

function applyStartupIcons(files) {
  const iconUrl = (name) => {
    const path = `assets/images/${name}`;
    const packaged = files?.[path];
    if (typeof packaged === "string" && /^data:image\/(?:png|x-icon);base64,[A-Za-z0-9+/]+=*$/.test(packaged)) {
      return packaged;
    }
    const versionedPath = window.WebMarsAppVersion?.withVersion?.(`./${path}`) || `./${path}`;
    // Custom properties resolve URLs against the stylesheet that uses them.
    return new URL(versionedPath, document.baseURI).href;
  };
  const root = document.documentElement;
  for (const [id, name] of Object.entries(TOOLBAR_ICONS)) {
    document.getElementById(`btn-${id}`)?.style.setProperty("--toolbar-icon", `url(${JSON.stringify(iconUrl(name))})`);
  }
  root.classList.add("webmars-icons-ready");
  document.getElementById("webmars-favicon")?.setAttribute("href", iconUrl("favicon.ico"));
}

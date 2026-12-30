# webMARS Code Architecture (v0.9.2)

webMARS is a static browser application. An ES module owns startup and
composes the existing browser scripts in stages. The domain components
receive their collaborators when the app constructs them. The MIPS engine
and Mini-C compiler can also run under Node without the browser interface.

## Entry and bootstrap

- `index.html`
  - Loads `assets/css/styles.css` and `assets/js/app-version.js`.
  - Resolves the stored `theme` preference inline before first paint so the
    splash and the interface never flash the light theme on a dark-theme load.
  - Starts `assets/js/app.bundle.js` with the current application version in the
    URL so browser caches follow the release version.
  - Offers a reload button when startup is slow. If the current load finishes
    successfully, the splash still dismisses automatically.

- `assets/js/startup.mjs` owns the ordered startup plan and browser adapters
  for script loading, lazy Mini-C loading and startup resources. Development
  loads it from the versioned `assets/js/app.bundle.js` entry. The packager
  compiles the same module into that entry for release, keeping a single
  loader request. Stage order and script names are shared by the loader,
  packager and tests. [esbuild Transform API](https://esbuild.github.io/api/#transform)
- The engine and reference tables load first. The active language catalog
  and the preloaded interface package then download in parallel in a release.
  The interface starts after the catalog arrives or after a five-second wait.
  It uses English when the catalog is unavailable and applies the requested
  translation if it arrives later. The source checkout uses the ordered files
  from the same plan.
- Once the interface is usable, the resource loader tries the optional
  package of indexes, icons and Mini-C libraries. Individual URLs remain
  available as fallbacks. The optional request is abandoned after five seconds,
  so the individual assets can load even when the package stops responding.
  The compiler and tool scripts load on first use.
  The local HTTP server negotiates Brotli, gzip and identity representations
  for the release's startup assets.

The app should be served over HTTP. Manifests, examples, help documents, tools
and libraries are loaded as local resources at runtime.

## Layer map

```mermaid
flowchart TB
  subgraph UI["Interface"]
    ui["10-ui.js<br/>layout, panes, windows"]
    editor["10-ui-editor.js<br/>editor, tabs, undo/redo"]
    menu["13-ui-menu-system.js<br/>menus, shortcuts"]
    help["15-help-system.js<br/>help, About, viewer"]
    helpResources["15-help-resources.js<br/>catalog, references and paths"]
    filemgr["11-ui-file-manager.js<br/>project tree"]
  end
  subgraph COMP["Composition"]
    runtime["20-app-runtime.js<br/>composition root"]
  end
  subgraph SVC["Services"]
    tools["12-ui-tool-manager.js<br/>tool hosting and delivery"]
    storage["19-project-storage.js<br/>local project transactions"]
    workspace["19-project-workspace.js<br/>project and session model"]
    projectFiles["19-project-files.js<br/>file and folder operations"]
    session["19-workspace-session.js<br/>autosave and reload recovery"]
    cloud["19-cloud-projects.js<br/>Cloud documents and cache"]
    cloudClient["19-cloud-client.js<br/>BackMars requests and session check"]
    httpResponse["19-http-response.js<br/>bounded HTTP response reads"]
    cloudSync["19-cloud-project-sync.js<br/>private project reconciliation"]
    audio["19-midi-audio.js<br/>browser MIDI synthesis"]
    runtimeIO["19-runtime-io.js<br/>syscall prompts and output"]
    scheduler["19-run-scheduler.js<br/>execution scheduling"]
    snapshots["19-runtime-snapshots.js<br/>snapshot selection and delivery"]
    settings["19-runtime-settings.js<br/>preferences, limits"]
    bench["19-runtime-benchmarks.js<br/>measurements"]
    htop["19-htop.js<br/>live JS & VM task monitor"]
    worker["19-compute-worker-client.js<br/>background compute worker"]
    library["19-public-library.js<br/>public routes"]
    publications["19-public-projects.js<br/>publication documents and requests"]
    examples["19-example-catalog.js<br/>example manifests and localized sources"]
    statistics["19-usage-statistics.js<br/>public aggregate charts"]
    repository["20-project-repository.js<br/>IndexedDB project records"]
    projectmanager["21-project-manager.js<br/>unified project manager"]
    compiler["17-mini-c-compiler.js<br/>compilation coordinator"]
    toolchain["17-toolchain-build.js<br/>ELF32, linker script, Kconfig/Makefile"]
    preprocessor["17-mini-c-preprocessor.js"]
    syntax["17-mini-c-syntax.js<br/>tokenizer and parser"]
    codegen["17-mini-c-codegen.js<br/>MIPS emission"]
    compileriface["17-mini-c-interface.js<br/>metadata and lazy loader"]
    miniCWorkspace["19-mini-c-workspace.js<br/>includes, libraries and compile results"]
    startup["20-project-bootstrap.js<br/>startup recovery policy"]
  end
  subgraph CORE["Core"]
    engine["00-core.js<br/>assembly and execution"]
    assembly["00-mips-assembly.js<br/>syntax, codecs, pseudo-instructions"]
    history["00-mips-history.js<br/>reversible deltas and history budget"]
    runtimeState["00-mips-runtime-state.js<br/>saved machine state"]
    syscalls["00-mips-syscalls.js<br/>MIPS service implementations"]
    system["00-mips-system.js<br/>COP0 timer, TLB/MMU, PIC, UART, disk"]
    store["00-core-store.js"]
    i18n["00-i18n.js"]
  end
  subgraph PLUG["Plug-ins"]
    toolfiles["tools/*.js"]
  end

  runtime --> ui
  ui --> editor
  runtime --> menu
  runtime --> help
  help --> helpResources
  runtime --> filemgr
  runtime --> tools
  runtime --> storage
  runtime --> workspace
  runtime --> projectFiles
  projectFiles --> workspace
  runtime --> session
  runtime --> cloud
  runtime --> cloudClient
  runtime --> cloudSync
  cloudSync --> cloud
  cloudSync --> cloudClient
  cloudClient --> httpResponse
  library --> httpResponse
  help --> httpResponse
  runtime --> audio
  runtime --> runtimeIO
  runtimeIO --> audio
  runtime --> scheduler
  runtime --> snapshots
  storage --> workspace
  cloud --> workspace
  runtime --> settings
  runtime --> bench
  runtime --> library
  runtime --> publications
  publications --> library
  publications --> workspace
  runtime --> examples
  examples --> library
  runtime --> statistics
  runtime --> repository
  runtime --> projectmanager
  runtime --> compileriface
  runtime --> miniCWorkspace
  miniCWorkspace --> compileriface
  compileriface -. "on demand" .-> compiler
  runtime --> startup
  runtime --> engine
  compiler --> preprocessor
  compiler --> syntax
  compiler --> codegen
  tools --> engine
  tools -. "snapshots, events" .-> toolfiles
  ui --> i18n
  engine --> assembly
  engine --> history
  engine --> runtimeState
  engine --> syscalls
  engine --> i18n
  engine --> store
```

Dependencies point downwards only. The core never reaches upwards into the
interface: it has no DOM access at all, which is what lets the whole engine run
under Node in the test suite.

## Boundaries

Each boundary below is a rule about what may cross it, not just a picture of
what currently does.

### Assembler and runtime engine (`00-core.js`)

- **Owns**: parsing, macro and pseudo expansion, encoding, the memory map,
  registers, COP0/COP1, exceptions, syscalls, breakpoints, backstep, and
  runtime-state import and export.
- **Must not**: touch the DOM, read `localStorage`, or know that a browser
  exists. Anything needing the user goes through `runtimeHooks`, which the app
  runtime installs.
- `00-mips-assembly.js` owns source syntax, instruction encoding and decoding,
  and reference pseudo-instruction matching. `00-core.js` supplies the
  integer operations to its factory and retains the classic engine API
  through `createMarsEngine`.
- `00-mips-history.js` owns reverse deltas, retention and memory estimates.
  The engine retains control of applying deltas to the machine and its devices.
- `00-mips-runtime-state.js` validates and encodes saved machine state,
  including sparse memory and optional program data. The engine applies
  validated state and owns the device and simulator side effects.
- `00-mips-syscalls.js` implements MIPS services through the engine's
  register, memory, device and host APIs. The engine owns instruction
  transactions, exception handling and the backstep journal.
- **Invariants**: [runtime-invariants.md](runtime-invariants.md).

### Mini-C compiler (`17-mini-c-compiler.js`)

- **Owns**: detection, parsing, semantic checks and MIPS generation for
  Mini-C/C0 and C1-NATIVE.
- **Must not**: depend on UI state or on the engine's *runtime* state. It emits
  assembly text; the engine assembles it like any other source.
- `17-mini-c-interface.js` owns the shared template and filename helpers.
  It requests the compiler through the startup adapter. The lazy release script
  bundles the coordinator with the preprocessor, tokenizer and parser
  (`17-mini-c-syntax.js`), and MIPS emitter (`17-mini-c-codegen.js`).
- The coordinator creates one C1-NATIVE preprocessor per compilation. Included
  files share the macro definitions in scope at their inclusion point. Each
  file tracks its own conditional groups and source locations.
- `19-mini-c-workspace.js` loads the shared library catalogue once per
  workspace and resolves includes from the current project and open editor
  buffers. It supplies the sources and compiler preferences to the lazy
  compiler, then formats the result. The application owns editor and output
  window updates. A pending compile can publish only while its original
  source remains unchanged in the current project.
  Quoted includes look beside the source containing the directive, and
  diagnostics report the original file, line and column through nested includes.

### Interface (`10-ui.js`, `10-ui-editor.js`, `11-*`, `13-*`, `15-*`)

- **Owns**: layout, windows, editor, panes, dialogs, menus and help rendering.
  The editor receives its host functions through the layout adapter and
  owns the open buffers, tab interactions and edit history.
  Refreshing translations keeps the controls of an open dialog in place,
  preserving edits and selected files.
- The Help renderer handles navigation events and browser I/O. Its resource
  service resolves pages and reference data using the loader and language
  supplied by the renderer.
- `19-runtime-io.js` adapts simulator hooks to Run I/O and popup dialogs.
  It keeps pending dialog replies and lets the runtime resume execution.
  The same input request keeps its original channel while preferences
  change, and keyboard input initially goes to the active prompt.
  Stopping or resetting a program closes its pending dialogs and discards
  their replies. Closing, removing or switching projects clears the assembled
  program and dismisses its pending input after the workspace change succeeds.
  `19-midi-audio.js` owns the audio context and the General MIDI voices.
- `19-runtime-snapshots.js` selects the current machine state, derives
  register and memory changes and publishes them to panes and tools.
  The runtime owns the commands and refreshes their controls.
- **Must not**: implement ISA or assembler semantics. A rule about what an
  instruction means belongs in the core even when it is only ever displayed.
- **Must**: resolve every colour through the theme tokens, and route every
  visible string through the translation catalog.

### Storage and project services

- `19-project-workspace.js` owns project and session normalization and the
  mapping between stored project files and editor buffers.
- `19-project-files.js` owns file and folder changes in the project model.
  The runtime handles confirmation, storage commits and the tree selection.
- `19-project-storage.js` owns committed localStorage writes, rollback and
  mirroring through `20-project-repository.js`. The storage and mirror
  adapters are supplied by the composition root.
- `19-workspace-session.js` autosaves open editor buffers and the window
  layout, including fallback snapshots under quota pressure. Verified build
  updates save a separate copy in this tab's sessionStorage.
- `20-project-bootstrap.js` chooses the authoritative snapshot. A valid
  empty catalogue takes precedence, and independent editor files survive.
- `19-http-response.js` limits the size of HTTP responses as they are read.
  Its text resource loader also enforces a timeout and supports both Fetch
  and XMLHttpRequest for loading help pages and other browser resources.
- `19-cloud-projects.js` owns private document conversion, ETag tracking
  and sync comparison. `19-cloud-client.js` selects the API endpoint,
  handles HTTP and coalesces concurrent session checks.
  `19-cloud-project-sync.js` coordinates refresh, versioned writes, renames
  and reconciliation. The composition layer owns account state, conflict
  dialogs and commits to local project storage.
- `19-public-projects.js` validates and converts shared project documents
  and builds publication requests, including revision-specific reads.
  The composition layer owns the preview dialog and opens the independent
  workspace copy.
- `19-example-catalog.js` owns example discovery, stable example resolution
  and language fallback. It receives resource and route adapters. See the
  [project storage guide](project-storage.md).

### Tools (`12-ui-tool-manager.js` and `tools/*.js`)

- **Owns**: tool discovery, window hosting, and ordered delivery of snapshots
  and runtime events.
- **Guarantees**: a throwing tool is isolated and reported; it never interrupts
  the runtime or the other tools.
- **Contract**: [tool-api.md](tool-api.md), versioned as `apiVersion` in
  `tools/tools.json`.

### Composition root (`20-app-runtime.js`)

- **Owns**: wiring everything above together - preferences, projects, sessions,
  commands, the run loop, persistence, cloud adapters, tools, help, and UI
  synchronisation.
- **Must stay last** in the load order. Nothing may depend on it.

### Pipeline Lab (`tools/pipeline-lab.js`)

A tool, not part of the runtime. It reads assembled instructions and models
timing; it never executes the program and never touches machine state. This
separation is the reason the functional runtime can be described honestly as
not cycle-accurate. See [pipeline-lab.md](pipeline-lab.md).

## Startup stages

The executable plan is in `assets/js/startup.mjs`. The engine stage
initializes translation, reference tables and MIPS capabilities. The
interface stage initializes layout and editor services, workspace and Cloud
contracts, help and tool integration. The composition root runs last.
The separate Mini-C stage runs only when a compilation is requested.

## Current modules

| Module | Current responsibility |
| --- | --- |
| `00-i18n.js` | Language registration, selection, translation and language-change events through `WebMarsI18n`. |
| `00-core-store.js` | Small observable state-store factory exposed through `WebMarsModules.coreStore`. |
| `00-core.js` | MIPS assembly coordination and execution engine, including memory, registers, coprocessors, syscalls and backstep. |
| `00-mips-assembly.js` | MIPS source syntax, instruction codecs and reference pseudo-instruction matching. |
| `00-mips-history.js` | Backstep history, register and memory deltas and retention estimates. |
| `00-mips-runtime-state.js` | Saved machine state validation, encoding, and conversion to runtime data structures. |
| `00-mips-syscalls.js` | MIPS syscall dispatch and service implementations. |
| `05-layout-config.js` | Shared compact and stacked layout breakpoints through `WebMarsLayoutConfig`. |
| `09-ui-translation.js` | Static DOM-tree translation helper used by the main UI and auxiliary windows. |
| `10-ui.js` | File-kind classification, application layout and execution panes, window management, dialogs and UI rendering helpers. |
| `10-ui-editor.js` | Open buffers, editor tabs, highlighting and edit history. |
| `11-ui-file-manager.js` | Shared file-manager chrome, project-tree rendering, folder/file operations, drag-and-drop imports and the collection browser used by Cloud projects and publications. |
| `12-ui-tool-manager.js` | Tool manifest loading, script registration, tool-window hosting and ordered delivery of runtime snapshots. |
| `13-ui-menu-system.js` | Menu definitions, popup/submenu behavior, checks, shortcuts and command dispatch. |
| `15-help-system.js` | In-app help rendering, About window, document viewer and versioned resource transport. |
| `15-help-resources.js` | Help sections, localized reference caching and resource paths. |
| `17-mini-c-compiler.js` | Mini-C/C0 and C1-NATIVE compilation coordinator and public compiler API. |
| `17-mini-c-interface.js` | Shared compiler metadata and entry to the lazy stage. |
| `17-mini-c-preprocessor.js` | C1-NATIVE macro expansion, conditional directives and macro-expanded header names. |
| `17-mini-c-syntax.js` | Mini-C tokenization and parsing. |
| `17-mini-c-codegen.js` | MIPS emission for Mini-C programs. |
| `19-mini-c-workspace.js` | Global library loading and cache, include resolution across project and editor files, and compile result formatting. |
| `20-project-bootstrap.js` | Pure startup policy for committed catalogues, legacy migration and independent editor files. |
| `18-runtime-browser-storage.js` | Browser source-folder storage and the related file, preference, memory-map and example-loading workflows consumed by the app runtime. |
| `19-runtime-settings.js` | Runtime preference validation, memory/backstep limits, address parsing, language-preference and theme-preference helpers. |
| `19-runtime-benchmarks.js` | In-memory compile, assemble and run measurements, including duration, estimated instrumented JavaScript utilization and throughput, plus the live `createTaskMonitor` sampler. |
| `19-htop.js` | Lazy-loaded `Help > HTOP` live JavaScript and MIPS VM task manager window with stacked meters, charts, subsystem breakdown, and VM resource counters. |
| `19-compute-worker-client.js` | Main-thread client for `assets/js/workers/compute-worker.js`, offloading Mini-C compilation, MIPS assembly, background VM execution, and TTY MMIO RX/TX bridging off the UI thread with automatic main-thread fallback. |
| `19-public-library.js` | Stable built-in-example and public-publication routes, public-library browsing, publication and immutable revision links. |
| `19-public-projects.js` | Public project interchange format, pasted-link resolution and publication and revision requests. |
| `19-example-catalog.js` | Built-in manifests, localized source caching and example lookup. |
| `19-project-workspace.js` | Project and session data model used by workspace and Cloud services. |
| `19-project-files.js` | Plans and applies file and folder operations in the project model. |
| `19-project-storage.js` | Browser storage transaction and mirror adapter. |
| `19-workspace-session.js` | Editor session snapshots, quota fallback, autosave and per-tab recovery on reload. |
| `19-cloud-projects.js` | Cloud document conversion, tokens, cache and sync decisions. |
| `19-cloud-client.js` | BackMars endpoint selection, credentialed JSON transport, session checking and project reads. |
| `19-cloud-project-sync.js` | Refresh, versioned renames and writes, conflict dispatch and private project reconciliation. |
| `19-midi-audio.js` | Browser audio context, General MIDI instrument profiles and voice management. |
| `19-runtime-io.js` | Simulator input, confirmation, message dialogs and Run I/O output. |
| `19-run-scheduler.js` | Scheduling and cancellation of execution ticks through injected timers and message ports. |
| `19-runtime-snapshots.js` | Snapshot selection, register and memory diffs, and delivery to execution panes and tools. |
| `19-usage-statistics.js` | Help-menu statistics window with aggregate charts, filters, exact-value tables and localized labels. |
| `19-user-messaging.js` | Direct user-to-user messaging (`Online > Messages`) with ECDH P-256 + HKDF-SHA-256 + AES-256-GCM E2EE, optional 4-digit PIN protection (60s auto-relock), symbolic public/example links, private project copies, and dual optional auto-delete timers. |
| `20-project-repository.js` | IndexedDB recovery mirror and session records. Runtime and manager use the committed localStorage catalogue; queued mirrors read the latest committed snapshot and await transaction completion. A full asynchronous primary-store migration is separate work. |
| `21-project-manager.js` | Unified project browser embedded in Main's Project view. Every location uses the shared file-manager chrome, rows and context menus. The local location preserves selection and drag/drop; remote locations load documents on demand into read-only folder trees. Actions depend on location, resource and selection. Bounded, cancellable requests distinguish unavailable services from authentication and valid empty results. Runtime events and the project-manager bridge perform editor and authenticated mutations. |
| `20-feedback.js` | Feedback form, attachment selection and submission adapter. |
| `20-app-runtime.js` | Final composition root: preferences, projects and sessions, compiler/assembler commands, run loop, persistence, cloud adapters, tools, help and UI synchronization. |

The files under `assets/js/reference/` are generated data consumed by the core
and help system, not alternative execution engines.

## Dependency contracts

- Existing classic wrappers publish factories under `window.WebMarsModules`.
  The runtime supplies explicit dependencies when constructing services.
- Established browser-facing APIs such as `WebMarsI18n`,
  `WebMarsLayoutConfig`, `createMarsEngine` and
  `createMarsJavaStyleHelpSystem` are compatibility entry points.
- `20-app-runtime.js` is the composition root and therefore must stay last.
- `20-project-repository.js` must load before `21-project-manager.js` and before
  the runtime. IndexedDB must not present an older catalogue in preference to
  the committed localStorage source of truth, including an empty catalogue.
- A module must not silently depend on a script loaded after it.
- Changes to a shared global or registry entry require tests for every consumer.

## Current concentration and maintenance boundaries

The main runtime coordinates interactive commands, applies Cloud responses
to the interface and owns run-loop policy and dialogs. Keep these boundaries when extracting
further parts of that orchestration:

- extract pure validation, formatting or conversion helpers before moving
  stateful orchestration;
- keep assembler/simulator semantics in the core and browser workflow in the
  app runtime;
- keep Mini-C parsing and code generation independent from UI state;
- send complete runtime snapshots to tools that require them;
- preserve public globals until all consumers have migrated together;
- add regression coverage before changing an execution or persistence
  boundary.

Names such as `core/syscalls` or `runtime/session` may be useful conceptual
boundaries for future extraction, but they are not directories or modules in
the v0.9.2 tree.

## Theming

`assets/css/styles.css` declares every interface color as a custom property in
two blocks: `:root` for the light theme, which is the original webMARS
appearance and the default, and `:root[data-theme="dark"]` for the dark theme.
The stylesheet also owns the desktop windows, panes and responsive rules.
The browser supplies versioned toolbar icon URLs as custom properties.
Modules, tool windows and help pages must resolve colors through those tokens
instead of literals; `release-readiness.test.mjs` enforces this for the injected
stylesheets and checks that both blocks declare the same token set.

The `theme` preference drives `applyThemePreference` in `19-runtime-settings.js`,
which sets `data-theme` on the document element and emits
`webmars:theme-changed`. Help documents render in frames and cannot inherit the
tokens, so `15-help-system.js` follows that event: pages that link
`help/en/webmars-help.css` receive the `data-theme` attribute, and older pages
receive a small generated stylesheet built from the current token values.

Colors that represent simulated device output - bitmap and terminal screens,
LEDs, seven-segment displays and the ANSI palette - deliberately stay literal so
a device keeps looking like the hardware it emulates.

## Supporting directories

Session telemetry is accumulated in `assets/js/usage-metrics.js`. Its v4
transport emits only successful start, hourly and close summaries; local actions
and five-second timing samples never send individual requests. The statistics
window reads the separate compact-session aggregate (`part=sessions`), with
period/audience caching. Legacy event aggregation remains available for older
clients. See [usage-metrics.md](usage-metrics.md) for session boundaries,
cohort interpretation, migration and processing diagnostics.

- `assets/js/i18n/`: UI language packs and their manifest.
- `tools/`: pluggable MARS-style tools registered through `MarsWebTools`;
  discovery is driven by `tools/tools.json`.
- `help/`: localized in-app documentation and MARS reference material.
- `examples/`: localized Assembly and C examples plus `examples/examples.json`.
- `libs/`: Mini-C/C0 libraries, compatibility headers and `libs/manifest.json`.
- `tests/`: assembler, runtime, tools, examples, help and release regression
  coverage.
- `scripts/`: local server, static validation and reproducible release
  packaging.

## Contributor checks

- Keep the ordered loader and module registry coherent.
- Do not reintroduce the removed WASM/hybrid backend.
- Treat browser storage failure as a normal error path, not as successful
  persistence.
- Keep benchmark data local and volatile.
- Run `npm run validate` before release work; use `npm run package:release` to
  build the allowlisted release artifact.

## Developer documentation

| Document | Answers |
| --- | --- |
| [contributing-first-change.md](contributing-first-change.md) | How do I clone, run, test and land a first change? |
| [adding-instructions.md](adding-instructions.md) | How do I add an instruction or pseudo-instruction? |
| [adding-syscalls-and-devices.md](adding-syscalls-and-devices.md) | How do I add a syscall or a memory-mapped device? |
| [runtime-invariants.md](runtime-invariants.md) | What may I assume about memory, snapshots and backstep? |
| [tool-api.md](tool-api.md) | How do I write a tool for the Tools menu? |
| [release-process.md](release-process.md) | How is a version cut, and what does it promise? |
| [pipeline-lab.md](pipeline-lab.md) | What does the cycle-accurate model do and not do? |
| `comparison-matrix.md` | What is supported, and what is the evidence? |
| `mars-conformance.md` | Where does webMARS behave differently from MARS 4.5, and why? |
| [evidence.md](evidence.md) | Where is the evidence for every public claim? |
| [technical-summary.md](technical-summary.md) | How do I describe and cite this system in a paper? |
| `benchmark.md` | How fast is it, under what protocol, on what machine? |
| `accessibility.md` | Which WCAG criteria were checked, and which were not? |
| [portability.md](portability.md) | Which browsers and platforms has it actually been run on? |
| [project-storage.md](project-storage.md) | How do saved projects, recovery and Cloud synchronization interact? |
| `coverage-report.md` | How much of the shipped source do the tests execute? |
| `mutation-report.md` | Would the tests notice if the code were wrong? |

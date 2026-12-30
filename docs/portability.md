# webMARS portability matrix

**webMARS 0.9.2.** Maintained by hand, per release. Unlike the generated
reports in [evidence.md](evidence.md), this one records what a person actually
ran, so it cannot be produced by a script.

For 0.8.4, Chromium on Windows passed all 106 Playwright tests across the source
checkout and packaged release. This includes cold startup with a stalled
language catalog, return startup, MIPS stepping and backstep, on-demand Mini-C,
the stacked Arabic layout, and mobile project, editor, Execute, and Messages
panels at short viewport heights. The release smoke test passed 20 cache-disabled
reloads and 100 warm reloads. The complete Node suite passed 1,213 of 1,237
tests, with 24 environment-dependent skips and no failures. The MARS 4.5
differential run matched 8 programs byte-for-byte, had 3 declared differences
and no unexplained differences. Accessibility checks measured 26 contrast
pairs with no failures; eight fixed-height text elements remain warnings for
visual review.

For 0.8.2, Chromium on Windows passed 31 scenarios against the checkout and
31 against the release package. The scenarios include restoring a project
after navigating away from the recycle bin, plus MIPS execution and backstep,
Mini-C lazy loading, and a compact right-to-left layout. Cloud scenarios
used simulated BackMars responses.

For 0.8.1, Chromium 151 on Windows exercised both the source site and the
release package. A desktop check (1360 × 900) and a mobile check (390 × 844)
covered the Manual's search and chapter navigation. At 200% browser zoom,
the document fitted the 680-pixel CSS viewport. In the simulator, a single
step set `$t0` to 42, and the Tools menu opened Pipeline Lab. Exporting and
reimporting a two-file project preserved both sources and the original project.
The automated accessibility audit checked 26 contrast pairs and flagged eight
fixed-height text elements for visual review.

On build `202611.21.1131`, Chromium 151 passed 23 scenarios against the
checkout and again against the static package. Closing tabs preserved project
files through reload, and F3 resolved a closed dependency. Save As stayed
with the original file when editor selection changed. Changing languages
preserved text in a separate open form. With the Portuguese catalog held,
the app became usable in English and applied Portuguese when it arrived.
Seven focused scenarios also passed against the checkout in Firefox and
WebKit. Cloud tests used simulated BackMars responses.

On build `202611.21.0319`, Chromium 151 passed sixteen scenarios against
the checkout and again against the static package. Input dialogs received focus
and kept typed values through language changes. Execution shortcuts respected
the waiting state, and active requests retained their input channel when
preferences changed. Keep Both rechecked edits before confirmation and
preserved the local original when a change to the project, account or
endpoint occurred during upload. The input scenario and the four Keep Both
scenarios also passed against the checkout in Firefox 153 and WebKit 26.5.
Cloud tests used simulated BackMars responses.

On build `202611.21.0304`, Chromium 151 passed twelve scenarios against the
checkout and again against the static package. A slow startup offered a
working reload, and completing a delayed Mini-C download after closing its
project left the workspace closed. Reloading an outdated tab kept the
current saved project and recovered a conflicting draft in a separate tab.
A delayed logout from a previous service left the replacement session
active. Pulling a Cloud copy asked for confirmation again after another
edit. Firefox 153 and WebKit 26.5 passed these five scenarios against the
checkout. Cloud tests used simulated BackMars responses.

On build `202611.21.0248`, Chromium 151 passed seven browser scenarios
against the checkout and again against the static package. A save from a
stale tab preserved a newly imported project and its IndexedDB copy. When
a save conflicted with a deletion, the editor kept the text and the deleted
project stayed in the trash. A delayed session check after logout was discarded
with simulated BackMars responses. Canceling a project close kept the input
prompt active. Confirming the close dismissed it and cleared the assembled
program. The same four scenarios passed against the checkout in Firefox
and WebKit. With the optional startup package request held open in Chromium,
the static release loaded the individual resources and a Mini-C program
compiled and printed `42`.

On build `202611.20.1607`, the Chromium tests passed against the checkout
and the static package. They selected and deleted the exact case-sensitive
file, discarded a delayed publication preview after navigation, and checked
Cloud actions and stale confirmations with two simulated BackMars endpoints.
The simulator dismissed a pending input dialog on Stop and opened a new one
on the next run. The Mini-C editor used the intended relative header and
reported the original file and line for a nested header error.

On build `202611.20.1543`, the Chromium browser test opened a pinned local
copy from simulated BackMars, ran MIPS and restored a memory word with
Backstep, loaded Mini-C on demand, and switched to the stacked Arabic
layout. The same test passed against the checkout and the static package.
Chrome 157 produced identical screenshots before and after the stylesheet
extraction at nine desktop, mobile, dark theme and right-to-left settings.

On build `202611.20.1458`, Chrome 157 exercised the source checkout and the
static package. A MIPS program waited for numeric input in both Run I/O and
a popup, resumed automatically, and played a MIDI note in each run. Both
instruction counters stayed in agreement through Step, Backstep and Go.
The project manager moved and copied files by drag and drop, handled
duplicate names, renamed a folder and confirmed a bulk deletion while
preserving the last file of the project.

On build `202611.20.1442`, Chrome 157 exercised the Portuguese interface
from the source checkout and the static package. A pinned public revision
opened as a local project, a project save and a versioned conflict decision
reached a simulated BackMars service, and a two-file Mini-C program printed
`42` using a project header and the shared standard library. The MIPS engine
restored a serialized machine state in both modes. All 21 tools opened and
the stable Piano MIPS link loaded the Portuguese example in both modes.
The static package booted in all 20 languages and served the engine,
interface and lazy compiler with Brotli compression.

On build `202611.20.1146`, Chrome 157 opened the Portuguese Help reference
and its syscall page from the source checkout and the static package. It
assembled and stepped through a memory write, restored the previous value
on backstep, and recovered unsaved editor text from the tab-specific update
snapshot. BackMars returned simulated anonymous session data.

On build `202611.20.1121`, Chrome 157 opened all 21 tools and a localized
stable example in both modes. The packaged app booted in all 20 languages.
Mini-C loaded on demand, with a single compiler request in the package.

For 0.8.0, Chrome 157 on Windows ran the packaged application in English and
Portuguese at 1360 × 900 and Arabic at 390 × 844 with right-to-left layout.
A program assembled and printed `42` in all three. The Portuguese session
also compiled and ran a Mini-C program after loading the compiler on demand.
A separate session opened the English interface when the active Portuguese
catalog returned HTTP 404. These browser checks used an anonymous backend stub.

For 0.7.0, a local Chromium preview on Windows exercised assembly, execution,
step and backstep with the registers lesson (output `12 + 30 = 42`). The menu
without its decorative icon was checked in Portuguese and Arabic RTL, including
the 375 × 812 stacked layout. The Manual's image dialog was checked with mouse,
keyboard, Escape, focus restoration and a 390-pixel viewport. Earlier platform
checks below retain their original scope.

For 0.6.5, the embedded project manager and Online menu were exercised in a
local Chromium-based browser preview, including the compact layout, location
switching, filters, account-dialog navigation, editable errors and password
visibility. Google callback validation and cancellation were covered by
simulated provider tests; a fresh production Google authorization was not
performed during this cycle. Earlier device checks below retain their original
status and are not claims of new hands-on verification.

## How to read it

- **verified** - the listed features were exercised by hand on that combination
  during this release cycle.
- **expected** - the platform is supported by the same engine as a verified one
  and nothing platform-specific is involved, but nobody ran it.
- **not tested** - nobody has run it. This is not a claim that it fails.

"Expected" is never upgraded to "verified" without someone running it. A matrix
that quietly promotes untested rows is worse than no matrix.

## Browsers

| Browser | Engine | Status | Notes |
| --- | --- | --- | --- |
| Chrome / Chromium (current) | Blink | **verified** | Assemble, run, step, backstep, tools, Pipeline Lab, theme switching, 200% text zoom, Arabic RTL, 375x812 stacked layout |
| Edge (current) | Blink | expected | Same engine as Chrome; no Edge-specific code path exists |
| Firefox (current) | Gecko | not tested | No Gecko-specific code, but `color-mix()` and sticky table headers are worth verifying |
| Safari (current) | WebKit | not tested | WebKit historically differs on `color-mix()`, sticky positioning and file input behaviour |

## Operating systems

| Platform | Status | Notes |
| --- | --- | --- |
| Windows 10/11 | **verified** | Development and release platform; full suite plus manual checks |
| Linux | expected | The application is static files; CI runs the Node suite on Ubuntu |
| macOS | not tested | Expected to behave as Linux under Chrome; Safari is the open question |
| Android | not tested | The stacked mobile layout exists and is exercised by tests, but not on a device |
| iOS | not tested | Same as Android, plus WebKit |

## Features by risk

Features whose portability is not simply "it is HTML".

| Feature | Portability risk | Status |
| --- | --- | --- |
| Assembler and runtime | None; plain JavaScript, no platform API | **verified** on Chrome/Windows, engine suite green under Node |
| Project and session storage | `localStorage` quota and eviction differ per browser, and Safari evicts aggressively | **verified** on Chrome/Windows only |
| File import and export | `File`, `Blob` and download behaviour vary; iOS Safari restricts downloads | **verified** on Chrome/Windows only |
| Theme tokens with `color-mix()` | Supported in all current engines; older Safari lacked it | **verified** on Chrome/Windows |
| Sticky table headers | Long-standing engine differences | **verified** on Chrome/Windows |
| Pipeline Lab SVG datapath | Inline SVG with CSS custom properties | **verified** on Chrome/Windows |
| Report export (JSON/CSV) | `Blob` plus an anchor download | **verified**, and works without BackMars - see below |
| Accounts, Cloud and public library | Cookies, CORS, SMTP and the operator's BackMars availability | optional; verified separately from the local runtime |
| Bitmap, TTY and MMIO device tools | Canvas and timing behaviour | **verified** on Chrome/Windows |
| Mobile stacked layout | Viewport units and virtual keyboards differ sharply between Android and iOS | **verified** in Chrome at 375x812; not tested on a device |
| Right-to-left layout | Mirrored layout must not mirror the pipeline diagram | **verified** in Arabic on Chrome/Windows |

## Core work and exported reports work without BackMars

Every export is produced entirely in the browser and needs no server:

- The Pipeline Lab builds its JSON and CSV in memory and hands them to a `Blob`
  and an anchor with a `download` attribute. There is no upload and no fetch.
- Reports contain no timestamps and no personal data, so the same program under
  the same configuration produces a byte-identical file. That is what makes them
  usable for assessment.
- The IDE/runtime is static and continues to work when BackMars is unreachable.
  On startup it may check the configured `/me` session, and account, Cloud,
  recovery and Public Library actions call the per-installation BackMars API.

This is enforced rather than asserted: `tests/pipeline-lab-microarchitecture.test.mjs`
builds the same reports outside a browser entirely, with no network available.

## Offline and PWA: evaluation, not a plan

The roadmap asks whether an offline or PWA mode is worth adding. Assessment for
this release:

**In favour.** The application shell and MIPS runtime are already a static bundle. A
service worker caching the shell would make it usable without a network, which
matters in a teaching lab with restricted connectivity.

**Against, and why it is not being done yet.**

1. **Update semantics get worse before they get better.** Today the cache-busting
   query string ties every asset to the release version, so a reload always gets
   a coherent set of files. A service worker introduces a second cache with its
   own lifetime, and the classic failure - a user stuck on an old build with no
   obvious way to refresh - is exactly the kind of bug a teaching tool cannot
   afford mid-class.
2. **A partially updated cache is a correctness risk, not just an annoyance.**
   The modules share globals and load in a fixed order. A cache that serves a
   new `00-core.js` with an old `20-app-runtime.js` produces failures that look
   like assembler bugs.
3. **The security surface grows.** A service worker is a persistent,
   origin-scoped interceptor of every request. That is a meaningful addition to
   an application that currently has no persistent code of its own.
4. **The benefit is smaller than it looks.** The application already runs from a
   local directory served over HTTP; a teacher who needs offline use can serve
   the packaged release from a laptop today, which `npm run package:release`
   produces as a self-contained archive.

**Conclusion.** Not adopted for 0.6.0. Revisit when there is a concrete request
from a deployment that cannot serve local files, and treat update coherence as
the design's first requirement rather than an afterthought.

## Closing the gaps

The untested rows need someone with the platform. In priority order:

1. **Firefox on desktop** - repeat the full release suite; earlier builds had focused Gecko checks.
2. **Safari on macOS** - the engine most likely to differ.
3. **Android Chrome on a real device** - the stacked layout and virtual keyboard
   behaviour, which no automated test can stand in for.
4. **iOS Safari** - both of the above at once, plus download restrictions.

Report results by opening an issue naming the browser version, the platform and
which of the features above you exercised.

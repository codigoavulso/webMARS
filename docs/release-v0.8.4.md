# webMARS 0.8.4

This release improves startup loading, especially when users return with cached
assets. The engine, interface and active language are requested earlier. The
administrative usage statistics module loads only when an administrator opens
that panel. The package embeds its startup module in the application bundle,
so it does not fetch a duplicate ESM file. Slow startup scripts now time out
after 30 seconds, and a missing active-language catalog is reported in the
browser console. Browser validation repeats 20 cache-disabled reloads and 100
warm reloads against the packaged release.

Mobile layouts retain keyboard focus and scrolling when the virtual keyboard
opens. Short project panels keep the first local file row and project actions
reachable at 320 × 300 pixels. Messages and Run I/O colors remain consistent
when the pane moves between the main view and Execute. Translated menus and
submenus scroll within the space above a bottom-docked mobile toolbar.

The Nginx release template now includes HSTS, `nosniff`, a strict-origin
referrer policy and a same-origin frame policy.

The simulator and saved project formats remain compatible with 0.8.3.

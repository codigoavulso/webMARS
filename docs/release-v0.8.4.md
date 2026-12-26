# webMARS 0.8.4

This release improves startup loading, especially when users return with cached
assets. The engine, interface and active language are requested earlier. The
administrative usage statistics module loads only when an administrator opens
that panel. The ESM startup module is preloaded alongside those resources so it
can start downloading before the application bundle imports it. Slow startup
scripts now time out after 30 seconds, and a missing active-language catalog
is reported in the browser console. Browser validation repeats 20
cache-disabled reloads and 100 warm reloads against the packaged release.

The Nginx release template now includes HSTS, `nosniff`, a strict-origin
referrer policy and a same-origin frame policy.

The simulator and saved project formats remain compatible with 0.8.3.

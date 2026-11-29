(function registerRunScheduler(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function createRunScheduler({ channel, setTimer, clearTimer, tick }) {
    let generation = 0;
    let pending = false;
    let timer = null;

    function dispatch(ticket) {
      // A cancelled timeout or posted message can arrive after a new run starts.
      if (!pending || ticket !== generation) return;
      pending = false;
      timer = null;
      tick();
    }

    if (channel) channel.port1.onmessage = event => dispatch(event.data);

    function schedule(delayMs, preferImmediateTask = false) {
      if (pending) return;
      pending = true;
      const ticket = ++generation;
      if (preferImmediateTask && channel) channel.port2.postMessage(ticket);
      else timer = setTimer(() => dispatch(ticket), Math.max(0, Number(delayMs) || 0));
    }

    function clear() {
      pending = false;
      if (timer !== null) clearTimer(timer);
      timer = null;
    }

    return Object.freeze({ schedule, clear });
  }

  registry.runScheduler = Object.freeze({ createRunScheduler });
})(typeof window !== "undefined" ? window : globalThis);

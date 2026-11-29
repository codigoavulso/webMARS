(function registerRuntimeSnapshots(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  function snapshotHasProgramRows(snapshot) {
    if (!snapshot || snapshot.assembled !== true) return false;
    const declaredCount = Number(snapshot.textRowCount);
    if (Number.isFinite(declaredCount)) return declaredCount > 0;
    return Array.isArray(snapshot.textRows) && snapshot.textRows.length > 0;
  }

  function chooseFresherSnapshot(preferredSnapshot = null, liveSnapshot = null) {
    const preferred = preferredSnapshot && typeof preferredSnapshot === "object" ? preferredSnapshot : null;
    const live = liveSnapshot && typeof liveSnapshot === "object" ? liveSnapshot : null;
    if (!preferred) return live;
    if (!live) return preferred;

    const preferredSteps = Number(preferred.steps) || 0;
    const liveSteps = Number(live.steps) || 0;
    if (liveSteps !== preferredSteps) {
      return liveSteps > preferredSteps ? live : preferred;
    }

    const preferredBackstepDepth = Number(preferred.backstepDepth) || 0;
    const liveBackstepDepth = Number(live.backstepDepth) || 0;
    if (liveBackstepDepth !== preferredBackstepDepth) {
      return liveBackstepDepth > preferredBackstepDepth ? live : preferred;
    }

    const preferredRows = Array.isArray(preferred.textRows) ? preferred.textRows.length : 0;
    const liveRows = Array.isArray(live.textRows) ? live.textRows.length : 0;
    if (liveRows !== preferredRows) {
      return liveRows > preferredRows ? live : preferred;
    }

    return preferred;
  }

  function createRuntimeSnapshots({
    readSnapshot, hasAvailableBackstep, getPreferences, updateControls,
    executePane, registersPane, renderStatus, deliverToTools, updateStore, recoverControls, logError
  }) {
    let previousSnapshot = null;
    let lastError = null;

    function resolveStableRuntimeSnapshot(preferredSnapshot = null, options = {}) {
      let resolved = chooseFresherSnapshot(preferredSnapshot, readSnapshot());
      const expectBackstep = options.expectBackstep === true;
      if (!expectBackstep || hasAvailableBackstep(resolved)) {
        return resolved;
      }

      for (let attempt = 0; attempt < 4; attempt += 1) {
        resolved = chooseFresherSnapshot(resolved, readSnapshot());
        if (hasAvailableBackstep(resolved)) return resolved;
      }

      return resolved;
    }

    function computeSnapshotDiff(snapshot, options = {}) {
      const changedRegisters = new Set();
      const changedDataAddresses = new Set();
      const fastMode = options.fastMode === true;
      const skipDiff = options.skipDiff === true;

      if (skipDiff || !previousSnapshot) {
        return { changedRegisters, changedDataAddresses };
      }

      const previousRegisters = new Map(previousSnapshot.registers.map((register) => [String(register.index), register.value]));
      snapshot.registers.forEach((register) => {
        const key = String(register.index);
        const before = previousRegisters.get(key);
        if (before !== register.value) {
          changedRegisters.add(key);
          changedRegisters.add(register.name);
        }
      });

      if (fastMode) {
        if (Number.isFinite(snapshot.lastMemoryWriteAddress)) {
          changedDataAddresses.add(snapshot.lastMemoryWriteAddress >>> 0);
        }
        return { changedRegisters, changedDataAddresses };
      }

      const previousSteps = Number(previousSnapshot.steps) || 0;
      const currentSteps = Number(snapshot?.steps) || 0;
      const previousData = previousSnapshot.memoryWords ?? new Map();
      const currentData = snapshot.memoryWords ?? new Map();
      const lastWriteAddress = Number.isFinite(snapshot?.lastMemoryWriteAddress)
        ? (snapshot.lastMemoryWriteAddress >>> 0)
        : null;

      if (lastWriteAddress != null) {
        const before = previousData.get(lastWriteAddress) ?? 0;
        const after = currentData.get(lastWriteAddress) ?? 0;
        if (before !== after) changedDataAddresses.add(lastWriteAddress);
        return { changedRegisters, changedDataAddresses };
      }

      if (currentSteps > previousSteps) {
        return { changedRegisters, changedDataAddresses };
      }

      const candidateAddresses = new Set([...previousData.keys(), ...currentData.keys()]);
      candidateAddresses.forEach((address) => {
        const before = previousData.get(address) ?? 0;
        const after = currentData.get(address) ?? 0;
        if (before !== after) changedDataAddresses.add(address >>> 0);
      });

      return { changedRegisters, changedDataAddresses };
    }

    function createSnapshotDiffBaseline(snapshot, options = {}) {
      const fastMode = options.fastMode === true;
      const previousMemoryWords = previousSnapshot?.memoryWords instanceof Map
        ? previousSnapshot.memoryWords
        : new Map();

      return {
        steps: Number(snapshot?.steps) || 0,
        registers: Array.isArray(snapshot.registers)
          ? snapshot.registers.map((register) => ({ ...register }))
          : [],
        memoryWords: fastMode
          ? previousMemoryWords
          : (snapshot.memoryWords instanceof Map ? new Map(snapshot.memoryWords) : new Map())
      };
    }

    // A snapshot that claims to carry the program but arrives without rows would blank
    // the Text Segment even though the engine still holds the assembled program, so the
    // engine itself is asked again before anything is rendered.
    function withProgramRows(snapshot) {
      if (!snapshot || snapshot.assembled !== true) return snapshot;
      if (snapshot.textRowsIncluded === false) return snapshot;
      if (Array.isArray(snapshot.textRows) && snapshot.textRows.length > 0) return snapshot;
      try {
        const authoritative = readSnapshot();
        if (Array.isArray(authoritative?.textRows) && authoritative.textRows.length > 0) {
          return chooseFresherSnapshot(snapshot, authoritative);
        }
      } catch {
        // Falling back to the delivered snapshot is always safe.
      }
      return snapshot;
    }

    function syncSnapshot(snapshot, options = {}) {
      snapshot = withProgramRows(snapshot);
      const skipHeavyRender = options.skipHeavyRender === true;
      const noInteraction = options.noInteraction === true;
      const suppressPulse = options.suppressPulse === true;
      const skipToolSync = options.skipToolSync === true;
      const preservePreviousSnapshot = options.preservePreviousSnapshot === true;
      let syncError = null;
      const captureSyncError = (error) => {
        const message = error instanceof Error ? (error.stack || error.message) : String(error);
        if (!syncError) syncError = message;
        logError(error);
      };
      const diff = computeSnapshotDiff(snapshot, {
        ...options,
        skipDiff: skipHeavyRender
      });
      const currentPreferences = getPreferences();

      updateControls(snapshot);

      if (!skipHeavyRender) {
        try {
          executePane.render(snapshot, {
            changedDataAddresses: diff.changedDataAddresses,
            focusDataAddress: snapshot.lastMemoryWriteAddress,
            disableHighlights: noInteraction,
            disableAutoScroll: noInteraction,
            displayAddressesHex: currentPreferences.displayAddressesHex === true
          });
        } catch (error) {
          captureSyncError(error);
        }
        try {
          registersPane.render(snapshot, diff.changedRegisters, {
            disableHighlights: noInteraction,
            disableAutoScroll: noInteraction,
            displayValuesHex: currentPreferences.displayValuesHex === true,
            incrementalRuntime: options.incrementalRuntime === true
          });
        } catch (error) {
          captureSyncError(error);
        }
      }

      try {
        renderStatus(snapshot, diff, {
          displayAddressesHex: currentPreferences.displayAddressesHex === true,
          suppressPulse: suppressPulse || skipHeavyRender
        });
      } catch (error) {
        captureSyncError(error);
      }

      try {
        if (skipToolSync) deliverToTools(snapshot, { snapshotOnly: true });
        else deliverToTools(snapshot);
        updateStore(snapshot);
      } catch (error) {
        captureSyncError(error);
      }
      try {
        if (!preservePreviousSnapshot) previousSnapshot = createSnapshotDiffBaseline(snapshot, options);
      } catch (error) {
        captureSyncError(error);
      }
      lastError = syncError;
      recoverControls(snapshot);
    }

    return Object.freeze({
      resolveStableRuntimeSnapshot,
      syncSnapshot,
      resetBaseline() { previousSnapshot = null; },
      getLastError() { return lastError; }
    });
  }

  registry.runtimeSnapshots = Object.freeze({ snapshotHasProgramRows, createRuntimeSnapshots });
})(typeof window !== "undefined" ? window : globalThis);

(function registerRuntimeSnapshots(root) {
  "use strict";
  const registry = root.WebMarsModules || (root.WebMarsModules = {});
  const EMPTY_SNAPSHOT_DIFF = Object.freeze({
    changedRegisters: new Set(),
    changedDataAddresses: new Set()
  });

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

    const preferredRevision = preferred.runtimeRevision;
    const liveRevision = live.runtimeRevision;
    if (
      Number.isFinite(preferredRevision)
      && Number.isFinite(liveRevision)
      && preferredRevision !== liveRevision
    ) {
      // Step counts restart with each machine lifecycle, so a snapshot from an
      // older assembly must never outrank the current engine's live snapshot.
      return live;
    }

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

    function computeSnapshotDiff(snapshot, fastMode = false, skipDiff = false, focusDataAddress = null) {
      if (skipDiff) return EMPTY_SNAPSHOT_DIFF;

      const changedRegisters = new Set();
      const changedDataAddresses = new Set();

      if (!previousSnapshot) {
        return { changedRegisters, changedDataAddresses };
      }

      const previousRegisters = previousSnapshot.registers;
      let previousRegistersByIndex = null;
      const currentRegisters = snapshot.registers;
      for (let index = 0, length = currentRegisters.length; index < length; index += 1) {
        if (!(index in currentRegisters)) continue;
        const register = currentRegisters[index];
        const previousIndex = index * 2;
        let before;
        if (previousRegisters[previousIndex] === register.index) {
          before = previousRegisters[previousIndex + 1];
        } else {
          // Engine snapshots keep a stable register order. Retain the keyed
          // fallback for externally supplied or differently shaped snapshots.
          if (!previousRegistersByIndex) {
            previousRegistersByIndex = new Map();
            for (let previousIndex = 0; previousIndex < previousRegisters.length; previousIndex += 2) {
              previousRegistersByIndex.set(
                String(previousRegisters[previousIndex]),
                previousRegisters[previousIndex + 1]
              );
            }
          }
          before = previousRegistersByIndex.get(String(register.index));
        }
        if (before !== register.value) {
          const key = String(register.index);
          changedRegisters.add(key);
          changedRegisters.add(register.name);
        }
      }

      if (fastMode) {
        const writeAddress = Number.isFinite(focusDataAddress)
          ? (focusDataAddress >>> 0)
          : snapshot.lastMemoryWriteAddress;
        if (Number.isFinite(writeAddress)) {
          changedDataAddresses.add(writeAddress >>> 0);
        }
        return { changedRegisters, changedDataAddresses };
      }

      const previousSteps = Number(previousSnapshot.steps) || 0;
      const currentSteps = Number(snapshot?.steps) || 0;
      const previousData = previousSnapshot.memoryWords ?? new Map();
      const currentData = snapshot.memoryWords ?? new Map();
      const lastWriteAddress = Number.isFinite(focusDataAddress)
        ? (focusDataAddress >>> 0)
        : (Number.isFinite(snapshot?.lastMemoryWriteAddress)
          ? (snapshot.lastMemoryWriteAddress >>> 0)
          : null);

      if (lastWriteAddress != null) {
        const before = previousData.get(lastWriteAddress) ?? 0;
        const after = currentData.get(lastWriteAddress) ?? 0;
        if (before !== after) changedDataAddresses.add(lastWriteAddress);
        return { changedRegisters, changedDataAddresses };
      }

      if (currentSteps > previousSteps) {
        return { changedRegisters, changedDataAddresses };
      }

      previousData.forEach((before, address) => {
        const after = currentData.get(address) ?? 0;
        if (before !== after) changedDataAddresses.add(address >>> 0);
      });
      currentData.forEach((after, address) => {
        if (previousData.has(address)) return;
        if ((after ?? 0) !== 0) changedDataAddresses.add(address >>> 0);
      });

      return { changedRegisters, changedDataAddresses };
    }

    function createSnapshotDiffBaseline(snapshot, options = {}) {
      const fastMode = options.fastMode === true;
      const previousMemoryWords = previousSnapshot?.memoryWords instanceof Map
        ? previousSnapshot.memoryWords
        : new Map();
      const snapshotRegisterRows = snapshot.registers;
      const snapshotRegisters = Array.isArray(snapshotRegisterRows) ? snapshotRegisterRows : [];
      const registers = new Array(snapshotRegisters.length * 2);
      for (let index = 0; index < snapshotRegisters.length; index += 1) {
        if (!(index in snapshotRegisters)) continue;
        const register = snapshotRegisters[index];
        const previousIndex = index * 2;
        registers[previousIndex] = register.index;
        registers[previousIndex + 1] = register.value;
      }

      return {
        steps: Number(snapshot?.steps) || 0,
        registers,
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
        try {
          logError(error);
        } catch {
          // Error reporting must not abort the remaining snapshot synchronization.
        }
      };
      const diff = computeSnapshotDiff(
        snapshot,
        options.fastMode === true,
        skipHeavyRender,
        options.focusDataAddress
      );
      let currentPreferences = {};
      try {
        currentPreferences = getPreferences() || {};
      } catch (error) {
        captureSyncError(error);
      }

      try {
        updateControls(snapshot);
      } catch (error) {
        captureSyncError(error);
      }

      if (!skipHeavyRender) {
        try {
          executePane.render(snapshot, {
            changedDataAddresses: diff.changedDataAddresses,
            focusDataAddress: Number.isFinite(options.focusDataAddress)
              ? (options.focusDataAddress >>> 0)
              : snapshot.lastMemoryWriteAddress,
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
      } catch (error) {
        captureSyncError(error);
      }
      try {
        updateStore(snapshot);
      } catch (error) {
        captureSyncError(error);
      }
      try {
        if (!preservePreviousSnapshot) previousSnapshot = createSnapshotDiffBaseline(snapshot, options);
      } catch (error) {
        captureSyncError(error);
      }
      try {
        recoverControls(snapshot);
      } catch (error) {
        captureSyncError(error);
      }
      lastError = syncError;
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

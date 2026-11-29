(() => {
  const root = typeof window !== "undefined" ? window : globalThis;
  const registry = root.WebMarsModules || (root.WebMarsModules = {});

  const MIDI_MAX_ACTIVE_VOICES = 32;
  // General MIDI groups instruments in sixteen families of eight patches. Web
  // Audio does not ship a SoundFont, so each family gets a small subtractive
  // synthesis voice instead of pretending every patch is the same sine wave.
  // The patch within a family also changes detune and filter colour slightly.
  const MIDI_FAMILY_PROFILES = Object.freeze([
    { waves: ["triangle", "sine"], harmonic: 2, mix: [0.78, 0.22], attack: 0.004, decay: 0.18, sustain: 0.28, release: 0.16, cutoff: 5200 }, // Piano
    { waves: ["sine", "triangle"], harmonic: 3, mix: [0.68, 0.32], attack: 0.002, decay: 0.12, sustain: 0.18, release: 0.22, cutoff: 7600 }, // Chromatic percussion
    { waves: ["square", "sine"], harmonic: 2, mix: [0.30, 0.70], attack: 0.025, decay: 0.08, sustain: 0.78, release: 0.18, cutoff: 4200 }, // Organ
    { waves: ["triangle", "sawtooth"], harmonic: 2, mix: [0.72, 0.28], attack: 0.003, decay: 0.15, sustain: 0.30, release: 0.12, cutoff: 3600 }, // Guitar
    { waves: ["square", "triangle"], harmonic: 0.5, mix: [0.34, 0.66], attack: 0.008, decay: 0.12, sustain: 0.62, release: 0.12, cutoff: 1500 }, // Bass
    { waves: ["sawtooth", "triangle"], harmonic: 1, mix: [0.46, 0.54], attack: 0.12, decay: 0.14, sustain: 0.72, release: 0.34, cutoff: 4300, spread: 7 }, // Strings
    { waves: ["sawtooth", "sine"], harmonic: 1, mix: [0.42, 0.58], attack: 0.09, decay: 0.16, sustain: 0.70, release: 0.38, cutoff: 5000, spread: 5 }, // Ensemble
    { waves: ["sawtooth", "square"], harmonic: 1, mix: [0.66, 0.34], attack: 0.035, decay: 0.10, sustain: 0.68, release: 0.20, cutoff: 2800 }, // Brass
    { waves: ["square", "triangle"], harmonic: 2, mix: [0.64, 0.36], attack: 0.018, decay: 0.08, sustain: 0.64, release: 0.16, cutoff: 3300 }, // Reed
    { waves: ["sine", "triangle"], harmonic: 2, mix: [0.76, 0.24], attack: 0.035, decay: 0.06, sustain: 0.76, release: 0.22, cutoff: 6800 }, // Pipe
    { waves: ["sawtooth", "square"], harmonic: 2, mix: [0.62, 0.38], attack: 0.006, decay: 0.08, sustain: 0.66, release: 0.12, cutoff: 7200, spread: 4 }, // Synth lead
    { waves: ["sawtooth", "triangle"], harmonic: 1, mix: [0.38, 0.62], attack: 0.22, decay: 0.20, sustain: 0.68, release: 0.55, cutoff: 3900, spread: 10 }, // Synth pad
    { waves: ["sine", "sawtooth"], harmonic: 1.5, mix: [0.55, 0.45], attack: 0.05, decay: 0.18, sustain: 0.46, release: 0.45, cutoff: 6200, spread: 14 }, // Synth effects
    { waves: ["triangle", "square"], harmonic: 2, mix: [0.74, 0.26], attack: 0.004, decay: 0.14, sustain: 0.32, release: 0.18, cutoff: 4700 }, // Ethnic
    { waves: ["triangle", "sine"], harmonic: 4, mix: [0.58, 0.42], attack: 0.001, decay: 0.08, sustain: 0.12, release: 0.10, cutoff: 8000 }, // Percussive
    { waves: ["square", "sawtooth"], harmonic: 1.25, mix: [0.50, 0.50], attack: 0.012, decay: 0.12, sustain: 0.48, release: 0.30, cutoff: 6000, spread: 18 } // Sound effects
  ]);

  function createMidiAudio({ getAudioContextConstructor }) {
    let audioContext = null;
    const activeMidiVoices = [];

    function ensureAudioContext() {
      if (audioContext) return audioContext;
      const AudioCtor = getAudioContextConstructor();
      if (typeof AudioCtor !== "function") return null;
      try {
        audioContext = new AudioCtor();
      } catch {
        audioContext = null;
      }
      return audioContext;
    }

    function unlockMidiAudio() {
      const context = ensureAudioContext();
      if (context?.state === "suspended" && typeof context.resume === "function") {
        context.resume().catch(() => {});
      }
      return context;
    }

    function stopOldestMidiVoice(context) {
      while (activeMidiVoices.length && activeMidiVoices[0].stopAt <= context.currentTime) {
        activeMidiVoices.shift();
      }
      if (activeMidiVoices.length < MIDI_MAX_ACTIVE_VOICES) return;
      const oldest = activeMidiVoices.shift();
      oldest?.oscillators?.forEach((oscillator) => {
        try { oscillator.stop(context.currentTime + 0.005); } catch { /* already stopped */ }
      });
    }

    function playMidiTone(payload) {
      const context = unlockMidiAudio();
      if (!context) return;

      const pitch = payload.pitch | 0;
      const instrument = Math.max(0, Math.min(127, payload.instrument | 0));
      const durationMs = Math.max(16, payload.duration | 0);
      const volume = Math.max(0, Math.min(127, payload.volume | 0)) / 127;
      const frequency = 440 * Math.pow(2, (pitch - 69) / 12);

      if (!Number.isFinite(frequency) || frequency <= 0) return;

      stopOldestMidiVoice(context);
      const profile = MIDI_FAMILY_PROFILES[Math.floor(instrument / 8)] || MIDI_FAMILY_PROFILES[0];
      const patchVariant = instrument & 7;
      const duration = durationMs / 1000;
      const startAt = context.currentTime + 0.003;
      const stopAt = startAt + duration;
      const attackEnd = Math.min(stopAt, startAt + Math.min(profile.attack, duration * 0.35));
      const decayEnd = Math.min(stopAt, attackEnd + Math.min(profile.decay, duration * 0.35));
      const releaseStart = Math.max(decayEnd, stopAt - Math.min(profile.release, duration * 0.40));
      const peak = volume * 0.22;
      const sustain = peak * profile.sustain;

      const output = context.createGain();
      output.gain.setValueAtTime(0, startAt);
      output.gain.linearRampToValueAtTime(peak, attackEnd);
      output.gain.linearRampToValueAtTime(sustain, decayEnd);
      output.gain.setValueAtTime(sustain, releaseStart);
      output.gain.linearRampToValueAtTime(0, stopAt);

      let destination = context.destination;
      let filter = null;
      if (typeof context.createBiquadFilter === "function") {
        filter = context.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(
          Math.max(240, Math.min(18000, profile.cutoff * (0.86 + patchVariant * 0.04))),
          startAt
        );
        filter.Q.setValueAtTime(0.7 + patchVariant * 0.12, startAt);
        filter.connect(destination);
        destination = filter;
      }
      output.connect(destination);

      const oscillators = profile.waves.map((wave, index) => {
        const oscillator = context.createOscillator();
        const voiceGain = context.createGain();
        const ratio = index === 0 ? 1 : profile.harmonic;
        oscillator.type = wave;
        oscillator.frequency.setValueAtTime(frequency * ratio, startAt);
        if (oscillator.detune) {
          const spread = Number(profile.spread) || 0;
          oscillator.detune.setValueAtTime(index === 0 ? -spread : spread + (patchVariant - 3.5), startAt);
        }
        voiceGain.gain.setValueAtTime(profile.mix[index] ?? 0.5, startAt);
        oscillator.connect(voiceGain);
        voiceGain.connect(output);
        oscillator.start(startAt);
        oscillator.stop(stopAt + 0.01);
        return oscillator;
      });

      const voice = { oscillators, stopAt: stopAt + 0.01 };
      activeMidiVoices.push(voice);
      let ended = 0;
      oscillators.forEach((oscillator) => {
        oscillator.addEventListener("ended", () => {
          ended += 1;
          if (ended < oscillators.length) return;
          const index = activeMidiVoices.indexOf(voice);
          if (index >= 0) activeMidiVoices.splice(index, 1);
          try { output.disconnect(); } catch { /* already disconnected */ }
          try { filter?.disconnect(); } catch { /* already disconnected */ }
        }, { once: true });
      });
    }

    return { unlockMidiAudio, playMidiTone };
  }

  registry.midiAudio = Object.freeze({ createMidiAudio });
})();

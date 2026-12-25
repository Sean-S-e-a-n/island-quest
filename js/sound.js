/* ==========================================================================
   HEX REALM｜六角王國 — Web Audio API Zero-Asset Sound Synthesizer
   ========================================================================== */

window.HexRealm = window.HexRealm || {};

(function (App) {
  "use strict";

  const MUTE_KEY = "hex_realm_muted";
  const MAX_GAIN = 0.14;

  let audioCtx = null;
  let muted = false;

  try {
    muted = window.localStorage.getItem(MUTE_KEY) === "1";
  } catch (_) {
    muted = false;
  }

  function getContext() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtx) {
        audioCtx = new Ctx();
      }
      if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
        audioCtx.resume().catch(function () {});
      }
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playTone(opts) {
    if (muted) return;
    const ctx = getContext();
    if (!ctx) return;

    const now = ctx.currentTime + (opts.delay || 0);
    const duration = Math.max(0.025, opts.duration || 0.08);
    const peakGain = Math.min(MAX_GAIN, Math.max(0.001, opts.gain || 0.09));
    const attack = Math.min(0.012, duration * 0.25);

    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();

    osc.type = opts.type || "sine";
    osc.frequency.setValueAtTime(opts.freq || 440, now);
    if (opts.endFreq && opts.endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(opts.endFreq, now + duration);
    }

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(peakGain, now + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  App.sfx = {
    isMuted: function () {
      try {
        return !!muted;
      } catch (_) {
        return false;
      }
    },

    toggleMute: function () {
      try {
        muted = !muted;
        try {
          window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
        } catch (_) {}
        if (!muted) {
          this.click();
        }
        return muted;
      } catch (_) {
        return muted;
      }
    },

    click: function () {
      try {
        playTone({
          type: "triangle",
          freq: 720,
          endFreq: 520,
          duration: 0.045,
          gain: 0.075
        });
      } catch (_) {}
    },

    correct: function () {
      try {
        playTone({
          type: "sine",
          freq: 523.25, // C5
          duration: 0.11,
          gain: 0.10,
          delay: 0
        });
        playTone({
          type: "sine",
          freq: 659.25, // E5
          duration: 0.12,
          gain: 0.105,
          delay: 0.065
        });
        playTone({
          type: "triangle",
          freq: 783.99, // G5
          duration: 0.18,
          gain: 0.11,
          delay: 0.13
        });
      } catch (_) {}
    },

    wrong: function () {
      try {
        playTone({
          type: "triangle",
          freq: 250,
          endFreq: 205,
          duration: 0.11,
          gain: 0.09,
          delay: 0
        });
        playTone({
          type: "triangle",
          freq: 200,
          endFreq: 160,
          duration: 0.15,
          gain: 0.085,
          delay: 0.095
        });
      } catch (_) {}
    },

    build: function () {
      try {
        // Soft wooden tap + warm rising marimba fifth
        playTone({
          type: "triangle",
          freq: 230,
          endFreq: 150,
          duration: 0.06,
          gain: 0.11,
          delay: 0
        });
        playTone({
          type: "sine",
          freq: 440,
          duration: 0.11,
          gain: 0.095,
          delay: 0.045
        });
        playTone({
          type: "sine",
          freq: 659.25,
          duration: 0.16,
          gain: 0.105,
          delay: 0.105
        });
      } catch (_) {}
    },

    arrow: function () {
      try {
        playTone({
          type: "triangle",
          freq: 920,
          endFreq: 340,
          duration: 0.085,
          gain: 0.085,
          delay: 0
        });
        playTone({
          type: "sine",
          freq: 520,
          endFreq: 260,
          duration: 0.07,
          gain: 0.055,
          delay: 0.02
        });
      } catch (_) {}
    },

    clash: function () {
      try {
        playTone({
          type: "triangle",
          freq: 195,
          endFreq: 78,
          duration: 0.11,
          gain: 0.125,
          delay: 0
        });
        playTone({
          type: "sine",
          freq: 1140,
          endFreq: 720,
          duration: 0.065,
          gain: 0.065,
          delay: 0.01
        });
      } catch (_) {}
    },

    victory: function () {
      try {
        var notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
        for (var i = 0; i < notes.length; i++) {
          var isLast = i === notes.length - 1;
          playTone({
            type: isLast ? "triangle" : "sine",
            freq: notes[i],
            duration: isLast ? 0.34 : 0.14,
            gain: isLast ? 0.12 : 0.10,
            delay: i * 0.085
          });
        }
      } catch (_) {}
    }
  };
})(window.HexRealm);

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

    correct: function (combo) {
      try {
        // 連對越多題音階越高（最多升 7 個半音），聽覺爽感十足！
        const step = Math.max(0, Math.min(7, (Number(combo) || 1) - 1));
        const mul = Math.pow(2, step / 12);
        playTone({
          type: "sine",
          freq: 523.25 * mul, // C5+
          duration: 0.11,
          gain: 0.10,
          delay: 0
        });
        playTone({
          type: "sine",
          freq: 659.25 * mul, // E5+
          duration: 0.12,
          gain: 0.105,
          delay: 0.06
        });
        playTone({
          type: "triangle",
          freq: 783.99 * mul, // G5+
          duration: 0.20,
          gain: 0.115,
          delay: 0.12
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

/* ============================================================
   雙引擎背景音樂系統 (App.bgm)
   1. 本地 MP3 原生無廣告引擎（優先）：audio/peace.mp3、audio/battle.mp3
      - 100% 零廣告、100% 單曲無縫循環絕不跳歌、切換曲目 0.6s 淡入淡出
   2. YouTube 鎖歌備援引擎（放入 MP3 前自動過渡）：
      - 單曲清單鎖定 + 每 800ms 曲目守衛 + 片尾前 1.8 秒無縫重播防跳歌
============================================================ */
(function (App) {
  // 放入 audio/peace.mp3 與 audio/battle.mp3 後設為 true，即完全改走原生零廣告 MP3 引擎
  const USE_LOCAL_MP3 = false;

  const MP3_TRACKS = {
    peace: "audio/peace.mp3",
    battle: "audio/battle.mp3"
  };
  const YT_TRACKS = {
    peace: "AwcnUFQi2mI",
    battle: "9gBTKiVqprE"
  };
  const BGM_STORAGE_KEY = "hex_realm_bgm_on";
  const TARGET_VOLUME = 0.38;

  let wantPlaying = true;
  let playing = false;
  let currentMode = "peace";
  const listeners = [];

  try {
    wantPlaying = localStorage.getItem(BGM_STORAGE_KEY) !== "0";
  } catch (_) {
    wantPlaying = true;
  }

  function notify() {
    listeners.forEach((fn) => { try { fn(playing, wantPlaying, currentMode); } catch (_) {} });
  }

  /* ---------- 引擎一：原生 HTML5 Audio MP3 無廣告無縫循環引擎 ---------- */
  const mp3Players = { peace: null, battle: null };
  let fadeRaf = 0;

  function ensureMp3Audio(mode) {
    if (mp3Players[mode]) return mp3Players[mode];
    const audio = new Audio(MP3_TRACKS[mode]);
    audio.loop = true;
    audio.preload = "auto";
    audio.volume = 0;
    audio.addEventListener("playing", () => {
      if (mode === currentMode) {
        playing = true;
        notify();
      }
    });
    audio.addEventListener("pause", () => {
      if (mode === currentMode && !wantPlaying) {
        playing = false;
        notify();
      }
    });
    mp3Players[mode] = audio;
    return audio;
  }

  function crossfadeMp3(targetMode) {
    if (fadeRaf) {
      cancelAnimationFrame(fadeRaf);
      fadeRaf = 0;
    }
    const active = ensureMp3Audio(targetMode);
    const otherMode = targetMode === "battle" ? "peace" : "battle";
    const other = mp3Players[otherMode];

    if (!wantPlaying) {
      try { active.pause(); } catch (_) {}
      if (other) try { other.pause(); } catch (_) {}
      playing = false;
      notify();
      return;
    }

    if (active.paused) {
      active.play().catch(() => {});
    }

    const startVolActive = active.volume;
    const startVolOther = other ? other.volume : 0;
    const startTime = performance.now();
    const duration = 600;

    function step(now) {
      const p = Math.min(1, (now - startTime) / duration);
      active.volume = Math.min(TARGET_VOLUME, startVolActive + (TARGET_VOLUME - startVolActive) * p);
      if (other) {
        const ov = Math.max(0, startVolOther * (1 - p));
        other.volume = ov;
        if (p >= 1 && ov <= 0.001) {
          try { other.pause(); } catch (_) {}
        }
      }
      if (p < 1 && wantPlaying) {
        fadeRaf = requestAnimationFrame(step);
      } else {
        fadeRaf = 0;
      }
    }
    fadeRaf = requestAnimationFrame(step);
  }

  /* ---------- 引擎二：YouTube 嚴格鎖歌防跳歌備援引擎 ---------- */
  let ytPlayer = null;
  let apiLoading = false;
  let playerReady = false;
  let loadedMode = null;
  let guardTimer = null;

  function ensureYouTubeApi() {
    if (USE_LOCAL_MP3) return;
    if (window.YT && window.YT.Player) {
      createYtPlayer();
      return;
    }
    if (apiLoading) return;
    apiLoading = true;
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = function () {
      if (typeof prev === "function") try { prev(); } catch (_) {}
      createYtPlayer();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.async = true;
    document.head.appendChild(tag);
  }

  function startYtGuard() {
    if (guardTimer) return;
    guardTimer = setInterval(() => {
      if (USE_LOCAL_MP3 || !playerReady || !ytPlayer || !wantPlaying) return;
      try {
        const expectedVid = YT_TRACKS[currentMode] || YT_TRACKS.peace;
        const data = typeof ytPlayer.getVideoData === "function" ? ytPlayer.getVideoData() : null;
        const actualVid = data && data.video_id ? String(data.video_id) : "";

        // 1. 偵測到跳到別首歌時，立刻強制鎖回目標單曲清單
        if (actualVid && actualVid !== expectedVid) {
          loadedMode = currentMode;
          ytPlayer.loadPlaylist([expectedVid], 0, 0);
          ytPlayer.setLoop(true);
          return;
        }

        // 2. 距離片尾剩不到 1.8 秒時提前無縫重播，阻止 YouTube 自動推薦跳下一首
        const dur = typeof ytPlayer.getDuration === "function" ? Number(ytPlayer.getDuration() || 0) : 0;
        const cur = typeof ytPlayer.getCurrentTime === "function" ? Number(ytPlayer.getCurrentTime() || 0) : 0;
        if (dur > 6 && cur >= dur - 1.8) {
          ytPlayer.seekTo(0, true);
          ytPlayer.playVideo();
        }
      } catch (_) {}
    }, 800);
  }

  function playCurrentYtTrack() {
    if (!playerReady || !ytPlayer) return;
    const vid = YT_TRACKS[currentMode] || YT_TRACKS.peace;
    try {
      ytPlayer.setVolume(35);
      if (loadedMode !== currentMode) {
        loadedMode = currentMode;
        // 使用單曲 loadPlaylist + setLoop(true)，避免 loadVideoById 遺失單曲循環清單
        if (typeof ytPlayer.loadPlaylist === "function") {
          ytPlayer.loadPlaylist([vid], 0, 0);
          if (typeof ytPlayer.setLoop === "function") ytPlayer.setLoop(true);
        } else {
          ytPlayer.loadVideoById(vid);
        }
      } else {
        ytPlayer.playVideo();
      }
      startYtGuard();
    } catch (_) {}
  }

  function createYtPlayer() {
    if (ytPlayer || USE_LOCAL_MP3) return;
    const host = document.getElementById("bgmPlayerHost");
    if (!host) return;
    const inner = document.createElement("div");
    inner.id = "ytBgmFrame";
    host.innerHTML = "";
    host.appendChild(inner);

    const initVid = YT_TRACKS[currentMode] || YT_TRACKS.peace;
    ytPlayer = new window.YT.Player("ytBgmFrame", {
      width: "1",
      height: "1",
      videoId: initVid,
      playerVars: {
        autoplay: 0,
        controls: 0,
        loop: 1,
        playlist: initVid,
        playsinline: 1,
        rel: 0,
        disablekb: 1
      },
      events: {
        onReady: (e) => {
          playerReady = true;
          loadedMode = currentMode;
          try {
            e.target.setVolume(35);
            if (typeof e.target.setLoop === "function") e.target.setLoop(true);
            if (wantPlaying) playCurrentYtTrack();
          } catch (_) {}
        },
        onStateChange: (e) => {
          if (e.data === window.YT.PlayerState.PLAYING) {
            playing = true;
            startYtGuard();
            notify();
          } else if (e.data === window.YT.PlayerState.ENDED) {
            if (wantPlaying) {
              const expectedVid = YT_TRACKS[currentMode] || YT_TRACKS.peace;
              try {
                e.target.seekTo(0, true);
                e.target.playVideo();
              } catch (_) {
                try { e.target.loadPlaylist([expectedVid], 0, 0); } catch (__) {}
              }
            }
          } else if (e.data === window.YT.PlayerState.PAUSED) {
            playing = false;
            notify();
          }
        }
      }
    });
  }

  function triggerStart() {
    if (!wantPlaying) return;
    if (USE_LOCAL_MP3) {
      crossfadeMp3(currentMode);
    } else {
      ensureYouTubeApi();
      if (playerReady && ytPlayer && !playing) playCurrentYtTrack();
    }
  }

  let firstGestureDone = false;
  window.addEventListener("pointerdown", () => {
    if (firstGestureDone) return;
    firstGestureDone = true;
    triggerStart();
  }, { capture: true, passive: true });

  let ducked = false;
  function applyDuck() {
    const scale = ducked ? 0.18 : 1;
    if (USE_LOCAL_MP3) {
      if (mp3Peace && !mp3Peace.paused) mp3Peace.volume = Math.min(1, 0.34 * scale);
      if (mp3Battle && !mp3Battle.paused) mp3Battle.volume = Math.min(1, 0.38 * scale);
    } else if (playerReady && ytPlayer && typeof ytPlayer.setVolume === "function") {
      try {
        ytPlayer.setVolume(Math.round((currentMode === "battle" ? 36 : 30) * scale));
      } catch (_) {}
    }
  }

  let activeVoiceEl = null;
  let activeVoiceBtn = null;

  function setVoiceBtnState(btn, isPlaying) {
    if (!btn) return;
    btn.classList.toggle("playing", !!isPlaying);
    const ico = btn.querySelector(".qa-icon");
    if (ico) ico.textContent = isPlaying ? "■" : "▶";
  }

  function stopQuizAudio() {
    if (activeVoiceEl) {
      try {
        activeVoiceEl.pause();
        activeVoiceEl.currentTime = 0;
      } catch (_) {}
      activeVoiceEl = null;
    }
    if (activeVoiceBtn) {
      setVoiceBtnState(activeVoiceBtn, false);
      activeVoiceBtn = null;
    }
    if (ducked) {
      ducked = false;
      applyDuck();
    }
  }

  App.quizAudio = {
    stop: stopQuizAudio,
    play: function (url, btnEl) {
      const cleanUrl = String(url || "").trim();
      if (!cleanUrl) return;
      // 若點擊同一個正在播放的按鈕則停止重設
      if (activeVoiceEl && activeVoiceBtn && btnEl && activeVoiceBtn === btnEl && !activeVoiceEl.paused) {
        stopQuizAudio();
        return;
      }
      stopQuizAudio();
      try {
        const audio = new Audio(cleanUrl);
        audio.preload = "auto";
        audio.volume = 1.0;
        activeVoiceEl = audio;
        activeVoiceBtn = btnEl || null;
        setVoiceBtnState(activeVoiceBtn, true);
        ducked = true;
        applyDuck();

        const cleanup = () => {
          if (activeVoiceEl !== audio) return;
          setVoiceBtnState(activeVoiceBtn, false);
          activeVoiceEl = null;
          activeVoiceBtn = null;
          ducked = false;
          applyDuck();
        };
        audio.addEventListener("ended", cleanup, { once: true });
        audio.addEventListener("error", cleanup, { once: true });

        const p = audio.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            cleanup();
          });
        }
      } catch (_) {
        stopQuizAudio();
      }
    }
  };

  App.bgm = {
    isUsingLocalMp3: () => USE_LOCAL_MP3,
    isOn: () => wantPlaying,
    isPlaying: () => playing,
    getMode: () => currentMode,
    setDuck: (flag) => {
      ducked = !!flag;
      applyDuck();
    },
    onChange: (fn) => { if (typeof fn === "function") listeners.push(fn); },
    setMode: (mode) => {
      const next = mode === "battle" ? "battle" : "peace";
      if (currentMode === next) return;
      currentMode = next;
      if (wantPlaying) {
        if (USE_LOCAL_MP3) {
          crossfadeMp3(currentMode);
        } else {
          ensureYouTubeApi();
          if (playerReady && ytPlayer) playCurrentYtTrack();
        }
      }
      notify();
    },
    toggle: () => {
      wantPlaying = !wantPlaying;
      try { localStorage.setItem(BGM_STORAGE_KEY, wantPlaying ? "1" : "0"); } catch (_) {}
      if (USE_LOCAL_MP3) {
        crossfadeMp3(currentMode);
      } else if (wantPlaying) {
        ensureYouTubeApi();
        if (playerReady && ytPlayer) playCurrentYtTrack();
      } else {
        playing = false;
        if (playerReady && ytPlayer) {
          try { ytPlayer.pauseVideo(); } catch (_) {}
        }
      }
      notify();
      return wantPlaying;
    }
  };
})(window.HexRealm);

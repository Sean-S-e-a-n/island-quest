"use strict";

/* ============================================================
   js/gameplay.js — 領地建設、資源懶計算、純淨答題、自動攻城引擎、戰報與排行
   《六角王國｜HEX REALM》
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG, FACILITIES, TERRAINS, EDGE_DIRS } = App;

  const BUILDABLE_TYPES = ["house", "farm", "mine", "barracks", "wall", "tower"];

  const DAILY_QUESTS = [
    {
      id: "quiz_10",
      field: "quiz",
      target: 10,
      title: "📚 今日答對 10 題",
      rewards: "🌾+150 🪙+150 ⚔️+10"
    },
    {
      id: "expand_1",
      field: "expand",
      target: 1,
      title: "🌱 今日擴張 1 格領土",
      rewards: "🌾+120 🪙+120 ⚔️+6"
    },
    {
      id: "build_1",
      field: "build_upg",
      target: 1,
      title: "🔨 今日建造或升級 1 次",
      rewards: "🌾+120 🪙+120 ⚔️+6"
    }
  ];

  function renderRankTierPill(accountId) {
    if (!App.getKingdomRankTier) return "";
    const rk = App.getKingdomRankTier(accountId);
    if (!rk || !rk.tier) return "";
    return `<span class="pill" style="background:${rk.tier.bg};color:${rk.tier.color};border:1px solid rgba(15,23,42,0.12);font-weight:800">${rk.tier.icon} ${esc(rk.tier.name)}</span>`;
  }

  function getDailyProgress(kingdom) {
    const dp = kingdom?.daily_progress || {};
    return {
      quiz: Number(dp.quiz || 0),
      expand: Number(dp.expand || 0),
      build_upg: Number(dp.build_upg || 0),
      claimed: Array.isArray(dp.claimed) ? dp.claimed : []
    };
  }

  function getDailyClaimableCount(kingdom) {
    if (!kingdom) return 0;
    const dp = getDailyProgress(kingdom);
    let count = 0;
    for (const q of DAILY_QUESTS) {
      if (!dp.claimed.includes(q.id) && Number(dp[q.field] || 0) >= q.target) {
        count++;
      }
    }
    return count;
  }

  function kName(k) {
    return k?.kingdom_name || k?.name || "未命名王國";
  }

  function kColor(k) {
    return k?.banner_color || k?.color || "#2563eb";
  }

  function getFacilityCfg(type) {
    if (FACILITIES && FACILITIES[type]) return FACILITIES[type];
    return { name: "空地", icon: "🌿", maxLv: 5, hp: [0, 60, 60, 60, 60, 60], desc: "可建造王國設施" };
  }

  function getTerrainCfg(terrain) {
    if (TERRAINS && TERRAINS[terrain]) return TERRAINS[terrain];
    return { name: "翠綠草原", icon: "🌿", bonus: "適合自由建造各類王國設施" };
  }

  function getFacilityHp(type, lv = 1) {
    const f = getFacilityCfg(type);
    const level = Math.max(1, Math.min(5, Number(lv) || 1));
    if (Array.isArray(f.hp)) return Number(f.hp[level] ?? f.hp[1] ?? 100);
    return 100;
  }

  function getTowerDmg(lv = 1) {
    const f = getFacilityCfg("tower");
    const level = Math.max(1, Math.min(5, Number(lv) || 1));
    if (Array.isArray(f.dmg)) return Number(f.dmg[level] ?? 4);
    return 4;
  }

  function findCoveringBarracks(tilesObj, targetQ, targetR, brokenSet = null, defCapQ = null, defCapR = null) {
    let best = null;
    let bestDist = Infinity;
    for (const [tk, t] of Object.entries(tilesObj || {})) {
      if (!t || t.type !== "barracks") continue;
      if (brokenSet && brokenSet.has(tk)) continue;
      const { q, r } = App.parseTileKey(tk);
      const lv = Math.max(1, Math.min(5, Number(t.lv || 1)));
      const range = App.getBarracksRange ? App.getBarracksRange(lv) : 2;
      const d = App.hexDistance(q, r, targetQ, targetR);
      if (d <= range && d < bestDist) {
        bestDist = d;
        best = { q, r, lv, range, key: tk, isCapitalGuard: false };
      }
    }
    if (best) return best;
    // 若無任何兵營覆蓋，僅在直接攻打「首都本體」時出動首都近衛軍
    if (defCapQ !== null && defCapR !== null && targetQ === defCapQ && targetR === defCapR) {
      return { q: defCapQ, r: defCapR, lv: 1, range: 1, key: App.tileKey(defCapQ, defCapR), isCapitalGuard: true };
    }
    return null;
  }

  function getShieldMinutesLeft(kingdom) {
    if (!kingdom?.shield_until) return 0;
    const ms = Date.parse(kingdom.shield_until) - Date.now();
    return ms > 0 ? Math.ceil(ms / 60000) : 0;
  }

  /* -------------------- 懶計算資源預估（24h 封頂，與 config.js 同步） -------------------- */
  App.getDisplayResources = function (kingdom) {
    if (!kingdom) {
      return { pop: 0, popCap: 20, food: 0, gold: 0, foodRate: 0, goldRate: 0, soldiers: 0, trophies: 0, tileCount: 0, hasBarracks: false };
    }
    const stats = App.computeKingdomStats(kingdom);
    const lastMs = Date.parse(kingdom.last_sync_at || "");
    const elapsedHrs = Number.isFinite(lastMs)
      ? Math.min(24, Math.max(0, (Date.now() - lastMs) / 3600000))
      : 0;

    const baseFood = Number(kingdom.food || 0);
    const baseGold = Number(kingdom.gold || 0);
    const baseSoldiers = Number(kingdom.soldiers || 0);
    const food = Math.min(Math.max(baseFood, stats.foodCap), Math.floor(baseFood + elapsedHrs * stats.foodRate));
    const gold = Math.min(Math.max(baseGold, stats.goldCap), Math.floor(baseGold + elapsedHrs * stats.goldRate));
    const soldiers = Math.min(Math.max(baseSoldiers, stats.popCap), Math.floor(baseSoldiers + elapsedHrs * stats.soldierRate));
    const pop = Number(kingdom.population ?? soldiers);

    return {
      pop,
      popCap: stats.popCap,
      food,
      gold,
      foodRate: stats.foodRate,
      goldRate: stats.goldRate,
      soldiers,
      trophies: Number(kingdom.trophies || 0),
      tileCount: stats.tileCount,
      hasBarracks: stats.hasBarracks
    };
  };

  function applyKingdomUpdate(res) {
    if (!res) return;
    if (res.kingdom) {
      state.kingdom = res.kingdom;
      if (state.playerId) {
        App.worldKingdoms = App.worldKingdoms || {};
        App.worldKingdoms[state.playerId] = res.kingdom;
      }
      state.name = kName(res.kingdom);
    }
    if (App.rebuildTileIndex) App.rebuildTileIndex();
    App.updateHUD();
    if (App.renderMap) App.renderMap();
  }

  /* -------------------- HUD 更新與每秒跳動 -------------------- */
  App.updateHUD = function () {
    const k = state.kingdom;
    const res = App.getDisplayResources(k);

    if ($("#resPop")) $("#resPop").textContent = `${res.pop}/${res.popCap}`;
    if ($("#resFood")) $("#resFood").textContent = res.food.toLocaleString("en-US");
    if ($("#resFoodRate")) $("#resFoodRate").textContent = `+${res.foodRate}/h`;
    if ($("#resGold")) $("#resGold").textContent = res.gold.toLocaleString("en-US");
    if ($("#resGoldRate")) $("#resGoldRate").textContent = `+${res.goldRate}/h`;
    if ($("#resSoldiers")) $("#resSoldiers").textContent = res.soldiers.toLocaleString("en-US");
    if ($("#resTrophies")) $("#resTrophies").textContent = res.trophies.toLocaleString("en-US");

    if ($("#playerName")) $("#playerName").textContent = k ? kName(k) : (state.name || state.username || "尚未登入");
    if ($("#playerSubline")) {
      const rk = (k && App.getKingdomRankTier) ? App.getKingdomRankTier(state.playerId) : null;
      const tierText = rk && rk.tier ? `${rk.tier.icon} ${rk.tier.name}` : "";
      const clsText = state.username ? (state.className || "未分班") : "—";
      $("#playerSubline").textContent = tierText ? `${tierText} · ${clsText}` : clsText;
    }
    if ($("#territoryCount")) $("#territoryCount").textContent = String(res.tileCount);
    if ($("#streakCount")) $("#streakCount").textContent = String(k?.streak ?? 0);

    const gCount = (state.guilds?.my_guilds || []).length;
    if ($("#guildCountBadge")) $("#guildCountBadge").textContent = `${gCount}/${CONFIG.MAX_CUSTOM_GUILDS || 3}`;

    const unread = Number(k?.unread_battles ?? state.unreadBattles ?? 0);
    const unreadEl = $("#unreadBattlesBadge");
    if (unreadEl) {
      unreadEl.textContent = String(unread);
      unreadEl.style.display = unread > 0 ? "inline-flex" : "none";
    }

    const dot = $("#kingdomBannerDot");
    if (dot) dot.style.backgroundColor = kColor(k);

    const shieldEl = $("#shieldStatus");
    if (shieldEl) {
      const mins = getShieldMinutesLeft(k);
      if (mins > 0) {
        shieldEl.textContent = `🛡️ ${mins}分`;
        shieldEl.style.display = "inline-flex";
      } else {
        shieldEl.textContent = "";
        shieldEl.style.display = "none";
      }
    }

    const isAdmin = Boolean(state.playerId && state.role === "admin");
    const isTeacher = Boolean(state.playerId && state.role === "teacher");
    const isTeacherOrAdmin = isAdmin || isTeacher;
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.style.display = isAdmin ? "inline-flex" : "none";
    });
    document.querySelectorAll(".teacher-only").forEach((el) => {
      el.style.display = isTeacherOrAdmin ? "inline-flex" : "none";
    });

    const assignBadge = $("#assignmentBadge");
    if (assignBadge) {
      const unclaimed = (Array.isArray(state.assignments) ? state.assignments : []).filter((a) => !a.claimed_at).length;
      assignBadge.textContent = String(unclaimed);
      assignBadge.style.display = unclaimed > 0 ? "inline-flex" : "none";
    }

    const dailyClaimable = getDailyClaimableCount(k);
    const dailyQuestBadge = $("#dailyQuestBadge");
    if (dailyQuestBadge) {
      dailyQuestBadge.textContent = String(dailyClaimable);
      dailyQuestBadge.style.display = dailyClaimable > 0 ? "inline-flex" : "none";
    }

    const guildPendingBadge = $("#guildPendingBadge");
    if (guildPendingBadge) {
      const myGuilds = state.guilds?.my_guilds;
      let pendingCount = 0;
      if (Array.isArray(myGuilds)) {
        for (const g of myGuilds) {
          const props = Array.isArray(g.proposals) ? g.proposals : [];
          for (const p of props) {
            if (p.status === "pending" && !p.my_approved) pendingCount++;
          }
        }
      } else {
        pendingCount = Number(state.pendingProposals || 0);
      }
      guildPendingBadge.textContent = String(pendingCount);
      guildPendingBadge.style.display = pendingCount > 0 ? "inline-flex" : "none";
      const mobGB = $("#mobGuildBadge");
      if (mobGB) {
        mobGB.textContent = String(pendingCount);
        mobGB.style.display = pendingCount > 0 ? "inline-flex" : "none";
      }
    }

    const mobAB = $("#mobAssignBadge");
    if (mobAB) {
      const pendingAssign = (state.assignments || []).filter((a) => a && !a.claimed_at).length;
      mobAB.textContent = String(pendingAssign);
      mobAB.style.display = pendingAssign > 0 ? "inline-flex" : "none";
    }
    const mobMB = $("#mobMoreBadge");
    if (mobMB) {
      const unread = Number(state.unreadBattles || 0);
      mobMB.textContent = String(unread);
      mobMB.style.display = unread > 0 ? "inline-flex" : "none";
    }
    const menuAlertDot = $("#menuAlertDot");
    if (menuAlertDot) {
      const pendingA = (state.assignments || []).filter((a) => a && !a.claimed_at).length;
      const pendingG = Number($("#guildPendingBadge")?.textContent || 0);
      const unreadB = Number(state.unreadBattles || 0);
      menuAlertDot.style.display = (pendingA > 0 || pendingG > 0 || unreadB > 0) ? "block" : "none";
    }

    const badge = $("#roleBadge");
    if (badge) {
      if (state.playerId) {
        badge.textContent = isAdmin ? "👑 管理員" : isTeacher ? "👩‍🏫 教師" : "🏰 領主";
        badge.classList.toggle("admin", isAdmin);
        badge.classList.toggle("student", !isAdmin && !isTeacher);
      } else {
        badge.textContent = "未登入";
        badge.classList.remove("admin");
      }
    }
  };

  /* -------------------- 本機版本快取題庫系統（無更新時 0 重複下載） + 批次作答上傳 -------------------- */
  const QUIZ_CACHE_KEY = "hex_realm_quiz_cache_v1";
  let quizBankMem = { version: "", categories: [], questions: [] };
  const quizDeckByCat = Object.create(null);
  let quizSyncPromise = null;
  let pendingQuizAttempts = [];
  let flushingAttempts = false;

  function loadQuizCacheFromDisk() {
    if (quizBankMem.questions.length > 0) return quizBankMem;
    try {
      const raw = localStorage.getItem(QUIZ_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
          quizBankMem = {
            version: String(parsed.version || ""),
            categories: Array.isArray(parsed.categories) ? parsed.categories : [],
            questions: parsed.questions
          };
          if (quizBankMem.categories.length > 0 && (!state.categories || state.categories.length === 0)) {
            state.categories = quizBankMem.categories.slice();
          }
        }
      }
    } catch {}
    return quizBankMem;
  }

  function saveQuizCacheToDisk(version, categories, questions) {
    quizBankMem = {
      version: String(version || ""),
      categories: Array.isArray(categories) ? categories : [],
      questions: Array.isArray(questions) ? questions : []
    };
    for (const k in quizDeckByCat) delete quizDeckByCat[k];
    if (quizBankMem.categories.length > 0) state.categories = quizBankMem.categories.slice();
    try {
      localStorage.setItem(QUIZ_CACHE_KEY, JSON.stringify(quizBankMem));
    } catch {}
  }

  App.syncQuizBankCache = async function (serverVersion = "") {
    loadQuizCacheFromDisk();
    const targetVer = String(serverVersion || state.quizVersion || "").trim();
    // 只要本機已有同版本題庫，直接 0 網路請求、0 流量消耗！
    if (targetVer && quizBankMem.version === targetVer && quizBankMem.questions.length > 0) {
      return quizBankMem;
    }
    if (quizSyncPromise) return quizSyncPromise;
    quizSyncPromise = (async () => {
      try {
        const res = await App.api("get_quiz_bundle", { client_version: quizBankMem.version || "" });
        if (res.up_to_date && quizBankMem.questions.length > 0) {
          if (Array.isArray(res.categories) && res.categories.length > 0) {
            state.categories = res.categories;
          }
          return quizBankMem;
        }
        if (Array.isArray(res.questions) && res.questions.length > 0) {
          saveQuizCacheToDisk(res.quiz_version || targetVer, res.categories || [], res.questions);
        }
        return quizBankMem;
      } finally {
        quizSyncPromise = null;
      }
    })();
    return quizSyncPromise;
  };

  function drawFromLocalDeck(category, count) {
    const cat = String(category || "all").trim() || "all";
    const all = quizBankMem.questions || [];
    if (all.length === 0) return [];
    let filtered = cat === "all" ? all : all.filter((q) => q && q.category === cat);
    if (filtered.length === 0) filtered = all;

    let deck = quizDeckByCat[cat];
    if (!Array.isArray(deck)) {
      deck = [];
      quizDeckByCat[cat] = deck;
    }
    const out = [];
    const need = Math.max(1, Number(count || 5));
    while (out.length < need) {
      if (deck.length === 0) {
        // Fisher-Yates 洗牌，整輪刷完才重洗，避免重複抽題
        const fresh = filtered.slice();
        for (let i = fresh.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = fresh[i];
          fresh[i] = fresh[j];
          fresh[j] = tmp;
        }
        deck.push(...fresh);
      }
      out.push(deck.pop());
    }
    return out;
  }

  async function getQuestionsFast(category, count) {
    loadQuizCacheFromDisk();
    if (quizBankMem.questions.length === 0) {
      await App.syncQuizBankCache(state.quizVersion || "");
    }
    if (quizBankMem.questions.length > 0) {
      return { questions: drawFromLocalDeck(category, count), categories: quizBankMem.categories };
    }
    // 極端後備：若 bundle 失敗才退回舊 API
    const res = await App.api("get_questions", { category: category || "all", count: count || 5 });
    if (Array.isArray(res.categories)) state.categories = res.categories;
    return { questions: res.questions || [], categories: res.categories || [] };
  }

  async function flushQuizAttempts(useKeepalive = false) {
    if (pendingQuizAttempts.length === 0) return;
    if (flushingAttempts && !useKeepalive) return;
    const batch = pendingQuizAttempts.splice(0, 50);
    if (batch.length === 0) return;

    if (useKeepalive) {
      try {
        const headers = {
          "Content-Type": "application/json",
          "apikey": App.SUPABASE_PUBLISHABLE_KEY
        };
        if (state.token) headers["x-game-session"] = state.token;
        fetch(App.getApiUrl("record_quiz_attempts_batch"), {
          method: "POST",
          headers,
          body: JSON.stringify({ action: "record_quiz_attempts_batch", attempts: batch }),
          keepalive: true
        }).catch(() => {});
      } catch {}
      return;
    }

    flushingAttempts = true;
    try {
      const r = await App.api("record_quiz_attempts_batch", { attempts: batch });
      if (r && Array.isArray(r.assignments)) {
        state.assignments = r.assignments;
      }
      if (r && r.kingdom) {
        applyKingdomUpdate(r);
      } else {
        App.updateHUD();
      }
    } catch {
      // 失敗則放回佇列下次補傳
      pendingQuizAttempts.unshift(...batch);
    } finally {
      flushingAttempts = false;
    }
  }

  function recordQuizAttempt(questionId, correct) {
    if (!questionId) return;
    pendingQuizAttempts.push({ question_id: Number(questionId), correct: Boolean(correct) });
    // 每累積滿 5 題於背景靜默批次上傳，不中斷答題！
    if (pendingQuizAttempts.length >= 5) {
      flushQuizAttempts(false);
    }
  }

  // 關分頁／切 App 保底上傳未送出的答題紀錄與獎勵
  window.addEventListener("pagehide", () => {
    flushQuizAttempts(true);
    if (state.quiz && typeof state.quiz.onKeepaliveUnload === "function") {
      try { state.quiz.onKeepaliveUnload(); } catch {}
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushQuizAttempts(true);
    }
  });

  /* -------------------- 答題連擊慶祝特效（微粒子＋浮動獎勵＋連對膠囊） -------------------- */
  let quizComboStreak = 0;

  function triggerQuizSuccessJuice(anchorEl, rewardText) {
    quizComboStreak++;
    try { App.sfx?.correct?.(quizComboStreak); } catch (_) {}

    const target = anchorEl && anchorEl.getBoundingClientRect ? anchorEl : $("#modalDialog");
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.45;

    const layer = document.createElement("div");
    layer.className = "quiz-burst-layer";
    layer.style.left = `${cx}px`;
    layer.style.top = `${cy}px`;

    const palette = ["#10b981", "#3b82f6", "#f59e0b", "#34d399", "#60a5fa", "#fbbf24"];
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.25;
      const dist = 34 + Math.random() * 38;
      const p = document.createElement("i");
      p.className = "qb-dot";
      p.style.background = palette[i % palette.length];
      p.style.setProperty("--dx", `${(Math.cos(ang) * dist).toFixed(1)}px`);
      p.style.setProperty("--dy", `${(Math.sin(ang) * dist - 14).toFixed(1)}px`);
      layer.appendChild(p);
    }

    const labelParts = [];
    if (quizComboStreak >= 2) labelParts.push(`🔥 連對 ×${quizComboStreak}`);
    if (rewardText) labelParts.push(rewardText);
    if (labelParts.length > 0) {
      const pop = document.createElement("div");
      pop.className = "qb-pop";
      pop.textContent = labelParts.join(" · ");
      layer.appendChild(pop);
    }

    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 820);
  }

  function resetQuizCombo() {
    quizComboStreak = 0;
  }

  function renderQuizAudioBar(audioUrl) {
    const url = String(audioUrl || "").trim();
    if (!url) return "";
    const hasMic = Boolean(App.speech && App.speech.isSupported());
    return `
      <div class="quiz-audio-bar">
        <button type="button" class="quiz-audio-btn" id="btnQuizAudio" data-audio-url="${esc(url)}">
          <span class="qa-icon" aria-hidden="true">▶</span>
          <span class="qa-label">播放台語語音</span>
          <span class="qa-bars" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        ${hasMic ? `<button type="button" class="quiz-speech-btn" id="btnQuizSpeech" data-audio-url="${esc(url)}">🎙️ 跟讀打分</button>` : ""}
        <span class="qa-hint">按 R 重聽</span>
      </div>
      <div id="quizSpeechArea"></div>
    `;
  }

  function renderSpeechScoreHtml(res, myBlobUrl) {
    const cls = res.passed ? "pass" : "fail";
    const badge = res.passed
      ? `<span class="pill ok">✓ 發音過關</span>`
      : `<span class="pill warn">再試一次（滿 ${App.speech?.PASS_SCORE || 65} 分過關）</span>`;
    return `
      <div class="speech-score-card ${cls}">
        <div class="speech-score-top">
          <div><span class="speech-score-num">${res.score}</span> <small style="color:#64748b;font-weight:700">/ 100 分</small></div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            ${myBlobUrl ? `<button type="button" class="secondary sm-btn" data-replay-mine="${esc(myBlobUrl)}" style="padding:3px 9px;font-size:12px">▶ 聽我唸的</button>` : ""}
            ${badge}
          </div>
        </div>
        <div class="speech-sub-grid">
          <div class="speech-sub-item">咬字 ${res.mfccScore}分<div class="speech-sub-bar"><i style="width:${res.mfccScore}%"></i></div></div>
          <div class="speech-sub-item">聲調 ${res.toneScore}分<div class="speech-sub-bar"><i style="width:${res.toneScore}%"></i></div></div>
          <div class="speech-sub-item">節奏 ${res.rhythmScore}分<div class="speech-sub-bar"><i style="width:${res.rhythmScore}%"></i></div></div>
        </div>
        <div class="speech-feedback">${esc(res.feedback || "")}</div>
      </div>
    `;
  }

  function bindQuizAudio(audioUrl, autoPlay = true) {
    App.quizAudio?.stop?.();
    App.speech?.cancel?.();
    const url = String(audioUrl || "").trim();
    if (!url) return;
    const btn = $("#btnQuizAudio");
    if (!btn) return;
    btn.onclick = () => App.quizAudio?.play?.(url, btn);
    if (autoPlay) {
      setTimeout(() => {
        if (document.body.contains(btn)) App.quizAudio?.play?.(url, btn);
      }, 120);
    }

    const spBtn = $("#btnQuizSpeech");
    const spArea = $("#quizSpeechArea");
    if (spBtn && spArea && App.speech) {
      App.speech.preloadRef(url);
      let recHandle = null;
      spBtn.onclick = async () => {
        if (recHandle) {
          spBtn.disabled = true;
          spBtn.textContent = "⏳ 比對發音中…";
          try {
            const blob = await recHandle.stop();
            recHandle = null;
            const res = await App.speech.evaluateBlob(blob, url);
            const myUrl = URL.createObjectURL(blob);
            spArea.innerHTML = renderSpeechScoreHtml(res, myUrl);
            const rep = spArea.querySelector("[data-replay-mine]");
            if (rep) rep.onclick = () => App.quizAudio?.play?.(myUrl, rep);
            if (res.passed) triggerQuizSuccessJuice(spBtn, `🎙️ ${res.score} 分過關`);
          } catch (err) {
            App.toast?.(err.message || "語音比對失敗", "error");
            spArea.innerHTML = "";
          } finally {
            spBtn.classList.remove("recording");
            spBtn.textContent = "🎙️ 再唸一次";
            spBtn.disabled = false;
          }
          return;
        }
        try {
          spArea.innerHTML = `<div class="speech-meter-wrap"><div class="speech-meter-fill" id="quizMicMeter"></div></div>`;
          const meter = $("#quizMicMeter");
          recHandle = await App.speech.startRecording({
            maxMs: 6500,
            onLevel: (lvl) => {
              if (meter) meter.style.width = `${Math.max(4, Math.round(lvl * 100))}%`;
            }
          });
          spBtn.classList.add("recording");
          spBtn.textContent = "⏹ 唸完點此評分";
        } catch (err) {
          recHandle = null;
          spArea.innerHTML = "";
          App.toast?.(err.message || "無法開啟麥克風", "warn");
        }
      };
    }
  }

  // 全域答題鍵盤快捷鍵（1~6 / A~F 選選項、R 重聽語音、Enter / Space 進下一題）
  document.addEventListener("keydown", (e) => {
    const modal = $("#modal");
    if (!modal || modal.classList.contains("hidden") || !modal.classList.contains("show")) return;
    if (!modal.querySelector(".quiz-clean")) return;
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    const key = String(e.key || "").toLowerCase();
    if (key === "r") {
      const audioBtn = modal.querySelector("#btnQuizAudio");
      if (audioBtn) {
        e.preventDefault();
        audioBtn.click();
      }
      return;
    }

    let optIdx = -1;
    if (key >= "1" && key <= "6") optIdx = Number(key) - 1;
    else if (key >= "a" && key <= "f") optIdx = key.charCodeAt(0) - 97;

    if (optIdx >= 0) {
      const opts = modal.querySelectorAll(".quiz-opt:not(:disabled)");
      if (opts && opts[optIdx]) {
        e.preventDefault();
        opts[optIdx].click();
      }
      return;
    }

    if (key === "enter" || key === " ") {
      const nextIds = ["#hqNext", "#gateNext", "#spNext", "#sqNext"];
      for (let i = 0; i < nextIds.length; i++) {
        const nb = modal.querySelector(nextIds[i]);
        if (nb && nb.style.display !== "none" && !nb.disabled) {
          e.preventDefault();
          nb.click();
          return;
        }
      }
    }
  });

  let syncingBusyTiles = false;
  let lastBusySyncAt = 0;

  function getBusyActionLabel(tile) {
    const action = tile?.busy_action || "";
    if (action === "expand") return "🌱 開墾領土中";
    if (action === "build") {
      const targetType = tile.busy_type || tile.pending_type || tile.type;
      const cfg = getFacilityCfg(targetType);
      return `🔨 建造「${cfg.name}」中`;
    }
    if (action === "upgrade") {
      const cfg = getFacilityCfg(tile.type);
      const nextLv = Number(tile.busy_target_lv || tile.target_lv || (Number(tile.lv || 1) + 1));
      return `⬆️ 升級「${cfg.name}」→ Lv.${nextLv}`;
    }
    if (!tile?.type || tile.type === "empty") return "🌱 開墾領土中";
    return `🔨 施工「${getFacilityCfg(tile.type).name}」中`;
  }

  App.tickResources = function () {
    if (!state.playerId || !state.kingdom) return;
    App.updateHUD();
    if (state.siege) updateSiegeBar();

    const tiles = state.kingdom.tiles || {};
    let hasActiveBusy = false;
    let hasExpiredBusy = false;
    const now = Date.now();

    for (const tk in tiles) {
      if (!Object.prototype.hasOwnProperty.call(tiles, tk)) continue;
      const t = tiles[tk];
      if (!t || !t.busy_until) continue;
      const ms = Date.parse(t.busy_until) - now;
      if (ms > 0) hasActiveBusy = true;
      else hasExpiredBusy = true;
    }

    const countdownEl = $("#tileCountdown");
    if (countdownEl && state.selected) {
      const selKey = countdownEl.dataset.tileKey || App.tileKey(state.selected.q, state.selected.r);
      const selTile = tiles[selKey];
      const remSec = App.getTileBusyRemaining(selTile);
      countdownEl.textContent = App.formatDuration(remSec);
      const spBtn = $("#actSpeedupTile");
      if (spBtn && remSec > 0) {
        const qNeed = Math.max(1, Math.ceil(remSec / (CONFIG.QUIZ_SPEEDUP_SEC || 60)));
        spBtn.textContent = `⚡ 答題加速完工（需 ${qNeed} 題 · 每題省 1 分）`;
      }
    }

    if (hasActiveBusy && App.renderMap && !state.siege && (!App.getRenderMode || App.getRenderMode() !== "3d")) {
      App.renderMap();
    }

    if (hasExpiredBusy && !syncingBusyTiles && (now - lastBusySyncAt > 3000)) {
      syncingBusyTiles = true;
      lastBusySyncAt = now;
      App.api("sync_kingdom")
        .then((res) => {
          applyKingdomUpdate(res);
          const card = $("#sectorCard");
          if (state.selected && card && !card.classList.contains("hidden")) {
            App.openTileCard(state.selected.q, state.selected.r);
          }
        })
        .catch(() => {})
        .finally(() => {
          syncingBusyTiles = false;
        });
    }
  };

  App.handleClaimSync = async function () {
    const btn = $("#btnClaimSync");
    if (btn) btn.disabled = true;
    try {
      let res;
      try {
        res = await App.api("sync_kingdom");
      } catch {
        await App.loadWorldKingdoms();
        res = { kingdom: state.kingdom };
      }
      applyKingdomUpdate(res);
      if (btn) {
        const old = btn.textContent;
        btn.textContent = "✅";
        setTimeout(() => { btn.textContent = old; }, 1000);
      }
    } catch (err) {
      (App.toast || alert)(err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  /* -------------------- 領地相鄰檢查 -------------------- */
  App.isAdjacentToMyKingdom = function (q, r) {
    if (!state.playerId) return false;
    const idx = App.tileOwnerIndex || {};
    return EDGE_DIRS.some(([dq, dr]) => idx[App.tileKey(q + dq, r + dr)] === state.playerId);
  };

  /* -------------------- 底部領地操作卡 (openTileCard / closeTileCard) -------------------- */
  App.closeTileCard = function () {
    state.selected = null;
    const card = $("#sectorCard");
    if (card) card.classList.add("hidden");
    if (App.renderMap) App.renderMap();
  };
  App.closeSectorCard = App.closeTileCard;

  App.openTileCard = function (q, r) {
    if (!state.playerId) return;
    if (state.siege) {
      App.selectSiegeTarget(q, r);
      return;
    }

    App.sfx?.click?.();
    state.selected = { q, r };
    if (App.renderMap) App.renderMap();

    const tk = App.tileKey(q, r);
    const ownerId = (App.tileOwnerIndex || {})[tk] || null;
    const terrain = App.getTerrain(q, r);
    const tCfg = getTerrainCfg(terrain);

    // Case A: 我的領地
    if (ownerId === state.playerId && state.kingdom) {
      const tile = (state.kingdom.tiles || {})[tk] || { type: "empty", lv: 1 };
      const type = tile.type || "empty";
      const lv = Math.max(1, Math.min(5, Number(tile.lv || 1)));
      const fCfg = getFacilityCfg(type);
      const hp = Number(tile.hp || getFacilityHp(type, lv));
      const stats = App.computeKingdomStats(state.kingdom);
      const remSec = App.getTileBusyRemaining(tile);
      const T = App.TIERS || {};

      let prodText = "";
      if (type === "farm") {
        const arr = terrain === "wheat" ? (T.farmWheat || []) : (T.farmNormal || []);
        prodText = `糧 +${arr[lv] || 25}/h`;
      } else if (type === "mine") {
        const arr = terrain === "gold_vein" ? (T.mineGold || []) : (T.mineNormal || []);
        prodText = `金 +${arr[lv] || 22}/h`;
      } else if (type === "house") {
        prodText = `人口 +${(T.housePop || [])[lv] || 20}`;
      } else if (type === "barracks") {
        const bRange = App.getBarracksRange ? App.getBarracksRange(lv) : 2;
        prodText = `駐防 ${bRange}格 · 徵兵 +${(T.barracksBonus || [])[lv] || 4}/題`;
      } else if (type === "tower") {
        prodText = `箭塔 ${getTowerDmg(lv)}傷 · 2格`;
      } else if (type === "wall") {
        prodText = `高耐久防線`;
      }

      const buildMin = Math.round((CONFIG.BUILD_TIME_SEC || 120) / 60);
      const BUILD_TAGS = {
        house: "人口 +20→+850",
        farm: terrain === "wheat" ? "糧 +35→+1700/h" : "糧 +25→+1200/h",
        mine: terrain === "gold_vein" ? "金 +32→+1600/h" : "金 +22→+1100/h",
        barracks: "駐防 2~5格 · 徵兵",
        wall: `耐久 ${getFacilityHp("wall", 1)}→4500`,
        tower: "射程 2格 · 4→85傷"
      };

      const facIco = (t, cls) => (App.facilityIcon ? App.facilityIcon(t, cls) : getFacilityCfg(t).icon);
      const resIco = (n, cls) => (App.icon ? App.icon(n, cls) : "");

      let bodyHtml = `
        <div class="sector-head">
          <h3 class="ico-heading">${facIco(type, "ui-ico-hd")}<span>${esc(fCfg.name)}${type !== "empty" ? ` <small>Lv.${lv}</small>` : ""} <small>(${q}, ${r})</small></span></h3>
          <span class="pill ${remSec > 0 ? "warn" : "ok"}">${remSec > 0 ? "⏳ 施工中" : "我的領地"}</span>
        </div>
        <div class="sector-meta">
          <span class="pill student">${tCfg.icon} ${esc(tCfg.name)}</span>
          ${type !== "empty" ? `<span class="pill ok">🛡️ ${hp} HP</span>` : ""}
          ${prodText ? `<span class="pill student">${esc(prodText)}</span>` : ""}
        </div>
      `;

      if (remSec > 0) {
        const qNeed = Math.max(1, Math.ceil(remSec / (CONFIG.QUIZ_SPEEDUP_SEC || 60)));
        bodyHtml += `
          <div class="busy-box">
            <div class="busy-row">
              <span class="busy-label">${esc(getBusyActionLabel(tile))}</span>
              <b id="tileCountdown" class="busy-timer" data-tile-key="${esc(tk)}">${App.formatDuration(remSec)}</b>
            </div>
            <button type="button" class="primary busy-cta" id="actSpeedupTile">⚡ 答題加速完工（需 ${qNeed} 題 · 每題省 1 分）</button>
          </div>
        `;
      } else if (type === "empty") {
        const curRes = App.getDisplayResources(state.kingdom);
        const cards = BUILDABLE_TYPES.map((bType) => {
          const b = getFacilityCfg(bType);
          const tag = BUILD_TAGS[bType] || "";
          const fNeed = Number(b.food || 0);
          const gNeed = Number(b.gold || 0);
          const fCls = curRes.food >= fNeed ? "cost-ok" : "cost-lack";
          const gCls = curRes.gold >= gNeed ? "cost-ok" : "cost-lack";
          return `
            <button type="button" class="facility-btn" data-build-type="${bType}">
              <div class="fac-top">${facIco(bType, "ui-ico-fac")}<b>${esc(b.name)}</b></div>
              ${tag ? `<div class="fac-tag">${esc(tag)}</div>` : ""}
              <div class="fac-cost"><span class="${fCls}">${resIco("food", "ui-ico-xs")}${fNeed}</span> <span class="${gCls}">${resIco("gold", "ui-ico-xs")}${gNeed}</span> · ⏱️${buildMin}分</div>
            </button>
          `;
        }).join("");
        bodyHtml += `<div class="facility-grid">${cards}</div>`;
      } else {
        let actionsHtml = "";
        if (lv < (fCfg.maxLv || 5)) {
          const curRes = App.getDisplayResources(state.kingdom);
          const nextLv = lv + 1;
          const upCost = App.getUpgradeCost(type, nextLv);
          const fLack = Math.max(0, upCost.food - curRes.food);
          const gLack = Math.max(0, upCost.gold - curRes.gold);
          const fHtml = `<span class="${fLack === 0 ? "cost-ok" : "cost-lack"}">${resIco("food", "ui-ico-xs")} ${upCost.food.toLocaleString()}${fLack > 0 ? ` (缺${fLack.toLocaleString()})` : ""}</span>`;
          const gHtml = `<span class="${gLack === 0 ? "cost-ok" : "cost-lack"}">${resIco("gold", "ui-ico-xs")} ${upCost.gold.toLocaleString()}${gLack > 0 ? ` (缺${gLack.toLocaleString()})` : ""}</span>`;
          const durSec = App.getUpgradeDurationSec(type, nextLv);
          const durMin = Math.round(durSec / 60);
          const qEst = Math.max(1, Math.ceil(durSec / (CONFIG.QUIZ_SPEEDUP_SEC || 60)));
          const statRows = App.getFacilityStatRows(type, lv, terrain);
          const diffRowsHtml = statRows.map((row) => {
            const unitSuffix = row.unit ? ` ${esc(row.unit)}` : "";
            return `
              <div class="diff-row">
                <span class="diff-label">${esc(row.label)}</span>
                <span class="diff-val"><span>${esc(row.cur)}${unitSuffix}</span> <span class="diff-arrow">→</span> <b class="diff-up">${esc(row.next)}${unitSuffix}</b></span>
              </div>
            `;
          }).join("");

          const reqQ = App.getUpgradeQuizReq ? App.getUpgradeQuizReq(type, nextLv) : (nextLv * 12);
          const progKey = `upg_${tk}_${type}_${nextLv}`;
          const savedDone = getActionQuizProgress(progKey);
          bodyHtml += `
            <div class="upgrade-diff">
              <div class="upgrade-diff-head">
                <b>升級至 Lv.${nextLv}</b>
                <span class="upgrade-diff-cost">${fHtml} &nbsp;${gHtml}</span>
              </div>
              <div class="upgrade-diff-time">📚 動工累積 ${savedDone}/${reqQ} 題（可分次） · ⏱️ 施工 ${durMin} 分</div>
              <div class="upgrade-diff-rows">${diffRowsHtml}</div>
            </div>
          `;
          const upLabel = savedDone > 0
            ? `📚 繼續答題升級 Lv.${nextLv}（${savedDone}/${reqQ} 題）`
            : `📚 累積 ${reqQ} 題升級 Lv.${nextLv}（可分次）`;
          actionsHtml += `<button type="button" class="primary" id="actUpgradeTile">${upLabel}</button>`;
        } else {
          actionsHtml += `<button type="button" class="secondary" disabled>✨ 已滿級 Lv.5</button>`;
        }
        if (type === "barracks") {
          actionsHtml += `<button type="button" class="emerald-btn" id="actBarracksQuizRecruit">⚔️ 答題徵兵 (+${stats.quizSoldiersPerCorrect}/題)</button>`;
        }
        if (type !== "capital") {
          actionsHtml += `<button type="button" class="danger" id="actDemolishTile">🗑️ 拆除</button>`;
        }
        bodyHtml += `<div class="sector-actions">${actionsHtml}</div>`;
      }

      $("#sectorCardBody").innerHTML = bodyHtml;
      $("#sectorCard").classList.remove("hidden");

      const spBtn = $("#actSpeedupTile");
      if (spBtn) spBtn.onclick = () => App.openSpeedupQuizModal(q, r, tile);
      document.querySelectorAll("[data-build-type]").forEach((btn) => {
        btn.onclick = () => handleBuildTile(q, r, btn.dataset.buildType, btn);
      });
      const upBtn = $("#actUpgradeTile");
      if (upBtn) upBtn.onclick = () => handleUpgradeTile(q, r, upBtn);
      const demBtn = $("#actDemolishTile");
      if (demBtn) demBtn.onclick = () => handleDemolishTile(q, r);
      const barRecBtn = $("#actBarracksQuizRecruit");
      if (barRecBtn) barRecBtn.onclick = () => App.openHomeQuizModal();
      return;
    }

    // Case B: 無人相鄰陸地（非水域）
    if (!ownerId) {
      const isWater = terrain === "water";
      const adjacent = !isWater && App.isAdjacentToMyKingdom(q, r);
      const tileCount = Object.keys(state.kingdom?.tiles || {}).length;
      const cost = App.getExpandCost(tileCount, false);
      const expMin = Math.round((CONFIG.EXPAND_TIME_SEC || 180) / 60);

      let actionsHtml = "";
      if (isWater) {
        actionsHtml = `<button type="button" class="secondary" disabled>🌊 海域無法擴張</button>`;
      } else if (!adjacent) {
        actionsHtml = `<button type="button" class="secondary" disabled>🔒 需相鄰己方領地</button>`;
      } else {
        const expDone = getActionQuizProgress(`exp_${tk}`);
        actionsHtml = `<button type="button" class="primary" id="actExpandQuiz">${expDone > 0 ? `📚 繼續擴張（${expDone}/3 題）` : `📚 累積 3 題擴張`}（${expMin} 分 · 🌾${cost.food} 🪙${cost.gold}）</button>`;
        if (App.speech && App.speech.isSupported()) {
          actionsHtml += `<button type="button" class="emerald-btn" id="actExpandSpeech">🎙️ 唸台語過關擴張（1句抵3題）</button>`;
        }
      }

      $("#sectorCardBody").innerHTML = `
        <div class="sector-head">
          <h3>${tCfg.icon} ${esc(tCfg.name)} <small>(${q}, ${r})</small></h3>
          <span class="pill student">${isWater ? "海洋" : "無主地"}</span>
        </div>
        <div class="sector-actions">${actionsHtml}</div>
      `;
      $("#sectorCard").classList.remove("hidden");

      const quizBtn = $("#actExpandQuiz");
      if (quizBtn) quizBtn.onclick = () => handleExpandTile(q, r, quizBtn);
      const speechBtn = $("#actExpandSpeech");
      if (speechBtn) speechBtn.onclick = () => openSpeechExpandModal(q, r);
      return;
    }

    // Case C: 其他王國領地
    const enemy = App.worldKingdoms?.[ownerId];
    const enemyName = kName(enemy);
    const enemyClass = enemy?.class_name || "未分班";
    const enemyTrophies = Number(enemy?.trophies || 0);
    const enemyTiles = Object.keys(enemy?.tiles || {}).length;
    const isAlly = App.isAlly(ownerId);
    const shieldMins = getShieldMinutesLeft(enemy);
    const allyDefBonus = Math.max(0, Number(enemy?.ally_defense_bonus || 0));
    const tile = enemy?.tiles?.[tk];
    const fCfg = tile ? getFacilityCfg(tile.type || "empty") : getFacilityCfg("empty");
    const eCapQ = Number(enemy?.capital_q ?? enemy?.home_q ?? 0);
    const eCapR = Number(enemy?.capital_r ?? enemy?.home_r ?? 0);
    const covBar = !isAlly ? findCoveringBarracks(enemy?.tiles || {}, q, r, null, eCapQ, eCapR) : null;
    const covTag = !isAlly
      ? (covBar
        ? (covBar.isCapitalGuard
          ? `<span class="pill warn">👑 首都近衛駐守</span>`
          : `<span class="pill warn">⚔️ 兵營駐防範圍內（會出兵）</span>`)
        : `<span class="pill ok">✅ 無兵營覆蓋（不會出守軍）</span>`)
      : "";

    let actionHtml = "";
    if (isAlly) {
      actionHtml = `<button type="button" class="secondary" disabled>🤝 盟友</button>`;
    } else if (shieldMins > 0) {
      actionHtml = `<button type="button" class="secondary" disabled>🛡️ 護盾中 (${shieldMins}分)</button>`;
    } else {
      actionHtml = `<button type="button" class="danger" id="actStartSiege">⚔️ 指定攻打此地 (${q},${r})</button>`;
    }

    const enemyFacIco = App.facilityIcon ? App.facilityIcon(tile?.type || "empty", "ui-ico-hd") : fCfg.icon;
    const enemyBadgeIco = App.facilityIcon ? App.facilityIcon(tile?.type || "empty", "ui-ico-xs") : fCfg.icon;
    $("#sectorCardBody").innerHTML = `
      <div class="sector-head">
        <h3 class="ico-heading">${enemyFacIco}<span>${esc(enemyName)} <small>(${q}, ${r})</small></span></h3>
        ${isAlly ? `<span class="pill ok">🤝 盟友</span>` : `<span class="pill warn">🚩 敵國</span>`}
      </div>
      <div class="sector-meta">
        <span class="pill student">${esc(enemyClass)}</span>
        <span class="pill student">${App.icon ? App.icon("trophies", "ui-ico-xs") : "🏆"} ${enemyTrophies}</span>
        <span class="pill student">⬡ ${enemyTiles}</span>
        ${tile?.type && tile.type !== "empty" ? `<span class="pill student">${enemyBadgeIco} ${esc(fCfg.name)} Lv.${tile.lv || 1}</span>` : `<span class="pill student">🌿 領地空地 (60 HP)</span>`}
        ${covTag}
        ${shieldMins > 0 ? `<span class="pill ok">🛡️ ${shieldMins}分</span>` : ""}
        ${!isAlly && allyDefBonus > 0 ? `<span class="pill ok">🛡️ 聯防 +${allyDefBonus}兵</span>` : ""}
      </div>
      <div class="sector-actions">${actionHtml}</div>
    `;
    $("#sectorCard").classList.remove("hidden");

    const siegeBtn = $("#actStartSiege");
    if (siegeBtn) siegeBtn.onclick = () => App.startSiege(ownerId, { targetQ: q, targetR: r });
  };
  App.openSectorCard = (cellOrQ, r) => {
    if (cellOrQ && typeof cellOrQ === "object") App.openTileCard(cellOrQ.q, cellOrQ.r);
    else App.openTileCard(cellOrQ, r);
  };

  /* -------------------- 答題加速完工 (openSpeedupQuizModal — 0ms 本地秒刷 + 批次結算) -------------------- */
  App.openSpeedupQuizModal = async function (q, r, initialTile) {
    const tk = App.tileKey(q, r);
    const getLiveTile = () => (state.kingdom?.tiles || {})[tk] || initialTile || {};
    const stepSec = CONFIG.QUIZ_SPEEDUP_SEC || 60;
    let autoCloseTimer = null;
    const clearAutoClose = () => {
      if (autoCloseTimer) {
        clearTimeout(autoCloseTimer);
        autoCloseTimer = null;
      }
    };

    const session = {
      questions: [],
      index: 0,
      answered: false,
      pendingSpeedups: 0,
      flushing: false,
      completed: false,
      onClose: null,
      onKeepaliveUnload: null
    };
    state.quiz = session;

    function getProjectedRemSec() {
      const baseRem = App.getTileBusyRemaining(getLiveTile());
      return Math.max(0, baseRem - session.pendingSpeedups * stepSec);
    }

    async function flushSpeedups(silent = false) {
      if (session.pendingSpeedups <= 0 || session.flushing) return null;
      session.flushing = true;
      const count = session.pendingSpeedups;
      session.pendingSpeedups = 0;
      try {
        const res = await App.api("speedup_tile", { q, r, tile_key: tk, correct_count: count });
        applyKingdomUpdate(res);
        if (res.completed || App.getTileBusyRemaining(getLiveTile()) <= 0) {
          session.completed = true;
        }
        return res;
      } catch (err) {
        session.pendingSpeedups += count;
        if (!silent) (App.toast || alert)(err.message || "加速套用失敗");
        return null;
      } finally {
        session.flushing = false;
      }
    }

    session.onClose = () => {
      clearAutoClose();
      flushSpeedups(true);
      flushQuizAttempts(false);
    };
    session.onKeepaliveUnload = () => {
      if (session.pendingSpeedups > 0 && state.token) {
        const count = session.pendingSpeedups;
        session.pendingSpeedups = 0;
        fetch(App.getApiUrl("speedup_tile"), {
          method: "POST",
          headers: { "Content-Type": "application/json", "apikey": App.SUPABASE_PUBLISHABLE_KEY, "x-game-session": state.token },
          body: JSON.stringify({ action: "speedup_tile", q, r, tile_key: tk, correct_count: count }),
          keepalive: true
        }).catch(() => {});
      }
    };

    async function loadBatch() {
      clearAutoClose();
      const remSec = getProjectedRemSec();
      if (remSec <= 0) {
        await flushSpeedups(true);
        App.closeModal();
        App.openTileCard(q, r);
        return;
      }
      const qNeed = Math.max(1, Math.ceil(remSec / stepSec));
      const fetchCount = Math.min(10, Math.max(5, qNeed));
      try {
        const res = await getQuestionsFast(state.category || "all", fetchCount);
        session.questions = res.questions || [];
        session.index = 0;
        session.answered = false;
        if (!session.questions.length) {
          App.openModal("⚡ 答題加速完工", `<p class="info-text">目前此分類尚無題目，請切換分類或請管理員匯入題庫。</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
          return;
        }
        renderQuestion();
      } catch (err) {
        App.openModal("無法載入題目", `<p class="info-text">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
      }
    }

    function renderQuestion() {
      const liveTile = getLiveTile();
      const remSec = getProjectedRemSec();
      const qNeed = Math.max(1, Math.ceil(remSec / stepSec));
      const item = session.questions[session.index];
      session.answered = false;

      const letters = "ＡＢＣＤＥＦ";
      const optsHtml = (item.options || []).map((opt, idx) =>
        `<button type="button" class="quiz-opt" data-sp-opt="${idx}">${letters[idx] || idx + 1}． ${esc(opt)}</button>`
      ).join("");

      App.openModal("⚡ 答題加速完工", `
        <div class="quiz-clean">
          <div class="quiz-meta">
            <span>${esc(getBusyActionLabel(liveTile))}</span>
            <span id="spRemMeta">剩餘 <b>${App.formatDuration(remSec)}</b> · 還需 <b>${qNeed}</b> 題</span>
          </div>
          <div style="font-size:13px;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:8px 12px;margin-bottom:12px;font-weight:600">
            每答對 1 題立即縮短 <b>1 分鐘</b> 施工時間（零等待連刷，每 5 題或完工自動同步）
          </div>
          ${renderQuizAudioBar(item.audio_url)}
          <div class="quiz-question">${esc(item.question)}</div>
          <div class="quiz-options">${optsHtml}</div>
          <div id="spFeedback" style="font-weight:800;margin-top:10px"></div>
          <div id="spExplain" class="quiz-explain" style="display:none"></div>
          <div id="spActions" style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px">
            <button type="button" class="secondary" id="spClose">套用加速並離開</button>
            <button type="button" class="primary" id="spNext" style="display:none">下一題加速 →</button>
          </div>
          <div class="quiz-kbd-hint">快捷鍵：1～4 選答案 · ${item.audio_url ? "R 重聽語音 · " : ""}Enter 下一題</div>
        </div>
      `);
      state.quiz = session;
      bindQuizAudio(item.audio_url, true);

      const closeBtn = $("#spClose");
      if (closeBtn) {
        closeBtn.onclick = async () => {
          clearAutoClose();
          await flushSpeedups(true);
          flushQuizAttempts(false);
          App.closeModal();
          App.openTileCard(q, r);
        };
      }

      const nextBtn = $("#spNext");
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (session.index + 1 < session.questions.length) {
            session.index++;
            renderQuestion();
          } else {
            loadBatch();
          }
        };
      }

      document.querySelectorAll("[data-sp-opt]").forEach((btn) => {
        btn.onclick = async () => {
          if (session.answered) return;
          session.answered = true;
          const pick = Number(btn.dataset.spOpt);
          const correct = Number(item.correct_index);
          const good = pick === correct;
          if (good) triggerQuizSuccessJuice(btn, "⚡ 施工 -1 分鐘");
          else { resetQuizCombo(); App.sfx?.wrong?.(); }
          recordQuizAttempt(item.id, good);

          document.querySelectorAll("[data-sp-opt]").forEach((b, i) => {
            b.disabled = true;
            if (i === correct) b.classList.add("correct");
            if (i === pick && !good) b.classList.add("wrong");
          });

          if (item.explanation) {
            const exEl = $("#spExplain");
            if (exEl) {
              exEl.textContent = `解析：${item.explanation}`;
              exEl.style.display = "block";
            }
          }

          const fb = $("#spFeedback");
          if (good) {
            session.pendingSpeedups++;
            const newRem = getProjectedRemSec();
            if (newRem <= 0) {
              fb.style.color = "#16a34a";
              fb.textContent = "✓ 加速歸零！正在完工啟用設施…";
              await flushSpeedups(false);
              flushQuizAttempts(false);
              const metaEl = $("#spRemMeta");
              if (metaEl) metaEl.innerHTML = `<b style="color:#16a34a">🎉 施工完成！</b>`;
              fb.textContent = "🎉 施工完成！設施已立即啟用！";
              if (closeBtn) closeBtn.style.display = "none";
              if (nextBtn) {
                nextBtn.textContent = "完成";
                nextBtn.style.display = "inline-flex";
                nextBtn.onclick = () => {
                  clearAutoClose();
                  App.closeModal();
                  App.openTileCard(q, r);
                };
              }
              App.openTileCard(q, r);
              if (App.renderMap) App.renderMap();
              autoCloseTimer = setTimeout(() => {
                autoCloseTimer = null;
                App.closeModal();
                App.openTileCard(q, r);
              }, 1000);
            } else {
              const newQNeed = Math.max(1, Math.ceil(newRem / stepSec));
              const metaEl = $("#spRemMeta");
              if (metaEl) metaEl.innerHTML = `剩餘 <b>${App.formatDuration(newRem)}</b> · 還需 <b>${newQNeed}</b> 題`;
              fb.style.color = "#16a34a";
              fb.textContent = `⚡ 答對！剩餘時間 -1 分鐘（目前剩餘 ${App.formatDuration(newRem)}）`;
              if (nextBtn) nextBtn.style.display = "inline-flex";
              // 每累積 5 題在背景靜默同步一次，不卡答題手感！
              if (session.pendingSpeedups >= 5) {
                flushSpeedups(true);
              }
            }
          } else {
            fb.style.color = "#64748b";
            fb.textContent = "未答對（零懲罰），看完解析後可繼續答下一題。";
            if (nextBtn) nextBtn.style.display = "inline-flex";
          }
        };
      });
    }

    await loadBatch();
  };

  /* -------------------- 動工前可分次累積進度儲存 -------------------- */
  function actionProgressStoreKey() {
    return `hex_realm_act_prog_v1_${state.playerId || "guest"}`;
  }
  function loadActionProgressMap() {
    try {
      const raw = localStorage.getItem(actionProgressStoreKey());
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === "object" ? obj : {};
    } catch { return {}; }
  }
  function getActionQuizProgress(progKey) {
    if (!progKey) return 0;
    return Math.max(0, Number(loadActionProgressMap()[progKey] || 0));
  }
  function setActionQuizProgress(progKey, count) {
    if (!progKey) return;
    try {
      const map = loadActionProgressMap();
      if (count <= 0) delete map[progKey];
      else map[progKey] = Math.floor(count);
      localStorage.setItem(actionProgressStoreKey(), JSON.stringify(map));
    } catch {}
  }

  /* -------------------- 動工前多題審批閘門（支援分次累積！） -------------------- */
  function runActionQuiz(actionTitle, actionSummary, requiredCorrect, onSuccess, progKey = "") {
    const req = Math.max(1, Number(requiredCorrect || 1));
    let passed = progKey ? Math.min(req, getActionQuizProgress(progKey)) : 0;
    let pool = [];
    let idx = 0;

    // 若之前已分次累積滿題數，直接執行開工！
    if (passed >= req) {
      Promise.resolve(onSuccess()).then(() => {
        if (progKey) setActionQuizProgress(progKey, 0);
      }).catch((err) => (App.toast || alert)(err?.message || "動工失敗"));
      return;
    }

    async function fetchMore() {
      try {
        const res = await getQuestionsFast(state.category || "all", Math.min(12, Math.max(6, req - passed + 2)));
        pool = res.questions || [];
        idx = 0;
        if (!pool.length) {
          App.openModal(actionTitle, `<p class="info-text">目前題庫沒有可用題目，請管理員先匯入題庫。</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
          return;
        }
        renderGateQ();
      } catch (err) {
        App.openModal("無法載入題目", `<p class="info-text">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
      }
    }

    function renderGateQ() {
      if (idx >= pool.length) {
        fetchMore();
        return;
      }
      const item = pool[idx];
      const letters = "ＡＢＣＤＥＦ";
      const optsHtml = (item.options || []).map((opt, i) =>
        `<button type="button" class="quiz-opt" data-gate-opt="${i}">${letters[i] || i + 1}． ${esc(opt)}</button>`
      ).join("");
      const pct = Math.min(100, Math.round((passed / req) * 100));

      App.openModal(actionTitle, `
        <div class="quiz-clean">
          <div class="quiz-meta">
            <span>${esc(actionSummary)}</span>
            <span id="gateProgText">累積進度：<b>${passed} / ${req}</b> 題（進度自動保存）</span>
          </div>
          <div class="quiz-prog-track"><div id="gateProgFill" class="quiz-prog-fill" style="width:${pct}%"></div></div>
          ${renderQuizAudioBar(item.audio_url)}
          <div class="quiz-question">${esc(item.question)}</div>
          <div class="quiz-options">${optsHtml}</div>
          <div id="gateFeedback" style="font-weight:800;margin-top:10px"></div>
          <div id="gateExplain" class="quiz-explain" style="display:none"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px">
            <button type="button" class="secondary" id="gateCancel">儲存進度先離開</button>
            <button type="button" class="primary" id="gateNext" style="display:none">下一題 →</button>
          </div>
          <div class="quiz-kbd-hint">快捷鍵：1～4 選答案 · ${item.audio_url ? "R 重聽語音 · " : ""}Enter 下一題</div>
        </div>
      `);
      state.quiz = { onClose: () => flushQuizAttempts(false) };
      bindQuizAudio(item.audio_url, true);

      let answered = false;
      $("#gateCancel").onclick = () => {
        flushQuizAttempts(false);
        App.closeModal();
        if (state.selected) App.openTileCard(state.selected.q, state.selected.r);
      };
      $("#gateNext").onclick = () => { idx++; renderGateQ(); };

      document.querySelectorAll("[data-gate-opt]").forEach((btn) => {
        btn.onclick = async () => {
          if (answered) return;
          answered = true;
          const pick = Number(btn.dataset.gateOpt);
          const correct = Number(item.correct_index);
          const good = pick === correct;

          if (good) triggerQuizSuccessJuice(btn, `進度 +1`);
          else { resetQuizCombo(); App.sfx?.wrong?.(); }
          recordQuizAttempt(item.id, good);

          document.querySelectorAll("[data-gate-opt]").forEach((b, i) => {
            b.disabled = true;
            if (i === correct) b.classList.add("correct");
            if (i === pick && !good) b.classList.add("wrong");
          });

          const expEl = $("#gateExplain");
          if (expEl && item.explanation) {
            expEl.textContent = `解析：${item.explanation}`;
            expEl.style.display = "block";
          }

          const fb = $("#gateFeedback");
          const nextBtn = $("#gateNext");
          if (good) {
            passed++;
            if (progKey) setActionQuizProgress(progKey, passed);
            const pFill = $("#gateProgFill");
            if (pFill) pFill.style.width = `${Math.min(100, Math.round((passed / req) * 100))}%`;
            const pTxt = $("#gateProgText");
            if (pTxt) pTxt.innerHTML = `累積進度：<b>${passed} / ${req}</b> 題（進度自動保存）`;
            if (passed >= req) {
              fb.style.color = "#16a34a";
              fb.textContent = `✓ 已集滿 ${passed}/${req} 題！正在付資源並啟動施工…`;
              flushQuizAttempts(false);
              try {
                await onSuccess();
                if (progKey) setActionQuizProgress(progKey, 0);
                setTimeout(() => App.closeModal(), 700);
              } catch (err) {
                fb.style.color = "#dc2626";
                fb.textContent = err.message || "動工失敗（答題進度已完整保留，補齊資源後點一下即可直接開工！）";
              }
            } else {
              fb.style.color = "#16a34a";
              fb.textContent = `✓ 答對並已存檔（${passed}/${req} 題），還差 ${req - passed} 題即可開工！`;
              if (nextBtn) {
                nextBtn.textContent = "下一題 →";
                nextBtn.style.display = "inline-flex";
              }
            }
          } else {
            fb.style.color = "#dc2626";
            fb.textContent = "✕ 答錯了（未扣除任何資源），看解析後換一題繼續！";
            if (nextBtn) {
              nextBtn.textContent = "🔄 換一題重試";
              nextBtn.style.display = "inline-flex";
            }
          }
        };
      });
    }

    fetchMore();
  }

  /* -------------------- 建設 / 升級 / 拆除 / 擴張 / 答題徵兵 API -------------------- */
  async function handleBuildTile(q, r, type) {
    const fCfg = getFacilityCfg(type);
    const needFood = Number(fCfg.food || 0);
    const needGold = Number(fCfg.gold || 0);
    const cur = App.getDisplayResources(state.kingdom);
    const tk = App.tileKey(q, r);
    const progKey = `bld_${tk}_${type}`;
    if (getActionQuizProgress(progKey) >= 3 && (cur.food < needFood || cur.gold < needGold)) {
      (App.toast || alert)(`答題進度已滿，但資源不足！建造 ${fCfg.name} 需要 🌾${needFood} 糧食、🪙${needGold} 金幣（目前 🌾${cur.food}、🪙${cur.gold}）。`);
      return;
    }
    runActionQuiz(
      `📚 答題建造 ${fCfg.icon}${fCfg.name}`,
      `累積 3 題後付費開工（🌾${needFood} 🪙${needGold} · ⏱️${Math.round((CONFIG.BUILD_TIME_SEC || 300) / 60)}分）`,
      3,
      async () => {
        const res = await App.api("build_facility", { q, r, tile_key: tk, type });
        App.sfx?.build?.();
        applyKingdomUpdate(res);
        App.openTileCard(q, r);
      },
      progKey
    );
  }

  async function handleUpgradeTile(q, r) {
    const tk = App.tileKey(q, r);
    const tile = (state.kingdom?.tiles || {})[tk];
    if (!tile || !tile.type || tile.type === "empty") return;
    const type = tile.type;
    const nextLv = Math.max(1, Number(tile.lv || 1)) + 1;
    const fCfg = getFacilityCfg(type);
    const upCost = App.getUpgradeCost(type, nextLv);
    const reqQ = App.getUpgradeQuizReq ? App.getUpgradeQuizReq(type, nextLv) : (nextLv * 12);
    const progKey = `upg_${tk}_${type}_${nextLv}`;
    const cur = App.getDisplayResources(state.kingdom);
    if (getActionQuizProgress(progKey) >= reqQ && (cur.food < upCost.food || cur.gold < upCost.gold)) {
      (App.toast || alert)(`答題進度已滿，但資源不足！升級 ${fCfg.name} 至 Lv.${nextLv} 需要 🌾${upCost.food} 糧食、🪙${upCost.gold} 金幣（目前 🌾${cur.food}、🪙${cur.gold}）。`);
      return;
    }
    const durMin = Math.round(App.getUpgradeDurationSec(type, nextLv) / 60);
    runActionQuiz(
      `📚 答題升級 ${fCfg.icon}${fCfg.name} → Lv.${nextLv}`,
      `累積 ${reqQ} 題後付費開工（🌾${upCost.food} 🪙${upCost.gold} · ⏱️${durMin}分）`,
      reqQ,
      async () => {
        const res = await App.api("upgrade_facility", { q, r, tile_key: tk });
        App.sfx?.build?.();
        applyKingdomUpdate(res);
        App.openTileCard(q, r);
      },
      progKey
    );
  }

  async function handleDemolishTile(q, r) {
    const ok = App.confirmModal
      ? await App.confirmModal("確定要拆除這座設施嗎？將退還 50% 建造成本。", { title: "拆除設施", okText: "確定拆除", danger: true })
      : confirm("確定要拆除這座設施嗎？將退還 50% 建造成本。");
    if (!ok) return;
    try {
      const res = await App.api("demolish_facility", { q, r, tile_key: App.tileKey(q, r) });
      applyKingdomUpdate(res);
      App.openTileCard(q, r);
      App.toast?.("已拆除設施並退還 50% 建造成本", "ok");
    } catch (err) {
      App.toast?.(err.message, "error");
    }
  }

  /* -------------------- 台語口說唸讀佔地（瀏覽器端即時聲學比對） -------------------- */
  let fallbackMoeVoiceBank = null;
  async function pickSpokenTaigiItem() {
    loadQuizCacheFromDisk();
    const withAudio = (quizBankMem.questions || []).filter((item) => item && item.audio_url);
    if (withAudio.length > 0) {
      const picked = withAudio[Math.floor(Math.random() * withAudio.length)];
      const m = String(picked.explanation || "").match(/(?:完整句子|正確台語漢字)：([^（(\n]+)/);
      const sentence = m ? m[1].trim() : String(picked.question || "").replace(/^[^「]+「|」$/g, "");
      return { sentence, audio_url: picked.audio_url, id: picked.id || null };
    }
    if (!fallbackMoeVoiceBank) {
      try {
        const resp = await fetch("audio/taigi_moe_starter_bank.json?v=20270101b");
        if (resp.ok) fallbackMoeVoiceBank = await resp.json();
      } catch {}
    }
    const list = Array.isArray(fallbackMoeVoiceBank) ? fallbackMoeVoiceBank.filter((x) => x && x.audio_url) : [];
    if (list.length === 0) return null;
    const picked = list[Math.floor(Math.random() * list.length)];
    const m = String(picked.explanation || "").match(/(?:完整句子|正確台語漢字)：([^（(\n]+)/);
    const sentence = m ? m[1].trim() : String(picked.options?.[picked.correct_index] || "");
    return { sentence, audio_url: picked.audio_url, id: null };
  }

  async function openSpeechExpandModal(q, r) {
    const tileCount = Object.keys(state.kingdom?.tiles || {}).length;
    const cost = App.getExpandCost(tileCount, false);
    const tk = App.tileKey(q, r);
    const cur = App.getDisplayResources(state.kingdom);
    if (cur.food < cost.food || cur.gold < cost.gold) {
      App.toast?.(`資源不足！擴張國土需要 🌾${cost.food} 糧食、🪙${cost.gold} 金幣（目前 🌾${cur.food}、🪙${cur.gold}）。`, "warn");
      return;
    }

    const item = await pickSpokenTaigiItem();
    if (!item || !item.audio_url) {
      App.toast?.("目前找不到可比對的台語語音題目，請先使用一般答題擴張。", "warn");
      return;
    }

    const expMin = Math.round((CONFIG.EXPAND_TIME_SEC || 480) / 60);
    const passScore = App.speech?.PASS_SCORE || 65;

    async function renderSpeechCard(curItem) {
      App.speech?.preloadRef?.(curItem.audio_url);
      App.openModal("🎙️ 台語口說唸讀佔地", `
        <div class="quiz-clean">
          <div class="quiz-meta">
            <span>開墾目標 (${q}, ${r}) · 🌾${cost.food} 🪙${cost.gold} · ⏱️${expMin}分</span>
            <span>達 <b>${passScore} 分</b> 立即動工佔地</span>
          </div>
          <div class="speech-capture-sentence">${esc(curItem.sentence)}</div>
          <div class="quiz-audio-bar" style="justify-content:center">
            <button type="button" class="quiz-audio-btn" id="btnSpDemo" data-audio-url="${esc(curItem.audio_url)}">
              <span class="qa-icon" aria-hidden="true">▶</span>
              <span class="qa-label">聽教育部真人示範</span>
              <span class="qa-bars" aria-hidden="true"><i></i><i></i><i></i></span>
            </button>
            <button type="button" class="quiz-speech-btn" id="btnSpRecord">🎙️ 按此開始唸台語</button>
          </div>
          <div class="speech-meter-wrap"><div class="speech-meter-fill" id="spCapMeter"></div></div>
          <div id="spCapResult"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;flex-wrap:wrap">
            <button type="button" class="secondary" id="btnSpSwap">🔄 換一句</button>
            <button type="button" class="secondary" id="btnSpCancel">先離開</button>
          </div>
        </div>
      `);

      const demoBtn = $("#btnSpDemo");
      const recBtn = $("#btnSpRecord");
      const meter = $("#spCapMeter");
      const resBox = $("#spCapResult");
      if (demoBtn) {
        demoBtn.onclick = () => App.quizAudio?.play?.(curItem.audio_url, demoBtn);
        setTimeout(() => {
          if (document.body.contains(demoBtn)) App.quizAudio?.play?.(curItem.audio_url, demoBtn);
        }, 120);
      }

      let recHandle = null;
      if (recBtn) {
        recBtn.onclick = async () => {
          if (recHandle) {
            recBtn.disabled = true;
            recBtn.textContent = "⏳ 本機聲學比對中…";
            try {
              const blob = await recHandle.stop();
              recHandle = null;
              if (meter) meter.style.width = "0%";
              const res = await App.speech.evaluateBlob(blob, curItem.audio_url);
              const myUrl = URL.createObjectURL(blob);
              resBox.innerHTML = renderSpeechScoreHtml(res, myUrl);
              const rep = resBox.querySelector("[data-replay-mine]");
              if (rep) rep.onclick = () => App.quizAudio?.play?.(myUrl, rep);

              if (res.passed) {
                triggerQuizSuccessJuice(recBtn, `🎙️ ${res.score}分 · 開始擴張！`);
                if (curItem.id) {
                  recordQuizAttempt(curItem.id, true);
                  flushQuizAttempts(false);
                }
                recBtn.textContent = "✓ 唸讀過關！正在佔領…";
                try {
                  const expRes = await App.api("expand_tile", { q, r, tile_key: tk, quiz_discount: false });
                  setActionQuizProgress(`exp_${tk}`, 0);
                  App.sfx?.build?.();
                  applyKingdomUpdate(expRes);
                  setTimeout(() => {
                    App.closeModal();
                    App.openTileCard(q, r);
                    App.toast?.(`🎙️ 台語唸讀 ${res.score} 分過關！已開始開墾 (${q}, ${r})（施工 ${expMin} 分鐘）`, "ok");
                  }, 750);
                } catch (err) {
                  App.toast?.(err.message || "開墾失敗", "error");
                  recBtn.disabled = false;
                  recBtn.textContent = "🎙️ 再唸一次";
                }
              } else {
                App.sfx?.wrong?.();
                recBtn.classList.remove("recording");
                recBtn.textContent = "🎙️ 再唸一次挑戰";
                recBtn.disabled = false;
              }
            } catch (err) {
              App.toast?.(err.message || "評分發生錯誤", "error");
              recBtn.classList.remove("recording");
              recBtn.textContent = "🎙️ 按此開始唸台語";
              recBtn.disabled = false;
            }
            return;
          }

          try {
            resBox.innerHTML = "";
            recHandle = await App.speech.startRecording({
              maxMs: 6500,
              onLevel: (lvl) => {
                if (meter) meter.style.width = `${Math.max(4, Math.round(lvl * 100))}%`;
              }
            });
            recBtn.classList.add("recording");
            recBtn.textContent = "⏹ 唸完點此打分";
          } catch (err) {
            recHandle = null;
            App.toast?.(err.message || "無法開啟麥克風", "warn");
          }
        };
      }

      const swapBtn = $("#btnSpSwap");
      if (swapBtn) {
        swapBtn.onclick = async () => {
          App.speech?.cancel?.();
          const nextItem = await pickSpokenTaigiItem();
          if (nextItem) renderSpeechCard(nextItem);
        };
      }
      const cancelBtn = $("#btnSpCancel");
      if (cancelBtn) cancelBtn.onclick = () => App.closeModal();
    }

    renderSpeechCard(item);
  }

  async function handleExpandTile(q, r) {
    const tileCount = Object.keys(state.kingdom?.tiles || {}).length;
    const cost = App.getExpandCost(tileCount, false);
    const tk = App.tileKey(q, r);
    const progKey = `exp_${tk}`;
    const cur = App.getDisplayResources(state.kingdom);
    if (getActionQuizProgress(progKey) >= 3 && (cur.food < cost.food || cur.gold < cost.gold)) {
      (App.toast || alert)(`答題進度已滿，但資源不足！擴張國土需要 🌾${cost.food} 糧食、🪙${cost.gold} 金幣（目前 🌾${cur.food}、🪙${cur.gold}）。`);
      return;
    }
    const expMin = Math.round((CONFIG.EXPAND_TIME_SEC || 480) / 60);
    runActionQuiz(
      "📚 答題擴張國土",
      `累積 3 題後付費開墾 (${q}, ${r})（🌾${cost.food} 🪙${cost.gold} · ⏱️${expMin}分）`,
      3,
      async () => {
        const res = await App.api("expand_tile", { q, r, tile_key: tk, quiz_discount: false });
        App.sfx?.build?.();
        applyKingdomUpdate(res);
        App.openTileCard(q, r);
      },
      progKey
    );
  }

  App.openRecruitQuickModal = function () {
    App.openHomeQuizModal();
  };
  App.openQuickRecruitModal = App.openRecruitQuickModal;

  /* -------------------- 純淨主頁答題補給 (openHomeQuizModal) -------------------- */
  App.openHomeQuizModal = async function () {
    const session = {
      questions: [],
      index: 0,
      sessionCorrect: 0,
      pendingCorrect: 0,
      answered: false,
      claiming: false
    };
    state.quiz = session;

    async function claimPending(silent = false) {
      if (session.pendingCorrect <= 0 || session.claiming) return null;
      session.claiming = true;
      const count = session.pendingCorrect;
      session.pendingCorrect = 0;
      try {
        const res = await App.api("quiz_reward", { correct_count: count });
        applyKingdomUpdate(res);
        return res;
      } catch (err) {
        session.pendingCorrect += count;
        if (!silent) (App.toast || alert)(err.message);
        return null;
      } finally {
        session.claiming = false;
      }
    }

    async function loadBatch() {
      try {
        const res = await getQuestionsFast(state.category || "all", 5);
        session.questions = res.questions || [];
        session.index = 0;
        session.answered = false;
        if (!session.questions.length) {
          App.openModal("📚 王國知識補給", `<p class="info-text">目前此分類尚無題目，請切換分類或請管理員匯入題庫。</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
          return;
        }
        renderQuestion();
      } catch (err) {
        App.openModal("無法載入題目", `<p class="info-text">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
      }
    }

    function renderQuestion() {
      const q = session.questions[session.index];
      session.answered = false;
      const letters = "ＡＢＣＤＥＦ";
      const catOpts = [`<option value="all" ${(state.category || "all") === "all" ? "selected" : ""}>全部分類</option>`]
        .concat((state.categories || []).map((c) => `<option value="${esc(c)}" ${state.category === c ? "selected" : ""}>${esc(c)}</option>`)).join("");

      const optsHtml = (q.options || []).map((opt, idx) =>
        `<button type="button" class="quiz-opt" data-hq-opt="${idx}">${letters[idx] || idx + 1}． ${esc(opt)}</button>`
      ).join("");

      const stats = App.computeKingdomStats(state.kingdom);
      const perQ = stats.quizSoldiersPerCorrect || 3;
      const rewardSoldiers = session.sessionCorrect * perQ;
      const rewardFood = session.sessionCorrect * 45;
      const rewardGold = session.sessionCorrect * 40;

      App.openModal("📚 王國答題徵兵與補給", `
        <div class="quiz-clean">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <span class="quiz-meta" style="margin:0">第 <b>${session.index + 1} / ${session.questions.length}</b> 題｜分類：<b>${esc(q.category || "一般")}</b></span>
            <select id="hqCatSelect" style="padding:4px 8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-size:12px">${catOpts}</select>
          </div>
          <div style="font-size:13px;color:#0f766e;background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:8px 12px;margin-bottom:10px;font-weight:600">
            每答對 1 題：⚔️ +${perQ} 士兵（含兵營加成）、🌾 +45 糧食、🪙 +40 金幣
          </div>
          <div class="quiz-tally" id="hqTally" style="font-size:13px;color:#334155;margin-bottom:12px">
            本次答對 <b>${session.sessionCorrect}</b> 題 → 獲得 ⚔️ +${rewardSoldiers} 士兵・🌾 +${rewardFood} 糧食・🪙 +${rewardGold} 金幣
          </div>
          ${renderQuizAudioBar(q.audio_url)}
          <div class="quiz-question">${esc(q.question)}</div>
          <div class="quiz-options">${optsHtml}</div>
          <div id="hqFeedback" style="font-weight:800;margin-top:10px"></div>
          <div id="hqExplain" style="font-size:13px;color:#475569;margin-top:4px;line-height:1.5"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;flex-wrap:wrap">
            <button type="button" class="secondary" id="hqLeave">領取離開</button>
            <button type="button" class="primary" id="hqNext" style="display:none">${session.index + 1 < session.questions.length ? "下一題 →" : "領取並繼續下一批 →"}</button>
          </div>
          <div class="quiz-kbd-hint">快捷鍵：1～4 選答案 · ${q.audio_url ? "R 重聽語音 · " : ""}Enter 下一題</div>
        </div>
      `);
      state.quiz = session;
      bindQuizAudio(q.audio_url, true);

      $("#hqCatSelect").onchange = async (e) => {
        await claimPending(true);
        state.category = e.target.value;
        loadBatch();
      };

      document.querySelectorAll("[data-hq-opt]").forEach((btn) => {
        btn.onclick = () => {
          if (session.answered) return;
          session.answered = true;
          const pick = Number(btn.dataset.hqOpt);
          const correct = Number(q.correct_index);
          const good = pick === correct;
          if (good) triggerQuizSuccessJuice(btn, `⚔️+${perQ} · 🌾+45 · 🪙+40`);
          else { resetQuizCombo(); App.sfx?.wrong?.(); }
          recordQuizAttempt(q.id, good);

          if (good) {
            session.sessionCorrect++;
            session.pendingCorrect++;
          }

          document.querySelectorAll("[data-hq-opt]").forEach((b, i) => {
            b.disabled = true;
            if (i === correct) b.classList.add("correct");
            if (i === pick && !good) b.classList.add("wrong");
          });

          $("#hqFeedback").style.color = good ? "#16a34a" : "#dc2626";
          $("#hqFeedback").textContent = good ? "✓ 回答正確！已記入徵兵與補給獎勵。" : "× 這題答錯了，看看下方解析吧。";
          $("#hqExplain").textContent = q.explanation ? `解析：${q.explanation}` : "";
          $("#hqTally").innerHTML = `本次答對 <b>${session.sessionCorrect}</b> 題 → 獲得 ⚔️ +${session.sessionCorrect * perQ} 士兵・🌾 +${session.sessionCorrect * 45} 糧食・🪙 +${session.sessionCorrect * 40} 金幣`;
          $("#hqNext").style.display = "inline-flex";
        };
      });

      $("#hqNext").onclick = async () => {
        if (session.index + 1 < session.questions.length) {
          session.index++;
          renderQuestion();
        } else {
          // 背景靜默結算獎勵與作答紀錄，立即 0ms 切進下一批！
          claimPending(true);
          flushQuizAttempts(false);
          loadBatch();
        }
      };

      $("#hqLeave").onclick = async () => {
        await claimPending(true);
        flushQuizAttempts(false);
        state.quiz = null;
        App.closeModal();
      };
    }

    session.onClose = () => {
      claimPending(true);
      flushQuizAttempts(false);
    };
    session.onKeepaliveUnload = () => {
      if (session.pendingCorrect > 0 && state.token) {
        const count = session.pendingCorrect;
        session.pendingCorrect = 0;
        fetch(App.getApiUrl("quiz_reward"), {
          method: "POST",
          headers: { "Content-Type": "application/json", "apikey": App.SUPABASE_PUBLISHABLE_KEY, "x-game-session": state.token },
          body: JSON.stringify({ action: "quiz_reward", correct_count: count }),
          keepalive: true
        }).catch(() => {});
      }
    };
    await loadBatch();
  };

  /* ============================================================
     自動攻城引擎 (Auto-Siege Engine — 真實行軍、城牆阻擋、箭塔伏擊與兩軍交戰)
  ============================================================ */
  function setSiegeTarget(s, target) {
    s.activeTarget = target;
    s.targetKey = target ? target.key : null;
  }

  function findOwnBarracksHex(myKingdom, defCapQ, defCapR) {
    const tiles = myKingdom?.tiles || {};
    let best = null;
    let bestDist = Infinity;

    for (const [tk, t] of Object.entries(tiles)) {
      if (t && t.type === "barracks") {
        const { q, r } = App.parseTileKey(tk);
        const d = App.hexDistance(q, r, defCapQ, defCapR);
        if (d < bestDist) {
          bestDist = d;
          best = { q, r, fromBarracks: true };
        }
      }
    }
    if (best) return best;

    const capQ = Number(myKingdom?.capital_q ?? myKingdom?.home_q ?? 0);
    const capR = Number(myKingdom?.capital_r ?? myKingdom?.home_r ?? 0);
    return { q: capQ, r: capR, fromBarracks: false };
  }

  function computeSiegePath(s, startQ, startR, goalQ, goalR) {
    if (!s) return [];
    if (startQ === goalQ && startR === goalR) return [];

    const worldR = CONFIG.WORLD_RADIUS || 36;
    const startKey = App.tileKey(startQ, startR);
    const goalKey = App.tileKey(goalQ, goalR);
    const gScore = new Map();
    const prev = new Map();
    const closed = new Set();
    const open = [{
      q: startQ,
      r: startR,
      key: startKey,
      g: 0,
      f: App.hexDistance(startQ, startR, goalQ, goalR)
    }];
    gScore.set(startKey, 0);

    let expansions = 0;
    const MAX_EXPANSIONS = 3500;

    while (open.length > 0 && expansions < MAX_EXPANSIONS) {
      expansions++;
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open.splice(bestIdx, 1)[0];
      if (closed.has(cur.key)) continue;
      closed.add(cur.key);

      if (cur.key === goalKey) break;

      for (let d = 0; d < EDGE_DIRS.length; d++) {
        const nq = cur.q + EDGE_DIRS[d][0];
        const nr = cur.r + EDGE_DIRS[d][1];
        const nk = App.tileKey(nq, nr);
        if (closed.has(nk)) continue;
        if (App.hexDistance(nq, nr, 0, 0) > worldR) continue;
        if (App.getTerrain && App.getTerrain(nq, nr) === "water") continue;

        let stepCost = 1;
        // 只避免無謂撞牆；士兵只打玩家指定目標，不亂繞去打箭塔或其他建築
        if (nk !== goalKey && typeof s.tileHp[nk] === "number" && !s.broken.has(nk)) {
          const meta = s.tileMeta[nk] || {};
          if (meta.type === "wall") stepCost = 18;
          else if (meta.type === "tower") stepCost = 3;
          else stepCost = 1.2;
        }

        const tentativeG = cur.g + stepCost;
        const oldG = gScore.get(nk);
        if (oldG === undefined || tentativeG < oldG) {
          gScore.set(nk, tentativeG);
          prev.set(nk, cur.key);
          open.push({
            q: nq,
            r: nr,
            key: nk,
            g: tentativeG,
            f: tentativeG + App.hexDistance(nq, nr, goalQ, goalR)
          });
        }
      }
    }

    if (!prev.has(goalKey)) return [];
    const path = [];
    let trace = goalKey;
    while (trace && trace !== startKey) {
      path.push(App.parseTileKey(trace));
      trace = prev.get(trace);
    }
    path.reverse();
    return path;
  }

  function updateSiegeBar() {
    const s = state.siege;
    const bar = $("#siegeBar");
    if (!s || !bar) return;
    bar.classList.remove("hidden");
    if ($("#siegeTargetName")) {
      const allyDefTag = s.allyDefenseBonus > 0 ? ` · 🛡️ 聯防 +${s.allyDefenseBonus}` : "";
      $("#siegeTargetName").textContent = `⚔️ ${kName(s.defender)}${allyDefTag}`;
    }
    if ($("#siegeSoldiersLeft")) $("#siegeSoldiersLeft").textContent = String(Math.max(0, Math.round(s.soldiersLeft)));
    if ($("#siegeLootPreview")) $("#siegeLootPreview").textContent = `🌾${s.lootFood} 🪙${s.lootGold}`;
    const prog = $("#siegeProgressText");
    const boostBtn = $("#btnSiegeQuizBoost");
    const retreatBtn = $("#btnSiegeRetreat");
    const isClashing = !!(s.army && s.army.state === "clashing" && s.enemyArmy && s.enemyArmy.deployed && s.enemyArmy.soldiers > 0);
    const isSiegingTile = !!(s.activeTarget && typeof s.tileHp[s.activeTarget.key] === "number" && !s.broken.has(s.activeTarget.key));
    const isShielded = !!(s.activeTarget && s.shieldActive && s.shieldActive[s.activeTarget.key]);
    const captured = Math.min(3, Number(s.broken ? s.broken.size : 0));

    if (retreatBtn) {
      if (captured > 0) {
        retreatBtn.textContent = `🚩 收兵奪地 (+${captured}格)`;
        retreatBtn.classList.remove("danger");
        retreatBtn.classList.add("emerald-btn");
      } else {
        retreatBtn.textContent = "🏳️ 撤軍";
        retreatBtn.classList.remove("emerald-btn");
        retreatBtn.classList.add("danger");
      }
    }

    if (boostBtn) {
      boostBtn.classList.toggle("pulse-cta", isShielded || isClashing);
      if (isSiegingTile && !isClashing) {
        const curHp = Math.max(0, Number(s.tileHp[s.activeTarget.key] || 0));
        const qEst = Math.max(1, Math.ceil(curHp / 105));
        boostBtn.textContent = `⚡ 答題破盾 (${qEst}題)`;
      } else {
        boostBtn.textContent = "⚡ 答題衝鋒";
      }
    }

    if (prog) {
      prog.classList.add("clickable");
      prog.title = "點擊定位我軍目前位置";
      prog.onclick = () => {
        if (state.siege && state.siege.army && App.centerOnTile) {
          App.centerOnTile(state.siege.army.q, state.siege.army.r);
        }
      };
      if (isClashing) {
        prog.textContent = `⚔️ 兵營守軍交戰 ${Math.max(0, Math.round(s.soldiersLeft))} vs ${Math.max(0, Math.round(s.enemyArmy.soldiers))}`;
      } else if (isSiegingTile) {
        const key = s.activeTarget.key;
        if (isShielded) {
          prog.textContent = "🛡️ 護盾 30% · 請答題破盾";
        } else {
          const meta = s.tileMeta[key] || { type: "empty" };
          const fCfg = getFacilityCfg(meta.type);
          prog.textContent = `🎯 攻打 ${fCfg.name} ${Math.max(0, Math.round(s.tileHp[key]))}/${s.tileMaxHp[key]}`;
        }
      } else if (s.army && s.army.state === "captured_idle") {
        prog.textContent = `🚩 已奪下目標！點「收兵奪地」入帳或再點下一塊地`;
      } else {
        const remDist = s.army ? App.hexDistance(s.army.q, s.army.r, s.army.goalQ, s.army.goalR) : 0;
        prog.textContent = `🚶 直奔目標 (${s.army?.goalQ},${s.army?.goalR}) · 距 ${remDist} 格`;
      }
    }
  }

  function applyDamageToActiveTarget(dmg, isBoost = false) {
    const s = state.siege;
    if (!s || s.finishing) return;
    if (!s.activeTarget || s.broken.has(s.activeTarget.key)) return;

    const { q, r, key } = s.activeTarget;
    if (typeof s.tileHp[key] !== "number" || s.broken.has(key)) return;

    const curHp = s.tileHp[key];
    const maxHp = s.tileMaxHp[key] || 100;
    const isEmptyTile = ((s.tileMeta[key] && s.tileMeta[key].type) || "empty") === "empty";
    const shieldThreshold = (s.shieldThreshold && typeof s.shieldThreshold[key] === "number")
      ? s.shieldThreshold[key]
      : Math.ceil(maxHp * 0.3);

    if (!isBoost && !isEmptyTile && !(s.shieldBroken && s.shieldBroken[key])) {
      const nextHp = Math.max(shieldThreshold, curHp - dmg);
      const actualDmg = Math.max(0, curHp - nextHp);
      s.tileHp[key] = nextHp;

      if (nextHp <= shieldThreshold) {
        s.shieldActive[key] = true;
        const boostBtn = $("#btnSiegeQuizBoost");
        if (boostBtn) boostBtn.classList.add("pulse-cta");
        const prog = $("#siegeProgressText");
        if (prog) prog.textContent = "🛡️ 護盾 30% · 請答題破盾";
        if (App.spawnSiegeEffect) {
          App.spawnSiegeEffect("float", q, r, q, r, actualDmg > 0 ? `-${actualDmg}` : "🛡️ 護盾阻擋");
        }
      } else if (actualDmg > 0 && App.spawnSiegeEffect) {
        App.spawnSiegeEffect("float", q, r, q, r, `-${actualDmg}`);
      }
      return;
    }

    s.tileHp[key] = Math.max(0, curHp - dmg);
    if (App.spawnSiegeEffect) {
      if (isBoost) App.spawnSiegeEffect("strike", q, r, q, r, "");
      App.spawnSiegeEffect("float", q, r, q, r, isBoost ? `⚡-${dmg}` : `-${dmg}`);
    }

    if (s.tileHp[key] <= 0) {
      s.broken.add(key);
      s.brokenTiles[key] = true;
      s.shieldActive[key] = false;
      s.buildingsBroken++;
      const meta = s.tileMeta[key] || { type: "empty" };
      if (meta.type === "farm") {
        s.lootFood += 45;
        if (App.spawnSiegeEffect) App.spawnSiegeEffect("float", q, r, q, r, "+45 🌾");
      } else if (meta.type === "mine") {
        s.lootGold += 45;
        if (App.spawnSiegeEffect) App.spawnSiegeEffect("float", q, r, q, r, "+45 🪙");
      }
      if (meta.type === "capital") {
        setSiegeTarget(s, null);
        updateSiegeBar();
        if (App.renderMap) App.renderMap();
        App.finishSiegeEarly(false, "victory");
        return;
      }
      if (App.spawnSiegeEffect) {
        App.spawnSiegeEffect("float", q, r, q, r, "🚩 奪下此地！");
      }
      setSiegeTarget(s, null);
      // 若剛剛打下來的是玩家指定目標，就佔領並停在原地待命（不亂衝去打主堡或箭塔！）
      if (s.army && key === App.tileKey(s.army.goalQ, s.army.goalR)) {
        s.army.fromQ = s.army.q;
        s.army.fromR = s.army.r;
        s.army.q = q;
        s.army.r = r;
        s.army.moveStart = performance.now();
        s.army.path = [];
        s.army.state = "captured_idle";
      } else if (s.army && s.army.state === "sieging") {
        s.army.state = "marching";
      }
    }
  }

  function siegeTick() {
    const s = state.siege;
    if (!s || s.finishing) return;
    if (s.pausedForQuiz) {
      updateSiegeBar();
      return;
    }

    s.tickCount++;
    const army = s.army;
    if (!army) return;

    // Step A — 箭塔伏擊（每 4 秒射擊一次，以我軍當前實體位置判定）
    if (s.tickCount % 4 === 0) {
      for (const [tk, meta] of Object.entries(s.tileMeta)) {
        if (s.broken.has(tk) || meta.type !== "tower") continue;
        const { q: fq, r: fr } = App.parseTileKey(tk);
        if (App.hexDistance(fq, fr, army.q, army.r) <= 2) {
          const actual = Math.min(s.soldiersLeft, getTowerDmg(meta.lv));
          if (actual > 0) {
            s.soldiersLeft -= actual;
            s.soldiersLost += actual;
            App.sfx?.arrow?.();
            if (App.spawnSiegeEffect) {
              App.spawnSiegeEffect("arrow", fq, fr, army.q, army.r, "");
              App.spawnSiegeEffect("float", army.q, army.r, army.q, army.r, "🏹-" + actual);
            }
          }
        }
      }
      if (s.soldiersLeft <= 0) {
        s.soldiersLeft = 0;
        updateSiegeBar();
        if (App.renderMap) App.renderMap();
        App.finishSiegeEarly(false, "defeat");
        return;
      }
    }

    // Step B — 兵營覆蓋範圍守軍判斷：只有附近有敵方未損毀兵營覆蓋到戰區才會出兵打架！
    if (s.enemyArmy && s.enemyArmy.soldiers > 0) {
      const enemy = s.enemyArmy;
      const goalKeyNow = App.tileKey(army.goalQ, army.goalR);
      const isGoalEnemyTile = typeof s.tileHp[goalKeyNow] === "number" && !s.broken.has(goalKeyNow);
      const covAtArmy = findCoveringBarracks(s.tileMeta, army.q, army.r, s.broken, s.defCapQ, s.defCapR);
      const covAtGoal = isGoalEnemyTile
        ? findCoveringBarracks(s.tileMeta, army.goalQ, army.goalR, s.broken, s.defCapQ, s.defCapR)
        : null;
      const activeCov = covAtArmy || (covAtGoal && App.hexDistance(army.q, army.r, army.goalQ, army.goalR) <= 2 ? covAtGoal : null);

      // 若我軍進入某座兵營的覆蓋範圍（或正在攻打受兵營覆蓋的目標格），該兵營立刻出兵！
      if (!enemy.deployed && activeCov) {
        enemy.deployed = true;
        enemy.homeBarracks = activeCov;
        enemy.q = activeCov.q;
        enemy.r = activeCov.r;
        enemy.fromQ = activeCov.q;
        enemy.fromR = activeCov.r;
        enemy.moveStart = performance.now();
        if (App.spawnSiegeEffect) {
          App.spawnSiegeEffect(
            "float",
            activeCov.q,
            activeCov.r,
            activeCov.q,
            activeCov.r,
            activeCov.isCapitalGuard ? "👑 首都近衛出擊！" : "⚔️ 兵營駐軍出擊！"
          );
        }
      }

      if (enemy.deployed) {
        // 若原駐防兵營已被摧毀或我軍已離開所有兵營覆蓋範圍且未緊貼交戰，守軍撤回不再跨區追擊
        const homeAlive = enemy.homeBarracks && !s.broken.has(enemy.homeBarracks.key);
        const distToEnemy = App.hexDistance(army.q, army.r, enemy.q, enemy.r);
        const inZone = activeCov || (homeAlive && App.hexDistance(army.q, army.r, enemy.homeBarracks.q, enemy.homeBarracks.r) <= enemy.homeBarracks.range);

        if (!inZone && distToEnemy > 1) {
          // 守軍撤回兵營整編並完整恢復戰前數量（防止拉扯車輪戰消耗守軍）
          enemy.deployed = false;
          enemy.homeBarracks = null;
          enemy.soldiers = enemy.maxSoldiers;
          if (army.state === "clashing") army.state = "marching";
        } else if (distToEnemy <= 1) {
          army.state = "clashing";
          setSiegeTarget(s, null);

          if (s.tickCount % 2 === 0) {
            const myPower = Math.max(1, Math.round(s.soldiersLeft * 0.12 + 1));
            const enemyPower = Math.max(1, Math.round(enemy.soldiers * 0.12 + 1));
            const eLoss = Math.min(enemy.soldiers, myPower);
            const mLoss = Math.min(s.soldiersLeft, enemyPower);

            enemy.soldiers -= eLoss;
            s.soldiersLeft -= mLoss;
            s.soldiersLost += mLoss;
            App.sfx?.clash?.();

            if (App.spawnSiegeEffect) {
              App.spawnSiegeEffect("clash", army.q, army.r, enemy.q, enemy.r, "");
              App.spawnSiegeEffect("float", enemy.q, enemy.r, enemy.q, enemy.r, "⚔️-" + eLoss);
              App.spawnSiegeEffect("float", army.q, army.r, army.q, army.r, "💥-" + mLoss);
            }

            if (enemy.soldiers <= 0) {
              enemy.soldiers = 0;
              enemy.deployed = false;
              army.state = "marching";
              if (App.spawnSiegeEffect) {
                App.spawnSiegeEffect("float", enemy.q, enemy.r, enemy.q, enemy.r, "⚔️ 敵軍潰敗！");
              }
            }

            if (s.soldiersLeft <= 0) {
              s.soldiersLeft = 0;
              updateSiegeBar();
              if (App.renderMap) App.renderMap();
              App.finishSiegeEarly(false, "defeat");
              return;
            }
          }

          updateSiegeBar();
          if (App.renderMap) App.renderMap();
          return;
        } else if (inZone) {
          // 守軍在覆蓋範圍內主動走向我軍攔截
          const worldR = CONFIG.WORLD_RADIUS || 80;
          const anchor = enemy.homeBarracks || activeCov;
          let bestStep = null;
          let bestScore = Infinity;
          for (let d = 0; d < EDGE_DIRS.length; d++) {
            const nq = enemy.q + EDGE_DIRS[d][0];
            const nr = enemy.r + EDGE_DIRS[d][1];
            if (App.hexDistance(nq, nr, 0, 0) > worldR) continue;
            if (App.getTerrain && App.getTerrain(nq, nr) === "water") continue;
            if (anchor && App.hexDistance(nq, nr, anchor.q, anchor.r) > anchor.range + 1) continue;
            const nd = App.hexDistance(nq, nr, army.q, army.r);
            if (nd >= distToEnemy) continue;
            const nk = App.tileKey(nq, nr);
            const ownBonus = typeof s.tileHp[nk] === "number" ? 0 : 1;
            const score = nd * 10 + ownBonus;
            if (score < bestScore) {
              bestScore = score;
              bestStep = { q: nq, r: nr };
            }
          }
          if (bestStep) {
            enemy.fromQ = enemy.q;
            enemy.fromR = enemy.r;
            enemy.q = bestStep.q;
            enemy.r = bestStep.r;
            enemy.moveStart = performance.now();
          }
        }
      }
    }

    // Step C — 指哪打哪：直奔玩家指定目標格（不主動跑去打箭塔或其他無關建築；僅被城牆完全堵路時拆牆）
    if (army.state === "captured_idle") {
      updateSiegeBar();
      if (App.renderMap) App.renderMap();
      return;
    }

    const goalKey = App.tileKey(army.goalQ, army.goalR);
    if (army.path.length === 0) {
      if ((army.q === army.goalQ && army.r === army.goalR) || s.broken.has(goalKey)) {
        // 已抵達並奪下目標格，停下待命不亂衝主堡！
        army.state = s.broken.size > 0 ? "captured_idle" : "idle";
        setSiegeTarget(s, null);
        updateSiegeBar();
        if (App.renderMap) App.renderMap();
        return;
      }
      army.path = computeSiegePath(s, army.q, army.r, army.goalQ, army.goalR);
    }

    const next = army.path[0];
    if (next) {
      const nextKey = App.tileKey(next.q, next.r);
      const nextMeta = s.tileMeta[nextKey];
      const isTargetTile = nextKey === goalKey && typeof s.tileHp[nextKey] === "number" && !s.broken.has(nextKey);
      const isBlockingWall = nextKey !== goalKey && nextMeta && nextMeta.type === "wall" && !s.broken.has(nextKey);

      if (isTargetTile || isBlockingWall) {
        // 攻擊玩家指定的目標格（或唯一擋路城牆）
        army.state = "sieging";
        setSiegeTarget(s, { q: next.q, r: next.r, key: nextKey });
        const dmg = Math.max(8, Math.round(s.soldiersLeft * 0.52));
        applyDamageToActiveTarget(dmg, false);
        if (!state.siege || state.siege.finishing) return;

        // 每 4 秒：城牆／王都守軍造成 1 兵損耗
        if (s.tickCount % 4 === 0 && !s.broken.has(nextKey)) {
          if (nextMeta && (nextMeta.type === "wall" || nextMeta.type === "capital") && s.soldiersLeft > 0) {
            s.soldiersLeft = Math.max(0, s.soldiersLeft - 1);
            s.soldiersLost += 1;
          }
        }

        if (s.soldiersLeft <= 0) {
          s.soldiersLeft = 0;
          updateSiegeBar();
          if (App.renderMap) App.renderMap();
          App.finishSiegeEarly(false, "defeat");
          return;
        }

        if (s.broken.has(nextKey) && army.state !== "captured_idle") {
          army.state = "marching";
          setSiegeTarget(s, null);
        }
      } else {
        // 直接前行通過（絕不主動停下打箭塔或其他非指定建築！）
        army.fromQ = army.q;
        army.fromR = army.r;
        army.q = next.q;
        army.r = next.r;
        army.moveStart = performance.now();
        army.state = "marching";
        army.path.shift();
        setSiegeTarget(s, null);
      }
    } else {
      army.state = s.broken.size > 0 ? "captured_idle" : "idle";
      setSiegeTarget(s, null);
    }

    updateSiegeBar();
    if (App.renderMap) App.renderMap();
  }

  App.startSiege = function (defenderId, coalitionOpts = null) {
    if (!state.playerId || !state.kingdom) return;
    if (defenderId === state.playerId) { (App.toast || alert)("無法攻打自己的王國！"); return; }
    if (App.isAlly(defenderId)) { (App.toast || alert)("對方是同自訂公會盟友，禁止互打！"); return; }

    const defender = App.worldKingdoms?.[defenderId];
    if (!defender) { (App.toast || alert)("找不到目標王國資料，請刷新大地圖。"); return; }

    const shieldMins = getShieldMinutesLeft(defender);
    if (shieldMins > 0) { (App.toast || alert)(`對方王國正處於和平護盾中（剩餘 ${shieldMins} 分鐘），暫時無法入侵。`); return; }

    const mySoldiers = Number(state.kingdom.soldiers || 0);
    const bonusSoldiers = Math.max(0, Number(coalitionOpts?.bonusSoldiers || 0));
    const coalitionId = coalitionOpts?.coalitionId || null;
    const totalInvading = mySoldiers + bonusSoldiers;
    if (totalInvading < 5) {
      (App.toast || alert)(`出兵入侵至少需要 5 名士兵！你目前有 ${mySoldiers} 名士兵，請先徵兵或答題補給。`);
      return;
    }

    if (state.siege?.timerId) clearInterval(state.siege.timerId);
    App.closeModal();
    App.closeTileCard();

    const tileHp = {};
    const tileMaxHp = {};
    const tileMeta = {};
    const shieldThreshold = {};
    const shieldActive = {};
    const shieldBroken = {};
    for (const [tk, t] of Object.entries(defender.tiles || {})) {
      const type = t?.type || "empty";
      const lv = Math.max(1, Math.min(5, Number(t?.lv || 1)));
      const maxHp = Number(t?.hp || getFacilityHp(type, lv));
      tileHp[tk] = maxHp;
      tileMaxHp[tk] = maxHp;
      tileMeta[tk] = { type, lv, shielded: false };
      shieldThreshold[tk] = Math.ceil(maxHp * 0.3);
      shieldActive[tk] = false;
      shieldBroken[tk] = false;
    }

    const defCapQ = Number(defender.capital_q ?? defender.home_q ?? 0);
    const defCapR = Number(defender.capital_r ?? defender.home_r ?? 0);
    const initGoalQ = (coalitionOpts && typeof coalitionOpts.targetQ === "number") ? coalitionOpts.targetQ : defCapQ;
    const initGoalR = (coalitionOpts && typeof coalitionOpts.targetR === "number") ? coalitionOpts.targetR : defCapR;
    const { q: spawnQ, r: spawnR, fromBarracks } = findOwnBarracksHex(state.kingdom, initGoalQ, initGoalR);
    const allyBonus = Math.max(0, Number(defender.ally_defense_bonus || 0));
    const defSoldiers = Math.max(0, Math.round(Number(defender.soldiers || 0))) + allyBonus;
    const now = performance.now();

    const boostBtn = $("#btnSiegeQuizBoost");
    if (boostBtn) boostBtn.classList.remove("pulse-cta");

    const s = {
      defenderId,
      defender,
      coalitionId,
      bonusSoldiers,
      allyDefenseBonus: allyBonus,
      defCapQ,
      defCapR,
      tileHp,
      tileMaxHp,
      tileMeta,
      shieldThreshold,
      shieldActive,
      shieldBroken,
      broken: new Set(),
      brokenTiles: {},
      activeTarget: null,
      targetKey: null,
      army: {
        q: spawnQ,
        r: spawnR,
        fromQ: spawnQ,
        fromR: spawnR,
        moveStart: now,
        state: "marching",
        goalQ: initGoalQ,
        goalR: initGoalR,
        path: []
      },
      enemyArmy: {
        deployed: false,
        homeBarracks: null,
        q: defCapQ,
        r: defCapR,
        fromQ: defCapQ,
        fromR: defCapR,
        moveStart: now,
        soldiers: defSoldiers,
        maxSoldiers: defSoldiers
      },
      soldiersSent: totalInvading,
      soldiersLeft: totalInvading,
      soldiersLost: 0,
      lootFood: 0,
      lootGold: 0,
      buildingsBroken: 0,
      quizCorrect: 0,
      tickCount: 0,
      pausedForQuiz: false,
      finishing: false,
      timerId: null
    };
    s.army.path = computeSiegePath(s, spawnQ, spawnR, initGoalQ, initGoalR);
    state.siege = s;

    if (App.centerOnTile) App.centerOnTile(initGoalQ, initGoalR);
    else if (App.centerOnHome) App.centerOnHome();
    if (App.spawnSiegeEffect) {
      const launchLabel = bonusSoldiers > 0
        ? "⚔️ 公會聯軍出征！(+" + bonusSoldiers + "盟軍)"
        : (fromBarracks ? "⚔️ 兵營出征！" : "⚔️ 首都出征！");
      App.spawnSiegeEffect("float", spawnQ, spawnR, spawnQ, spawnR, launchLabel);
      App.spawnSiegeEffect("float", initGoalQ, initGoalR, initGoalQ, initGoalR, "🎯 指定目標");
    }
    updateSiegeBar();
    if (App.renderMap) App.renderMap();
    if (App.startSiegeAnim) App.startSiegeAnim();
    if (App.bgm?.setMode) App.bgm.setMode("battle");
    s.timerId = setInterval(siegeTick, 1000);
  };

  App.selectSiegeTarget = function (q, r) {
    const s = state.siege;
    if (!s || s.finishing || !s.army) return;
    if (App.getTerrain && App.getTerrain(q, r) === "water") return;

    s.army.goalQ = q;
    s.army.goalR = r;
    s.army.path = computeSiegePath(s, s.army.q, s.army.r, q, r);
    if (s.army.state === "captured_idle" || s.army.state === "idle") {
      s.army.state = "marching";
    }

    if (s.army.state === "sieging") {
      const next = s.army.path[0];
      const nextKey = next ? App.tileKey(next.q, next.r) : null;
      if (!s.activeTarget || s.activeTarget.key !== nextKey) {
        setSiegeTarget(s, null);
        s.army.state = "marching";
      }
    }

    if (App.spawnSiegeEffect) {
      App.spawnSiegeEffect("float", q, r, q, r, "🎯 鎖定目標");
    }
    updateSiegeBar();
    if (App.renderMap) App.renderMap();
  };

  App.triggerSiegeQuizBoost = async function () {
    const s = state.siege;
    if (!s || s.finishing) return;
    s.pausedForQuiz = true;

    try {
      const res = await getQuestionsFast(state.category || "all", 5);
      const questions = res.questions || [];
      if (!questions.length) throw new Error("目前題庫尚無題目。");

      let idx = 0;
      const quizSession = {
        onClose: () => {
          flushQuizAttempts(false);
          if (state.siege) {
            state.siege.pausedForQuiz = false;
            if (App.renderMap) App.renderMap();
            if (App.startSiegeAnim) App.startSiegeAnim();
          }
        }
      };
      state.quiz = quizSession;

      function renderBoostQ() {
        if (!state.siege || state.siege.finishing) { App.closeModal(); return; }
        const q = questions[idx];
        const letters = "ＡＢＣＤＥＦ";
        const opts = (q.options || []).map((opt, i) =>
          `<button type="button" class="quiz-opt" data-sq-opt="${i}">${letters[i] || i + 1}． ${esc(opt)}</button>`
        ).join("");
        const inClash = !!(state.siege.army && state.siege.army.state === "clashing" && state.siege.enemyArmy && state.siege.enemyArmy.soldiers > 0);
        const hintText = inClash
          ? "答對 1 題立即空降 <b>+6 增援士兵</b> 並對敵守軍發動 <b>-8 衝鋒重擊</b>（答錯零懲罰）"
          : "答對 1 題立即<b>粉碎 30% 知識護盾</b>、造成巨額破盾重擊，並空降 <b>+5 增援士兵</b>（答錯零懲罰）";

        App.openModal("⚡ 答題破盾加速衝鋒", `
          <div class="quiz-clean">
            <div class="quiz-meta">${hintText}</div>
            ${renderQuizAudioBar(q.audio_url)}
            <div class="quiz-question">${esc(q.question)}</div>
            <div class="quiz-options">${opts}</div>
            <div id="sqFeedback" style="font-weight:800;margin-top:10px"></div>
            <div id="sqExplain" style="font-size:13px;color:#475569;margin-top:4px"></div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px">
              <button type="button" class="secondary" id="sqBack">返回戰場</button>
              <button type="button" class="primary" id="sqNext" style="display:none">再答一題衝鋒 →</button>
            </div>
            <div class="quiz-kbd-hint">快捷鍵：1～4 選答案 · ${q.audio_url ? "R 重聽語音 · " : ""}Enter 下一題</div>
          </div>
        `);
        state.quiz = quizSession;
        bindQuizAudio(q.audio_url, true);

        let answered = false;
        document.querySelectorAll("[data-sq-opt]").forEach((btn) => {
          btn.onclick = () => {
            if (answered || !state.siege) return;
            answered = true;
            const pick = Number(btn.dataset.sqOpt);
            const correct = Number(q.correct_index);
            const good = pick === correct;
            if (good) triggerQuizSuccessJuice(btn, "⚡ 破盾重擊 +5兵");
            else { resetQuizCombo(); App.sfx?.wrong?.(); }
            recordQuizAttempt(q.id, good);

            document.querySelectorAll("[data-sq-opt]").forEach((b, i) => {
              b.disabled = true;
              if (i === correct) b.classList.add("correct");
              if (i === pick && !good) b.classList.add("wrong");
            });
            $("#sqExplain").textContent = q.explanation ? `解析：${q.explanation}` : "";

            if (good) {
              const curSiege = state.siege;
              curSiege.quizCorrect++;
              const army = curSiege.army;
              const enemy = curSiege.enemyArmy;

              if (army && army.state === "clashing" && enemy && enemy.deployed && enemy.soldiers > 0) {
                curSiege.soldiersLeft += 6;
                const enemyDmg = Math.min(enemy.soldiers, 8);
                enemy.soldiers -= enemyDmg;
                if (App.spawnSiegeEffect) {
                  App.spawnSiegeEffect("reinforce", army.q, army.r, army.q, army.r, "+6 增援!");
                  App.spawnSiegeEffect("clash", army.q, army.r, enemy.q, enemy.r, "");
                  App.spawnSiegeEffect("float", enemy.q, enemy.r, enemy.q, enemy.r, "⚡-" + enemyDmg);
                }
                if (enemy.soldiers <= 0) {
                  enemy.soldiers = 0;
                  enemy.deployed = false;
                  army.state = "marching";
                  if (App.spawnSiegeEffect) {
                    App.spawnSiegeEffect("float", enemy.q, enemy.r, enemy.q, enemy.r, "⚔️ 敵軍潰敗！");
                  }
                }
                updateSiegeBar();
                if (App.renderMap) App.renderMap();
                $("#sqFeedback").style.color = "#16a34a";
                $("#sqFeedback").textContent = `⚡ 衝鋒重擊命中！空降 +6 名增援士兵並重創敵守軍 -${enemyDmg} 兵！`;
              } else {
                curSiege.soldiersLeft += 5;
                let boostDmg = 0;
                if (curSiege.activeTarget && !curSiege.broken.has(curSiege.activeTarget.key)) {
                  const t = curSiege.activeTarget;
                  const key = t.key;
                  const maxHp = curSiege.tileMaxHp[key] || 100;
                  boostDmg = Math.max(105, Math.ceil(maxHp * 0.45));
                  curSiege.shieldBroken[key] = true;
                  curSiege.shieldActive[key] = false;
                  const boostBtn = $("#btnSiegeQuizBoost");
                  if (boostBtn) boostBtn.classList.remove("pulse-cta");
                  if (App.spawnSiegeEffect) {
                    App.spawnSiegeEffect("reinforce", t.q, t.r, t.q, t.r, "+5 增援!");
                  }
                  applyDamageToActiveTarget(boostDmg, true);
                } else if (army) {
                  // 遠征行軍途中：急行軍向前衝刺最多 3 格（遇指定目標、擋路城牆或已出動敵軍自動停下）
                  let rushed = 0;
                  const goalKeyNow = App.tileKey(army.goalQ, army.goalR);
                  for (let step = 0; step < 3 && army.path.length > 0; step++) {
                    const nxt = army.path[0];
                    const nKey = App.tileKey(nxt.q, nxt.r);
                    const nMeta = curSiege.tileMeta[nKey];
                    const isGoalTile = nKey === goalKeyNow && typeof curSiege.tileHp[nKey] === "number" && !curSiege.broken.has(nKey);
                    const isWallBlock = nKey !== goalKeyNow && nMeta && nMeta.type === "wall" && !curSiege.broken.has(nKey);
                    const blockedByEnemy = enemy && enemy.deployed && enemy.soldiers > 0 && App.hexDistance(nxt.q, nxt.r, enemy.q, enemy.r) <= 1;
                    if (isGoalTile || isWallBlock) break;
                    army.fromQ = army.q;
                    army.fromR = army.r;
                    army.q = nxt.q;
                    army.r = nxt.r;
                    army.moveStart = performance.now();
                    army.path.shift();
                    rushed++;
                    if (blockedByEnemy) break;
                  }
                  if (App.spawnSiegeEffect) {
                    App.spawnSiegeEffect("reinforce", army.q, army.r, army.q, army.r, rushed > 0 ? `+5 兵・急行軍 +${rushed}格!` : "+5 增援!");
                  }
                  if (rushed > 0 && App.centerOnTile) App.centerOnTile(army.q, army.r);
                }
                updateSiegeBar();
                if (App.renderMap) App.renderMap();
                if (!state.siege || state.siege.finishing) return;
                $("#sqFeedback").style.color = "#16a34a";
                $("#sqFeedback").textContent = boostDmg > 0
                  ? `⚡ 破盾重擊命中！粉碎護盾造成 +${boostDmg} 攻城傷害並增援 +5 名士兵！`
                  : "⚡ 急行軍增援抵達！已補充 +5 名士兵並向前快速衝刺！";
              }
            } else {
              $("#sqFeedback").style.color = "#64748b";
              $("#sqFeedback").textContent = "未答對（零懲罰），可以看看解析後再試下一題或返回戰場。";
            }
            if (idx + 1 < questions.length) $("#sqNext").style.display = "inline-flex";
          };
        });

        $("#sqBack").onclick = () => {
          if (state.siege) state.siege.pausedForQuiz = false;
          state.quiz = null;
          App.closeModal();
          if (App.renderMap) App.renderMap();
          if (App.startSiegeAnim) App.startSiegeAnim();
        };
        $("#sqNext").onclick = () => {
          idx++;
          renderBoostQ();
        };
      }

      renderBoostQ();
    } catch (err) {
      if (state.siege) state.siege.pausedForQuiz = false;
      App.openModal("無法載入題目", `<p class="info-text">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">返回戰場</button>`);
    }
  };

  App.finishSiegeEarly = async function (isRetreat = false, forcedResult = null) {
    const s = state.siege;
    if (!s || s.finishing) return;
    s.finishing = true;
    if (s.timerId) clearInterval(s.timerId);
    s.timerId = null;

    const result = forcedResult || (isRetreat ? ((s.buildingsBroken > 0 || (s.broken && s.broken.size > 0)) ? "partial" : "defeat") : "defeat");
    const siegeBar = $("#siegeBar");
    if (siegeBar) siegeBar.classList.add("hidden");
    const boostBtn = $("#btnSiegeQuizBoost");
    if (boostBtn) boostBtn.classList.remove("pulse-cta");

    const payload = {
      defender_id: s.defenderId,
      coalition_id: s.coalitionId || null,
      result,
      soldiers_sent: s.soldiersSent,
      soldiers_lost: s.soldiersLost,
      loot_food: s.lootFood,
      loot_gold: s.lootGold,
      buildings_broken: s.buildingsBroken,
      broken_keys: Array.from(s.broken || []),
      quiz_correct: s.quizCorrect
    };

    const defenderName = kName(s.defender);
    state.siege = null;
    if (App.bgm?.setMode) App.bgm.setMode("peace");
    if (App.renderMap) App.renderMap();

    App.openModal("⚔️ 正在結算攻城戰果…", `<p class="info-text">正在向王國議會回報戰報…</p>`);
    try {
      const res = await App.api("finish_siege", payload);
      if (result === "victory") App.sfx?.victory?.();
      applyKingdomUpdate(res);
      App.loadWorldKingdoms().catch(() => {});

      const b = res.battle_log || {};
      const wiped = !!res.defender_wiped;
      const demolishedCount = Number(res.demolished_count ?? payload.buildings_broken ?? 0);
      const annexedCount = Number(res.annexed_count ?? 0);
      const titleMap = {
        victory: "👑 滅國兼併大捷！敵國領土已劃入你的版圖！",
        partial: "💥 搶地拆家・撤軍結算",
        defeat:  "🛡️ 攻城失利・全軍覆沒"
      };
      const trophiesDelta = Number(b.trophies_delta ?? res.trophies_delta ?? (result === "victory" ? 50 : 0));
      const finalFood = Number(b.loot_food ?? res.loot_food ?? payload.loot_food);
      const finalGold = Number(b.loot_gold ?? res.loot_gold ?? payload.loot_gold);
      const annexLine = annexedCount > 0
        ? `<div class="auth-hint" style="background:#ecfdf5;border-color:#6ee7b7;color:#065f46;margin:8px 0">🚩 已直接兼併敵方 <b>+${annexedCount} 格</b> 領土納入你的王國版圖（可直接在當地蓋建築並向外擴張）！</div>`
        : "";
      const impactHtml = wiped
        ? `<div class="auth-hint" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;margin:8px 0">🔥 你已徹底攻陷「<b>${esc(defenderName)}</b>」的首都主堡，對方王國已<b>滅國抹除</b>！</div>`
        : demolishedCount > 0
          ? `<div class="auth-hint" style="background:#fffbeb;border-color:#fcd34d;color:#92400e;margin:8px 0">💥 已真實拆毀對方 <b>${demolishedCount}</b> 座建築（不會自動修復）！</div>`
          : "";

      const defenseRestoreHtml = !wiped
        ? `<div class="auth-hint" style="background:#eff6ff;border-color:#93c5fd;color:#1e40af;margin:8px 0">🛡️ 防車輪戰保護：被動防守方「<b>${esc(defenderName)}</b>」的守軍戰後已 <b>100% 完整恢復戰前兵力</b>，並啟動 10 分鐘和平護盾（僅主動進攻方承擔戰損）。</div>`
        : "";

      App.openModal(titleMap[result] || "⚔️ 攻城戰報", `
        <div class="admin-card" style="margin-bottom:12px">
          <p class="info-text" style="margin:0;line-height:1.8">
            目標王國：<b>${esc(defenderName)}</b><br>
            兼併領土：<b style="color:#059669">+${annexedCount} 格</b>｜拆毀建築：<b>${demolishedCount}</b> 座｜答題破盾：<b>${payload.quiz_correct}</b> 次<br>
            我方出動兵力：<b>${payload.soldiers_sent}</b>｜進攻陣亡：<b>${payload.soldiers_lost}</b><br>
            掠奪戰利品：<b style="color:#16a34a">🌾 +${finalFood} 糧食・🪙 +${finalGold} 金幣</b><br>
            榮譽獎盃變動：<b>${trophiesDelta >= 0 ? `+${trophiesDelta}` : trophiesDelta} 🏆</b>
          </p>
          ${annexLine}
          ${impactHtml}
          ${defenseRestoreHtml}
        </div>
        <button type="button" class="primary" onclick="HexRealm.closeModal()">返回大地圖</button>
      `);
    } catch (err) {
      App.openModal("戰報回報失敗", `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
    }
  };

  /* -------------------- 世界王國與排行榜合一 (openLeaderboardModal / openWorldListModal) -------------------- */
  App.openWorldListModal = function (keyword = "") {
    return App.openLeaderboardModal("world", keyword);
  };

  /* -------------------- 戰報與一鍵復仇（已合併入世界與戰報分頁） -------------------- */
  App.openBattleLogsModal = function () {
    return App.openLeaderboardModal("logs");
  };

  /* -------------------- 世界王國、排行榜與戰報合一 -------------------- */
  App.openLeaderboardModal = async function (tab = "world", keyword = "") {
    const activeTab = tab === "player" ? "world" : tab;
    const unreadCnt = Number(state.kingdom?.unread_battles ?? state.unreadBattles ?? 0);
    App.openModal(
      "🏆 世界與戰報",
      `<div class="tabs">
         <button type="button" class="tab-btn ${activeTab === "world" ? "active" : ""}" id="lbWorld">🌍 世界王國</button>
         <button type="button" class="tab-btn ${activeTab === "class" ? "active" : ""}" id="lbClass">🏫 班級排行</button>
         <button type="button" class="tab-btn ${activeTab === "guild" ? "active" : ""}" id="lbGuild">🛡️ 公會排行</button>
         <button type="button" class="tab-btn ${activeTab === "logs" ? "active" : ""}" id="lbLogs">📜 戰報${unreadCnt > 0 ? ` (${unreadCnt})` : ""}</button>
       </div>
       <div id="lbBody"><p class="info-text">載入最新資料…</p></div>`,
      true
    );
    $("#lbWorld").onclick = () => App.openLeaderboardModal("world");
    $("#lbClass").onclick = () => App.openLeaderboardModal("class");
    $("#lbGuild").onclick = () => App.openLeaderboardModal("guild");
    $("#lbLogs").onclick = () => App.openLeaderboardModal("logs");

    if (activeTab === "logs") {
      try {
        const res = await App.api("get_battle_logs");
        if (state.kingdom) state.kingdom.unread_battles = 0;
        state.unreadBattles = 0;
        App.updateHUD();
        const lbLogsBtn = $("#lbLogs");
        if (lbLogsBtn) lbLogsBtn.textContent = "📜 戰報";

        const logs = res.logs || [];
        const rows = logs.map((log) => {
          const isDefender = log.defender_id === state.playerId;
          const otherId = isDefender ? log.attacker_id : log.defender_id;
          const otherName = (isDefender ? log.attacker_name : log.defender_name) || kName(App.worldKingdoms?.[otherId]);
          const resultLabel =
            log.result === "victory" ? (isDefender ? "💔 守城失守" : "🏆 攻城勝利")
            : log.result === "retreat" ? "🏳️ 撤軍"
            : (isDefender ? "🛡️ 成功守城" : "⚔️ 攻城失利");
          const canRevenge = isDefender && otherId && otherId !== state.playerId && !App.isAlly(otherId);
          const timeStr = log.created_at ? new Date(log.created_at).toLocaleString("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

          return `<tr>
            <td><span class="pill ${isDefender ? "warn" : "student"}">${isDefender ? "🛡️ 防守" : "⚔️ 進攻"}</span></td>
            <td><b>${esc(otherName)}</b><br><small style="color:#64748b">${esc(timeStr)}</small></td>
            <td><b>${resultLabel}</b></td>
            <td>🌾${Number(log.loot_food || 0)} 🪙${Number(log.loot_gold || 0)}</td>
            <td>
              ${canRevenge ? `<button type="button" class="danger sm-btn" data-revenge="${esc(otherId)}">🔥 立刻復仇</button>` : `<span style="color:#94a3b8;font-size:12px">—</span>`}
            </td>
          </tr>`;
        }).join("");

        $("#lbBody").innerHTML = `
          <div class="auth-hint" style="background:#eff6ff;border-color:#93c5fd;color:#1e40af;margin:0 0 10px">
            🛡️ <b>防車輪戰規則</b>：僅主動進攻方折損兵力；被動防守戰後守軍 <b>100% 完整恢復戰前兵力</b> 並獲和平護盾。
          </div>
          <div class="table-wrap" style="max-height:400px">
            <table>
              <thead><tr><th>類型</th><th>對手／時間</th><th>結果</th><th>戰利品</th><th>行動</th></tr></thead>
              <tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748b">目前還沒有任何攻防戰報</td></tr>`}</tbody>
            </table>
          </div>
        `;
        document.querySelectorAll("[data-revenge]").forEach((btn) => {
          btn.onclick = () => App.startSiege(btn.dataset.revenge);
        });
      } catch (err) {
        $("#lbBody").innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
      }
      return;
    }

    try { await App.refreshGuilds(); } catch {}

    if (activeTab === "world") {
      const all = Object.values(App.worldKingdoms || {}).sort((a, b) => {
        const tDiff = Number(b.trophies || 0) - Number(a.trophies || 0);
        if (tDiff !== 0) return tDiff;
        return Object.keys(b.tiles || {}).length - Object.keys(a.tiles || {}).length;
      });

      const renderRows = (kw) => {
        const q = String(kw || "").trim().toLowerCase();
        const list = all.filter((k) =>
          !q ||
          kName(k).toLowerCase().includes(q) ||
          (k.class_name || "").toLowerCase().includes(q)
        );
        return list.map((k, idx) => {
          const isMe = k.account_id === state.playerId;
          const isAlly = App.isAlly(k.account_id);
          const shieldMins = getShieldMinutesLeft(k);
          const allyDefBonus = Math.max(0, Number(k.ally_defense_bonus || 0));
          const size = Object.keys(k.tiles || {}).length;
          return `<tr style="${isMe ? "background:#ecfdf5;font-weight:800" : ""}">
            <td>#${idx + 1}</td>
            <td>
              <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(kColor(k))};margin-right:6px"></span>
              <b>${esc(kName(k))}</b>${isMe ? "（你）" : ""}
              ${renderRankTierPill(k.account_id)}
              ${isAlly ? `<span class="pill ok">🤝 盟友</span>` : ""}
              ${shieldMins > 0 ? `<span class="pill student">🛡️ ${shieldMins}分</span>` : ""}
              ${!isMe && !isAlly && allyDefBonus > 0 ? `<span class="pill ok">🛡️ 聯防 +${allyDefBonus}兵</span>` : ""}
            </td>
            <td>${esc(k.class_name || "未分班")}</td>
            <td><b>🏆 ${Number(k.trophies || 0).toLocaleString()}</b></td>
            <td>⬡ ${size} 格</td>
            <td>
              <div class="actions-inline">
                <button type="button" class="secondary sm-btn" data-visit-k="${esc(k.account_id)}">📍 查看</button>
                ${!isMe && !isAlly && shieldMins <= 0 ? `<button type="button" class="danger sm-btn" data-siege-k="${esc(k.account_id)}">⚔️ 攻打</button>` : ""}
              </div>
            </td>
          </tr>`;
        }).join("");
      };

      $("#lbBody").innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <input id="worldSearchInput" value="${esc(keyword)}" placeholder="搜尋王國名稱或班級…" style="padding:7px 11px;border:1px solid #cbd5e1;border-radius:10px;width:230px">
          <span style="font-size:12px;color:#64748b">共 ${all.length} 座王國 · 點「📍 查看」可飛去挑單格偷襲</span>
        </div>
        <div class="table-wrap" style="max-height:400px">
          <table>
            <thead><tr><th>排名</th><th>王國</th><th>班級</th><th>獎盃</th><th>領地</th><th>操作</th></tr></thead>
            <tbody id="worldListTbody">${renderRows(keyword) || `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b">尚無王國資料</td></tr>`}</tbody>
          </table>
        </div>
      `;

      const bindWorldButtons = () => {
        document.querySelectorAll("[data-visit-k]").forEach((btn) => {
          btn.onclick = () => {
            App.closeModal();
            if (App.centerOnKingdom) App.centerOnKingdom(btn.dataset.visitK);
          };
        });
        document.querySelectorAll("[data-siege-k]").forEach((btn) => {
          btn.onclick = () => App.startSiege(btn.dataset.siegeK);
        });
      };
      bindWorldButtons();

      const searchEl = $("#worldSearchInput");
      if (searchEl) {
        searchEl.oninput = (e) => {
          $("#worldListTbody").innerHTML = renderRows(e.target.value) || `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b">沒有符合的王國</td></tr>`;
          bindWorldButtons();
        };
      }
    } else if (activeTab === "class") {
      const list = (state.guilds?.class_leaderboard || []).slice().sort((a, b) =>
        Number(b.trophies || 0) - Number(a.trophies || 0) || Number(b.territories || 0) - Number(a.territories || 0)
      );
      const rows = list.map((c, idx) => {
        const isMyCls = c.class_name === (state.className || "未分班");
        return `<tr style="${isMyCls ? "background:#ecfdf5;font-weight:800" : ""}">
          <td>#${idx + 1}</td>
          <td>🏫 ${esc(c.class_name)}${isMyCls ? "（你的班級）" : ""}</td>
          <td>${c.members} 人</td>
          <td><b>🏆 ${Number(c.trophies || 0).toLocaleString()}</b></td>
          <td>⬡ ${Number(c.territories || 0)} 格</td>
        </tr>`;
      }).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>班級公會</th><th>人數</th><th>合計獎盃</th><th>合計領地</th></tr></thead><tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:16px">尚無資料</td></tr>`}</tbody></table></div>`;
    } else {
      const list = (state.guilds?.guild_leaderboard || []).slice().sort((a, b) =>
        Number(b.trophies || 0) - Number(a.trophies || 0) || Number(b.territories || 0) - Number(a.territories || 0)
      );
      const rows = list.map((g, idx) => `<tr>
        <td>#${idx + 1}</td>
        <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(g.color || "#2563eb")};margin-right:6px"></span><b>${esc(g.name)}</b></td>
        <td>${g.member_count} 人</td>
        <td><b>🏆 ${Number(g.trophies || 0).toLocaleString()}</b></td>
        <td>⬡ ${Number(g.territories || 0)} 格</td>
      </tr>`).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>自訂公會</th><th>成員數</th><th>合計獎盃</th><th>合計領地</th></tr></thead><tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:16px">目前還沒有自訂公會</td></tr>`}</tbody></table></div>`;
    }
  };

  /* -------------------- 學生班級作業 (openAssignmentsModal) -------------------- */
  App.openAssignmentsModal = async function () {
    App.openModal("📝 我的班級作業", `<p class="info-text">正在載入班級作業進度…</p>`, true);
    try {
      const res = await App.api("get_my_assignments");
      const list = Array.isArray(res.assignments) ? res.assignments : [];
      state.assignments = list;
      App.updateHUD();

      const cardsHtml = list.map((a) => {
        const progress = Number(a.correct_count ?? a.progress ?? 0);
        const target = Math.max(1, Number(a.target_correct || 1));
        const pct = Math.min(100, Math.round((progress / target) * 100));
        const canClaim = Boolean(a.can_claim ?? (progress >= target && !a.claimed_at));
        const catLabel = (!a.category || a.category === "all") ? "全部分類" : a.category;
        const dueStr = a.due_at
          ? new Date(a.due_at).toLocaleString("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
          : "";

        let actionHtml = "";
        if (a.claimed_at) {
          actionHtml = `<span class="pill ok">✅ 已完成並領獎</span>`;
        } else if (canClaim) {
          actionHtml = `<button type="button" class="emerald-btn sm-btn" data-claim-assign="${esc(a.id)}">🎁 領取作業獎勵</button>`;
        } else {
          actionHtml = `<button type="button" class="primary sm-btn" data-do-assign="${esc(a.category || "all")}">📚 開始寫作業</button>`;
        }

        return `
          <div class="assign-card" style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
              <div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b style="font-size:15px">${esc(a.title)}</b>
                  <span class="pill student">${esc(catLabel)}</span>
                  ${dueStr ? `<span class="pill warn">⏰ ${esc(dueStr)}</span>` : ""}
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                  <span class="pill ok">🌾+${Number(a.reward_food || 0)}</span>
                  <span class="pill ok">🪙+${Number(a.reward_gold || 0)}</span>
                  <span class="pill ok">⚔️+${Number(a.reward_soldiers || 0)}</span>
                </div>
              </div>
              <div>${actionHtml}</div>
            </div>
            <div style="margin-top:10px">
              <div style="display:flex;justify-content:space-between;font-size:12px;color:#475569;margin-bottom:4px">
                <span>答對進度</span>
                <b>${Math.min(progress, target)} / ${target} 題 (${pct}%)</b>
              </div>
              <div class="prog-track"><div class="prog-fill" style="width:${pct}%"></div></div>
            </div>
          </div>
        `;
      }).join("");

      App.openModal(
        "📝 我的班級作業",
        cardsHtml || `<p class="info-text" style="text-align:center;color:#64748b;padding:20px">目前班級尚未派發任何作業，可以先自由答題徵兵！</p>`,
        true
      );

      document.querySelectorAll("[data-claim-assign]").forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            const claimRes = await App.api("claim_assignment_reward", { assignment_id: btn.dataset.claimAssign });
            App.sfx?.victory?.();
            applyKingdomUpdate(claimRes);
            if (Array.isArray(claimRes.assignments)) {
              state.assignments = claimRes.assignments;
              App.updateHUD();
            }
            App.openAssignmentsModal();
          } catch (err) {
            (App.toast || alert)(err.message);
            btn.disabled = false;
          }
        };
      });

      document.querySelectorAll("[data-do-assign]").forEach((btn) => {
        btn.onclick = () => {
          state.category = btn.dataset.doAssign || "all";
          App.openHomeQuizModal();
        };
      });
    } catch (err) {
      App.openModal("📝 我的班級作業", `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`);
    }
  };

  /* -------------------- 系統公告彈窗 (openAnnouncementsModal) -------------------- */
  App.openAnnouncementsModal = async function (autoOnEnter = false) {
    let list = Array.isArray(state.announcements) ? state.announcements : [];

    if (!autoOnEnter) {
      App.openModal("📢 王國公告", `<p class="info-text">正在載入最新公告…</p>`, true);
      try {
        const res = await App.api("get_announcements");
        if (Array.isArray(res.announcements)) {
          state.announcements = res.announcements;
          list = res.announcements;
        }
      } catch {
        // 讀取失敗時沿用 state.announcements 快取
      }
    }

    const activeList = list.filter((a) => a && a.is_active !== false);

    if (autoOnEnter && activeList.length === 0) {
      if (App.maybeShowOnboarding && App.maybeShowOnboarding(180)) {
        return;
      }
      if (App.checkOfflineAttackAlert && Array.isArray(state.recentAttacks) && state.recentAttacks.length > 0) {
        App.checkOfflineAttackAlert(state.recentAttacks);
      }
      return;
    }

    const cardsHtml = activeList.map((a) => {
      const dateRaw = a.updated_at || a.created_at;
      const dateStr = dateRaw
        ? new Date(dateRaw).toLocaleString("zh-TW", {
            year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
          })
        : "";
      const rendered = App.renderMarkdown ? App.renderMarkdown(a.content_md || "") : `<p>${esc(a.content_md || "")}</p>`;
      return `
        <article class="announce-card ${a.is_pinned ? "pinned" : ""}">
          <div class="announce-head">
            <div class="announce-title-wrap">
              ${a.is_pinned ? `<span class="pill warn">📌 置頂</span>` : ""}
              <h3 class="announce-title">${esc(a.title || "系統公告")}</h3>
            </div>
            ${dateStr ? `<span class="announce-date">${esc(dateStr)}</span>` : ""}
          </div>
          <div class="md-body">${rendered}</div>
        </article>
      `;
    }).join("");

    App.openModal(
      "📢 王國公告",
      `
        <div style="max-height:58vh;overflow-y:auto;padding-right:2px">
          ${cardsHtml || `<p class="info-text" style="text-align:center;color:#64748b;padding:24px">目前沒有任何系統公告。</p>`}
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:14px">
          <button type="button" class="primary" id="btnCloseAnnouncements">我知道了，開始遊戲</button>
        </div>
      `,
      true
    );

    let afterCloseRan = false;
    const triggerPostClose = () => {
      if (afterCloseRan) return;
      afterCloseRan = true;
      if (autoOnEnter && App.maybeShowOnboarding && App.maybeShowOnboarding(180)) {
        return;
      }
      if (autoOnEnter && App.checkOfflineAttackAlert && Array.isArray(state.recentAttacks) && state.recentAttacks.length > 0) {
        const attacks = state.recentAttacks;
        setTimeout(() => {
          if (App.checkOfflineAttackAlert) App.checkOfflineAttackAlert(attacks);
        }, 140);
      }
    };

    state.quiz = { onClose: triggerPostClose };

    const closeBtn = $("#btnCloseAnnouncements");
    if (closeBtn) {
      closeBtn.onclick = () => {
        state.quiz = null;
        App.closeModal();
        triggerPostClose();
      };
    }
  };

  /* -------------------- 離線遇襲彈窗 (checkOfflineAttackAlert) -------------------- */
  App.checkOfflineAttackAlert = function (attacks) {
    if (!Array.isArray(attacks) || attacks.length === 0) return;
    const atk = attacks[0];
    if (!atk || atk.id == null) return;
    const lastSeen = localStorage.getItem("hex_realm_seen_attack_id");
    if (String(atk.id) === lastSeen) return;
    localStorage.setItem("hex_realm_seen_attack_id", String(atk.id));

    const attackerName = atk.attacker_name || kName(App.worldKingdoms?.[atk.attacker_id]) || "敵方領主";
    const isWiped = Boolean(atk.defender_wiped || atk.result === "victory");
    const broken = Number(atk.buildings_broken || 0);
    const resultText = isWiped
      ? "👑 遭到滅國！已重新開局"
      : `💥 被拆毀 ${broken} 座建築`;
    const lootFood = Number(atk.loot_food || 0);
    const lootGold = Number(atk.loot_gold || 0);
    const canRevenge = Boolean(atk.attacker_id && atk.attacker_id !== state.playerId && !App.isAlly(atk.attacker_id));

    App.openModal("⚠️ 你的王國剛遭到入侵！", `
      <div class="admin-card" style="margin-bottom:12px">
        <p class="info-text" style="margin:0;line-height:1.8">
          入侵者：<b>${esc(attackerName)}</b><br>
          戰果：<b>${esc(resultText)}</b><br>
          損失物資：<b style="color:#dc2626">🌾 -${lootFood} 糧食・🪙 -${lootGold} 金幣</b>
        </p>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap">
        <button type="button" class="secondary" id="btnDismissAttack">知道了</button>
        ${canRevenge ? `<button type="button" class="danger" id="btnRevengeAttack">🔥 立刻復仇</button>` : ""}
      </div>
    `);

    const dismissBtn = $("#btnDismissAttack");
    if (dismissBtn) dismissBtn.onclick = () => App.closeModal();
    const revBtn = $("#btnRevengeAttack");
    if (revBtn) {
      revBtn.onclick = () => {
        App.closeModal();
        App.startSiege(atk.attacker_id);
      };
    }
  };

  /* -------------------- 新手實戰操作說明 (openOnboardingGuide / openGuideModal) -------------------- */
  function onboardingStorageKey() {
    return `hex_realm_seen_guide_v2_${state.playerId || "guest"}`;
  }

  App.maybeShowOnboarding = function (delayMs = 480) {
    if (!state.playerId) return false;
    try {
      if (localStorage.getItem(onboardingStorageKey()) === "1") return false;
    } catch {
      return false;
    }
    setTimeout(() => {
      App.openOnboardingGuide(true);
    }, delayMs);
    return true;
  };

  App.openOnboardingGuide = function (isFirstTime = false) {
    const steps = [
      {
        badge: "第 1 步 / 共 5 步",
        hero: "🧭",
        title: "先學會滑動地圖與看懂畫面",
        actions: [
          ["移動與縮放地圖", "電腦按住「左鍵拖曳」移動、「滾輪」縮放；手機用「單指滑動」移動、「雙指捏合」放大縮小。"],
          ["3D 旋轉與抬頭看星空", "在 3D 模式下，按住「滑鼠右鍵拖曳」可 360° 旋轉並上下調整仰角（晚上低頭拉到底就能抬頭看滿天星空！）。"],
          ["右上角 3 顆必用按鈕", "點 👑 立刻飛回自己首都；點 🌗 切換 20 分鐘日夜循環／固定日光／夕陽／星夜；點 ⚙️ 可切換 3D／2D 省電模式與開關聲音。"]
        ]
      },
      {
        badge: "第 2 步 / 共 5 步",
        hero: "🏗️",
        title: "開局怎麼賺資源、佔空地、蓋建築？",
        actions: [
          ["第一步：點上方「📚 答題」", "隨時都能答題，每答對 1 題立刻拿到糧食、金幣與士兵（答錯完全不扣資源，放心作答）。"],
          ["第二步：擴張新領地", "點自己領土旁邊「有白色虛線框」的無主空地 → 按下方彈出卡的「擴張」，答對 3 題並付費就能把那格納入王國。"],
          ["第三步：蓋建築並一路升到 Lv.5", "點自家空地就能蓋建築（🌾農田優先蓋黃色麥田、⛏️金礦優先蓋金色礦脈、🏠民宅加人口上限）。所有建築皆可升到 Lv.5、每級產出暴漲！升級答題可分次累積，施工中按「⚡ 答題加速」每題省 1 分鐘。"]
        ]
      },
      {
        badge: "第 3 步 / 共 5 步",
        hero: "🛡️",
        title: "怎麼守住領土？（重點：兵營藍圈！）",
        actions: [
          ["點兵營查看「藍色駐防覆蓋範圍」", "蓋了 ⚔️ 兵營後點它，地上會亮起藍色圓圈（Lv.1 覆蓋 2 格 → Lv.5 覆蓋 5 格）。只有在藍圈內的土地被敵人攻擊時，你的守軍才會衝出來打架！"],
          ["重要設施請蓋在藍圈與城牆內", "沒有被兵營藍圈罩到的偏遠土地，敵人打過去時不會出守軍，容易被偷襲；蓋 🧱 城牆可擋路、蓋 🏰 箭塔會自動射擊 2 格內的敵軍。"],
          ["被動防守不怕被車輪戰", "每次被動防守結束後，你的守軍士兵會「100% 完整恢復戰前數量」，並自動啟動 10 分鐘護盾（只有主動去打別人才會損兵）。"]
        ]
      },
      {
        badge: "第 4 步 / 共 5 步",
        hero: "🎯",
        title: "怎麼出兵搶別人的地？（指哪打哪）",
        actions: [
          ["找目標飛過去挑格子", "打開左上角「☰ → 🏆 世界與排行」，對非盟友國家點「📍 查看」飛過去，再直接點地圖上你想搶的那一格土地。"],
          ["看提示判斷要不要打", "下方卡片會直接標示「✅ 無兵營覆蓋（不會出守軍）」或「⚔️ 兵營駐防範圍內（會出兵）」。按「⚔️ 指定攻打此地」，士兵只會直攻你點的那格，絕不會自己亂跑去打旁邊箭塔！"],
          ["答題破盾＆立刻「收兵奪地」", "若敵方建築剩 30% 血開護盾，按上方「⚡ 答題破盾」即可擊破。只要打下目標格，上方按鈕就會變綠色「🚩 收兵奪地」，點下去立刻把那塊地劃進你的王國版圖（單場最多搶 3 格）！"]
        ]
      },
      {
        badge: "第 5 步 / 共 5 步",
        hero: "🤝",
        title: "加公會、寫作業、換 3D 城堡皮膚",
        actions: [
          ["加公會找盟友（最多 3 個）", "點「☰ → 🤝 公會」輸入同學的 6 碼邀請碼加入。同自訂公會為盟友禁止互打，還能一起發起「⚔️ 聯軍總攻」合兵、簽「🛡️ 聯防條約」派兵互救、在公會留言板揪團！"],
          ["寫作業＆每日任務領大獎", "點「☰ → 📝 作業」完成老師指派題目，或點「🏅 每日任務」領每日獎勵，是前期衝資源最快的方法。"],
          ["去商城換專屬 3D 城堡外觀", "金幣存夠後打開「☰ → 🛍️ 商城」，就能替首都換上會發光旋轉的宇宙能量塔皮膚，全服同學在地圖上都看得到！"]
        ]
      }
    ];

    let cur = 0;

    function finishGuide() {
      try { localStorage.setItem(onboardingStorageKey(), "1"); } catch {}
      App.closeModal();
      if (isFirstTime && App.checkOfflineAttackAlert && Array.isArray(state.recentAttacks) && state.recentAttacks.length > 0) {
        const attacks = state.recentAttacks;
        setTimeout(() => {
          if (App.checkOfflineAttackAlert) App.checkOfflineAttackAlert(attacks);
        }, 180);
      }
    }

    function renderStep() {
      const s = steps[cur];
      const dotsHtml = steps.map((_, i) =>
        `<button type="button" class="ob-dot ${i === cur ? "active" : ""}" data-ob-step="${i}" aria-label="第 ${i + 1} 步"></button>`
      ).join("");
      const itemsHtml = s.actions.map(([head, desc], idx) => `
        <div class="ob-step-box">
          <span class="ob-step-num">${idx + 1}</span>
          <div><b>${esc(head)}</b><p>${esc(desc)}</p></div>
        </div>
      `).join("");

      const isLast = cur === steps.length - 1;
      App.openModal(
        isFirstTime ? "📖 新手操作教學（1 分鐘上手）" : "📖 六角王國實戰操作說明",
        `
          <div class="ob-wrap">
            <div class="ob-hero-row">
              <div class="ob-hero-icon">${s.hero}</div>
              <div>
                <span class="pill student">${s.badge}</span>
                <h3 class="ob-title">${esc(s.title)}</h3>
              </div>
            </div>
            <div>${itemsHtml}</div>
            <div class="ob-footer">
              <button type="button" class="secondary sm-btn" id="obPrev" ${cur === 0 ? "disabled" : ""}>← 上一步</button>
              <div class="ob-dots">${dotsHtml}</div>
              <button type="button" class="primary sm-btn" id="obNext">${isLast ? (isFirstTime ? "🚀 懂了，開始玩！" : "✅ 看完了") : "下一步 →"}</button>
            </div>
            <div class="ob-tip">忘記怎麼操作？隨時點左上角「<b>☰ → 📖 玩法說明</b>」重看</div>
          </div>
        `
      );

      const prevBtn = $("#obPrev");
      if (prevBtn) prevBtn.onclick = () => { if (cur > 0) { cur--; App.sfx?.click?.(); renderStep(); } };
      const nextBtn = $("#obNext");
      if (nextBtn) {
        nextBtn.onclick = () => {
          App.sfx?.click?.();
          if (cur < steps.length - 1) { cur++; renderStep(); }
          else finishGuide();
        };
      }
      document.querySelectorAll("[data-ob-step]").forEach((dot) => {
        dot.onclick = () => {
          cur = Number(dot.dataset.obStep) || 0;
          App.sfx?.click?.();
          renderStep();
        };
      });
    }

    renderStep();
  };

  App.openGuideModal = function () {
    App.openOnboardingGuide(false);
  };

  /* -------------------- 每日任務 & 王國排位系統 (openDailyQuestsModal) -------------------- */
  App.openDailyQuestsModal = function (tab = "quests") {
    const k = state.kingdom;
    const dp = getDailyProgress(k);
    const activeTab = tab === "rank" || tab === "titles" ? "rank" : "quests";

    const tabsHtml = `
      <div class="tabs">
        <button type="button" class="tab-btn ${activeTab === "quests" ? "active" : ""}" id="dqTabQuests">🏅 每日任務</button>
        <button type="button" class="tab-btn ${activeTab === "rank" ? "active" : ""}" id="dqTabRank">🎖️ 王國排位</button>
      </div>
    `;

    let bodyHtml = "";
    if (activeTab === "quests") {
      const cardsHtml = DAILY_QUESTS.map((q) => {
        const cur = Math.max(0, Number(dp[q.field] || 0));
        const pct = Math.min(100, Math.round((cur / q.target) * 100));
        const isClaimed = dp.claimed.includes(q.id);
        const canClaim = !isClaimed && cur >= q.target;

        let btnHtml = "";
        if (isClaimed) {
          btnHtml = `<span class="pill ok">✅ 今日已領</span>`;
        } else if (canClaim) {
          btnHtml = `<button type="button" class="emerald-btn sm-btn" data-claim-daily="${esc(q.id)}">🎁 領取獎勵</button>`;
        } else {
          btnHtml = `<button type="button" class="secondary sm-btn" disabled>⏳ 進行中 (${cur}/${q.target})</button>`;
        }

        return `
          <div class="assign-card" style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
              <div>
                <b style="font-size:15px">${esc(q.title)}</b>
                <div style="margin-top:6px"><span class="pill ok">${esc(q.rewards)}</span></div>
              </div>
              <div>${btnHtml}</div>
            </div>
            <div style="margin-top:10px">
              <div style="display:flex;justify-content:space-between;font-size:12px;color:#475569;margin-bottom:4px">
                <span>今日進度</span>
                <b>${Math.min(cur, q.target)} / ${q.target} (${pct}%)</b>
              </div>
              <div class="prog-track"><div class="prog-fill" style="width:${pct}%"></div></div>
            </div>
          </div>
        `;
      }).join("");

      bodyHtml = `
        <p class="info-text" style="margin-top:0;font-size:13px;color:#64748b">每日完成答題、擴張與建設任務即可領取豐厚物資與兵力！</p>
        ${cardsHtml}
      `;
    } else {
      const rk = App.getKingdomRankTier ? App.getKingdomRankTier(state.playerId) : { rank: 0, total: 0, percentile: 100, tier: App.RANK_TIERS[5] };
      const curTier = rk.tier || App.RANK_TIERS[5];
      const tiers = App.RANK_TIERS || [];
      const curIdx = tiers.findIndex((t) => t.id === curTier.id);
      const nextTier = curIdx > 0 ? tiers[curIdx - 1] : null;

      let nextHint = "👑 你目前高居全服第 1 名，傲視群雄！";
      if (nextTier) {
        nextHint = `距離晉升 ${nextTier.icon} ${nextTier.name} 目標：進入「${nextTier.reqText}」（多奪取獎盃與擴張領土即可提升名次）`;
      }

      const heroCard = `
        <div class="assign-card" style="margin-bottom:12px;background:${curTier.bg};border:1px solid rgba(15,23,42,0.12)">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
            <div>
              <div style="font-size:12px;font-weight:700;color:${curTier.color};opacity:0.85">目前即時排位</div>
              <div style="font-size:22px;font-weight:900;color:${curTier.color};margin-top:2px">${curTier.icon} ${esc(curTier.name)}</div>
            </div>
            <div style="text-align:right">
              <div style="font-size:18px;font-weight:900;color:#0f172a">${rk.rank > 0 ? `#${rk.rank} / ${rk.total}` : "尚無名次"}</div>
              <div style="font-size:12px;font-weight:700;color:#334155">${rk.rank === 1 ? "全服榜首" : (rk.rank > 0 ? `全服前 ${rk.percentile}%` : "—")}</div>
            </div>
          </div>
          <div style="margin-top:8px;font-size:12.5px;color:#1e293b;font-weight:600">${esc(nextHint)}</div>
        </div>
      `;

      const ladderRows = tiers.map((t) => {
        const isCurrent = t.id === curTier.id;
        return `
          <div class="title-card ${isCurrent ? "equipped" : "unlocked"}" style="${isCurrent ? `border-color:${t.color};box-shadow:0 0 0 2px rgba(15,23,42,0.08)` : ""}">
            <div class="title-card-info">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <span class="pill" style="background:${t.bg};color:${t.color};font-weight:800;font-size:13px">${t.icon} ${esc(t.name)}</span>
                ${isCurrent ? `<span class="pill ok">✨ 目前排位</span>` : ""}
              </div>
            </div>
            <div style="font-size:13px;font-weight:700;color:#475569">${esc(t.reqText)}</div>
          </div>
        `;
      }).join("");

      bodyHtml = `
        <p class="info-text" style="margin-top:0;font-size:13px;color:#64748b">排位依全服王國「榮譽獎盃 → 領土格數」即時動態計算，並自動顯示於你的王國名牌、世界清單與排行榜！</p>
        ${heroCard}
        <div style="display:flex;flex-direction:column;gap:8px">${ladderRows}</div>
      `;
    }

    App.openModal("🏅 每日任務與王國排位", tabsHtml + bodyHtml, true);

    const tQuests = $("#dqTabQuests");
    if (tQuests) tQuests.onclick = () => { App.sfx?.click?.(); App.openDailyQuestsModal("quests"); };
    const tRank = $("#dqTabRank");
    if (tRank) tRank.onclick = () => { App.sfx?.click?.(); App.openDailyQuestsModal("rank"); };

    document.querySelectorAll("[data-claim-daily]").forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const res = await App.api("claim_daily_quest", { quest_id: btn.dataset.claimDaily });
          App.sfx?.victory?.();
          applyKingdomUpdate(res);
          App.openDailyQuestsModal("quests");
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });
  };

  /* -------------------- 王國造型商城 (openShopModal) -------------------- */
  App.openShopModal = function () {
    const k = state.kingdom;
    const res = App.getDisplayResources(k);
    const owned = Array.isArray(k?.owned_skins) ? k.owned_skins : [];
    const equippedCap = String(k?.equipped_capital_skin || "");
    const isAdmin = state.role === "admin";
    const skins = App.SHOP_SKINS || [];

    const cardsHtml = skins.map((skin) => {
      const isHackerTheme = skin.theme === "hacker";
      const isMeme67Theme = skin.theme === "meme67";
      const isAdminOnly = !!skin.adminOnly;
      const isOwned = owned.includes(skin.id) || (isAdminOnly && isAdmin);
      const isEquipped = equippedCap === skin.id;
      const canAfford = res.gold >= skin.priceGold;
      const awk = skin.awakening || null;
      const isAwakenedOwned = awk ? owned.includes(awk.id) : false;
      const isAwakenedEquipped = awk ? equippedCap === awk.id : false;
      const canAffordAwk = awk ? res.gold >= awk.priceGold : false;

      let actionBtn = "";
      if (isAdminOnly && !isAdmin) {
        actionBtn = `<button type="button" class="secondary sm-btn" disabled style="opacity:0.6;cursor:not-allowed">🔒 管理員限定</button>`;
      } else if (isEquipped) {
        actionBtn = `<button type="button" class="secondary sm-btn" data-equip-skin="">切回經典皇宮</button>`;
      } else if (isOwned) {
        actionBtn = isHackerTheme
          ? `<button type="button" class="sm-btn shop-hacker-equip-btn" data-equip-skin="${esc(skin.id)}">💻 裝備 ROOT 要塞</button>`
          : isMeme67Theme
            ? `<button type="button" class="sm-btn shop-meme67-equip-btn" data-equip-skin="${esc(skin.id)}">📽️ 裝備 67 投影儀</button>`
            : `<button type="button" class="emerald-btn sm-btn" data-equip-skin="${esc(skin.id)}">🌌 裝備基礎形態</button>`;
      } else {
        actionBtn = `<button type="button" class="primary sm-btn" data-buy-skin="${esc(skin.id)}" ${canAfford ? "" : "disabled"}>🪙 ${skin.priceGold.toLocaleString()} 金幣購買</button>`;
      }

      let awkHtml = "";
      if (awk && isOwned) {
        let awkBtn = "";
        if (isAwakenedEquipped) {
          awkBtn = `<button type="button" class="secondary sm-btn" data-equip-skin="${esc(skin.id)}">切回一般宇宙塔</button>
                    <button type="button" class="secondary sm-btn" data-equip-skin="">切回經典皇宮</button>`;
        } else if (isAwakenedOwned) {
          awkBtn = `<button type="button" class="emerald-btn sm-btn" data-equip-skin="${esc(awk.id)}">⚡ 裝備覺醒形態</button>`;
        } else {
          awkBtn = `<button type="button" class="primary sm-btn" style="background:linear-gradient(135deg,#9333ea,#c026d3);border-color:#e879f9" data-buy-skin="${esc(awk.id)}" ${canAffordAwk ? "" : "disabled"}>⚡ 🪙 ${awk.priceGold.toLocaleString()} 金幣覺醒</button>`;
        }
        awkHtml = `
          <div style="margin-top:12px;padding-top:12px;border-top:1px dashed rgba(192,132,252,0.4)">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:0.96rem;color:#f0abfc">⚡ 終極覺醒：${esc(awk.name)}</strong>
              ${isAwakenedEquipped ? `<span class="pill ok">⚡ 已覺醒並裝備</span>` : isAwakenedOwned ? `<span class="pill student">已覺醒</span>` : `<span class="pill admin">可覺醒</span>`}
            </div>
            <p style="font-size:0.8rem;color:#e2e8f0;line-height:1.5;margin:6px 0 10px">${esc(awk.desc)}</p>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
              <span style="font-size:0.86rem;font-weight:800;color:#fde047">🪙 ${awk.priceGold.toLocaleString()} 金幣</span>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                ${!isAwakenedOwned && !canAffordAwk ? `<small style="color:#fda4af;font-weight:700">還差 ${(awk.priceGold - res.gold).toLocaleString()} 金幣</small>` : ""}
                ${awkBtn}
              </div>
            </div>
          </div>
        `;
      }

      if (isHackerTheme) {
        const badgeHtml = isEquipped
          ? `<span class="pill" style="background:rgba(16,185,129,0.22);color:#4ade80;border:1px solid rgba(74,222,128,0.6)">● ROOT 裝備中</span>`
          : isAdmin
            ? `<span class="pill" style="background:rgba(6,182,212,0.18);color:#67e8f9;border:1px solid rgba(34,211,238,0.5)">👑 管理員專屬免費</span>`
            : `<span class="pill" style="background:rgba(239,68,68,0.18);color:#fca5a5;border:1px solid rgba(248,113,113,0.45)">🔒 僅限管理員</span>`;

        return `
          <div class="shop-hacker-card">
            <div class="shop-hacker-stage" aria-hidden="true">
              <div class="shop-hacker-rain">01011001<br>ROOT:HEX<br>10110100<br>0x7F_SYS<br>01101010</div>
              <div class="shop-hacker-ring"></div>
              <div class="shop-hacker-cube"></div>
              <div class="shop-hacker-beam"></div>
              <div class="shop-hacker-tower"></div>
            </div>
            <div class="shop-card-body">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:1.08rem;color:#4ade80;font-family:ui-monospace,SFMono-Regular,Consolas,monospace">&gt;_ ${esc(skin.name)}</strong>
                ${badgeHtml}
              </div>
              <div style="font-size:0.8rem;color:#67e8f9;margin-top:3px;font-weight:700">${esc(skin.subtitle)}</div>
              <p style="font-size:0.84rem;color:#bbf7d0;opacity:0.88;line-height:1.55;margin:8px 0 12px">${esc(skin.desc)}</p>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                <span style="font-size:0.88rem;font-weight:800;color:#4ade80;font-family:ui-monospace,Consolas,monospace">${isAdmin ? "ACCESS: GRANTED (FREE)" : "ACCESS: ADMIN_ONLY"}</span>
                <div style="display:flex;gap:8px;align-items:center">${actionBtn}</div>
              </div>
            </div>
          </div>
        `;
      }

      if (isMeme67Theme) {
        return `
          <div class="shop-meme67-card">
            <div class="shop-67-stage" aria-hidden="true">
              <div class="shop-67-cone"></div>
              <div class="shop-67-ring"></div>
              <div class="shop-67-ring r2"></div>
              <div class="shop-67-num">67</div>
              <div class="shop-67-lens"></div>
              <div class="shop-67-base"></div>
            </div>
            <div class="shop-card-body">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <strong style="font-size:1.08rem;color:#f0f9ff">📽️ ${esc(skin.name)}</strong>
                ${isEquipped ? `<span class="pill ok">✨ 裝備中</span>` : isOwned ? `<span class="pill student">已擁有</span>` : `<span class="pill" style="background:rgba(56,189,248,0.2);color:#7dd3fc;border:1px solid rgba(56,189,248,0.45)">🔥 傳奇迷因</span>`}
              </div>
              <div style="font-size:0.8rem;color:#7dd3fc;margin-top:3px;font-weight:700">${esc(skin.subtitle)}</div>
              <p style="font-size:0.84rem;color:#cbd5e1;line-height:1.55;margin:8px 0 12px">${esc(skin.desc)}</p>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
                <span style="font-size:0.92rem;font-weight:800;color:#fde047">🪙 ${skin.priceGold.toLocaleString()} 金幣</span>
                <div style="display:flex;gap:8px;align-items:center">
                  ${!isOwned && !canAfford ? `<small style="color:#fda4af;font-weight:700">還差 ${(skin.priceGold - res.gold).toLocaleString()} 金幣</small>` : ""}
                  ${actionBtn}
                </div>
              </div>
            </div>
          </div>
        `;
      }

      return `
        <div class="shop-cosmic-card">
          <div class="shop-orb-stage" aria-hidden="true">
            <div class="shop-orb-ring r1"></div>
            <div class="shop-orb-ring r2"></div>
            <div class="shop-orb-core"></div>
            <div class="shop-orb-beam"></div>
            <div class="shop-orb-tower"></div>
          </div>
          <div class="shop-card-body">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <strong style="font-size:1.08rem;color:#f8fafc">🌌 ${esc(skin.name)}</strong>
              ${isAwakenedEquipped ? `<span class="pill ok">⚡ 覺醒裝備中</span>` : isEquipped ? `<span class="pill ok">✨ 裝備中</span>` : isOwned ? `<span class="pill student">已擁有</span>` : `<span class="pill admin">限定傳說</span>`}
            </div>
            <div style="font-size:0.8rem;color:#c4b5fd;margin-top:3px;font-weight:700">${esc(skin.subtitle)}</div>
            <p style="font-size:0.84rem;color:#cbd5e1;line-height:1.55;margin:8px 0 12px">${esc(skin.desc)}</p>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
              <span style="font-size:0.92rem;font-weight:800;color:#fde047">🪙 ${skin.priceGold.toLocaleString()} 金幣</span>
              <div style="display:flex;gap:8px;align-items:center">
                ${!isOwned && !canAfford ? `<small style="color:#fda4af;font-weight:700">還差 ${(skin.priceGold - res.gold).toLocaleString()} 金幣</small>` : ""}
                ${actionBtn}
              </div>
            </div>
            ${awkHtml}
          </div>
        </div>
      `;
    }).join("");

    App.openModal("🛍️ 王國造型商城", `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <span style="font-size:13px;color:#64748b">購買並裝備專屬 3D 王國皮膚，全服玩家在地圖上都能看見你的史詩外觀！</span>
        <span class="pill admin" style="font-size:0.88rem">🪙 目前金幣：<b>${res.gold.toLocaleString()}</b></span>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px">${cardsHtml}</div>
    `, true);

    document.querySelectorAll("[data-buy-skin]").forEach((btn) => {
      btn.onclick = async () => {
        const skinId = btn.dataset.buySkin;
        let targetItem = skins.find((s) => s.id === skinId);
        if (!targetItem) {
          for (const s of skins) {
            if (s.awakening && s.awakening.id === skinId) { targetItem = s.awakening; break; }
          }
        }
        if (!targetItem) return;
        const ok = App.confirmModal
          ? await App.confirmModal(`確定要花費 🪙 ${targetItem.priceGold.toLocaleString()} 金幣解鎖「${targetItem.name}」嗎？`, { title: "確認購買外觀", okText: "立即解鎖" })
          : confirm(`確定要花費 🪙 ${targetItem.priceGold.toLocaleString()} 金幣解鎖「${targetItem.name}」嗎？`);
        if (!ok) return;
        btn.disabled = true;
        try {
          const r = await App.api("buy_skin", { skin_id: skinId });
          App.sfx?.victory?.();
          applyKingdomUpdate(r);
          App.openShopModal();
          App.toast?.(`已解鎖「${targetItem.name}」！`, "ok");
        } catch (err) {
          App.toast?.(err.message, "error");
          btn.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-equip-skin]").forEach((btn) => {
      btn.onclick = async () => {
        const skinId = btn.dataset.equipSkin || "";
        btn.disabled = true;
        try {
          const r = await App.api("equip_skin", { skin_id: skinId });
          App.sfx?.click?.();
          applyKingdomUpdate(r);
          App.openShopModal();
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });
  };
})(window.HexRealm);

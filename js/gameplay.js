"use strict";

/* ============================================================
   js/gameplay.js — 星區戰術卡、功能建築改造、懶計算收成、答題與排行榜
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;
  let lastRegen = Date.now();
  let drag = null;
  let moved = false;

  // 計算所有己方「晶礦採集站」目前可領取的累計信用點（24 小時滿倉懶計算）
  App.calcPendingIncome = function () {
    if (!state.playerId) return { total: 0, count: 0, perHour: 0 };
    const nowMs = Date.now();
    let total = 0, count = 0, perHour = 0;
    const cfg = CONFIG.BUILDINGS.extractor;

    for (const t of Object.values(App.remoteTiles)) {
      if (!t || t.owner !== "player" || t.building !== "extractor") continue;
      if ((t.ownerId || t.updatedBy) !== state.playerId) continue;
      count++;
      const rate = t.type === "crystal" ? cfg.rateCrystal : cfg.rateNormal;
      perHour += rate;
      const lastMs = Date.parse(String(t.lastClaimAt || t.buildingBuiltAt || ""));
      if (Number.isFinite(lastMs)) {
        const hrs = Math.min(cfg.maxHours, Math.max(0, (nowMs - lastMs) / 3600000));
        total += Math.floor(hrs * rate);
      }
    }
    return { total, count, perHour };
  };

  App.calcTilePendingIncome = function (cell) {
    if (!cell || cell.building !== "extractor") return 0;
    const cfg = CONFIG.BUILDINGS.extractor;
    const rate = cell.type === "crystal" ? cfg.rateCrystal : cfg.rateNormal;
    const lastMs = Date.parse(String(cell.lastClaimAt || cell.buildingBuiltAt || ""));
    if (!Number.isFinite(lastMs)) return 0;
    const hrs = Math.min(cfg.maxHours, Math.max(0, (Date.now() - lastMs) / 3600000));
    return Math.floor(hrs * rate);
  };

  App.updateHUD = function () {
    const maxE = state.maxEnergy || CONFIG.BASE_MAX_ENERGY;
    state.energy = Math.min(maxE, state.energy);
    $("#energyText").textContent = `${state.energy} / ${maxE}`;
    $("#energyFill").style.width = `${Math.min(100, (state.energy / maxE) * 100)}%`;
    $("#coins").textContent = state.coins.toLocaleString("en-US");
    $("#territoryCount").textContent = String(state.territories);
    $("#streakCount").textContent = String(state.correctStreak || 0);
    $("#playerName").textContent = state.name || state.username || "尚未登入";
    $("#playerSubline").textContent = state.username
      ? `班級：${state.className || "未分班"}｜帳號：${state.username}`
      : "班級：—";
    $("#playerAvatar").style.filter = ["none", "hue-rotate(45deg)", "hue-rotate(120deg)", "hue-rotate(210deg)", "hue-rotate(300deg)"][state.avatar % 5];

    const isAdmin = Boolean(state.playerId && state.role === "admin");
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.style.display = isAdmin ? "inline-block" : "none";
    });
    const badge = $("#roleBadge");
    if (state.playerId) {
      badge.textContent = isAdmin ? "👑 管理員" : "👨‍🚀 學員";
      badge.classList.toggle("admin", isAdmin);
    } else {
      badge.textContent = "未登入";
      badge.classList.remove("admin");
    }

    // 公會數與待領取收成徽章
    const gCount = (state.guilds?.my_guilds || []).length;
    $("#guildCountBadge").textContent = `${gCount}/${CONFIG.MAX_CUSTOM_GUILDS}`;

    const inc = App.calcPendingIncome();
    $("#pendingIncomeBadge").textContent = inc.total > 0 ? `+${inc.total}` : `${inc.perHour}/時`;
    $("#btnClaimIncome").classList.toggle("ready", inc.total > 0);

    // 視角切換鈕文字
    const viewBtn = $("#btnToggleView");
    if (state.viewMode === "class") {
      viewBtn.textContent = "🏫 班級版圖";
      viewBtn.classList.add("class-mode");
    } else {
      viewBtn.textContent = "⚔️ 戰術視角";
      viewBtn.classList.remove("class-mode");
    }
  };

  App.tickEnergyAndIncome = function () {
    const mins = (Date.now() - lastRegen) / 60000;
    if (mins >= 1) {
      const maxE = state.maxEnergy || CONFIG.BASE_MAX_ENERGY;
      state.energy = Math.min(maxE, state.energy + Math.floor(mins) * CONFIG.ENERGY_REGEN_PER_MIN);
      lastRegen = Date.now();
    }
    App.updateHUD();
  };

  App.recountMyTerritories = function (sync = true) {
    if (!state.playerId) return;
    const myTiles = Object.entries(App.remoteTiles).filter(
      ([, t]) => t && t.owner === "player" && (t.ownerId || t.updatedBy) === state.playerId
    );
    const count = myTiles.length;
    // 計算「🌟 恆星能源核」帶來的能量上限加成
    const coreCount = myTiles.filter(([, t]) => t.type === "core").length;
    state.maxEnergy = CONFIG.BASE_MAX_ENERGY + Math.min(CONFIG.MAX_CORE_ENERGY_BONUS, coreCount * CONFIG.CORE_ENERGY_BONUS);

    if (!state.homeTile || !myTiles.some(([tk]) => tk === state.homeTile)) {
      const homeEntry = myTiles.find(([, t]) => t.isHome) || myTiles[0];
      if (homeEntry) state.homeTile = homeEntry[0];
    }
    if (count !== state.territories) {
      state.territories = count;
      App.updateHUD();
      if (sync) App.savePlayerState().catch(console.error);
    }
  };

  App.savePlayerState = async function () {
    if (!state.token || !state.playerId) return;
    await App.api("save_player", {
      world_id: App.WORLD_ID,
      data: {
        name: state.name,
        avatar: state.avatar,
        coins: state.coins,
        energy: state.energy,
        territories: state.territories,
        streak: state.correctStreak,
        homeTile: state.homeTile
      }
    });
  };

  App.handleClaimIncome = async function () {
    const btn = $("#btnClaimIncome");
    btn.disabled = true;
    try {
      const res = await App.api("claim_income");
      if (Array.isArray(res.updated_tiles)) {
        for (const u of res.updated_tiles) App.remoteTiles[u.tile_key] = u.tile;
      }
      if (Number.isFinite(res.coins)) state.coins = res.coins;
      App.updateHUD();
      App.renderMap();
      if (state.selected) {
        const refreshed = App.getTile(state.selected.q, state.selected.r);
        if (refreshed) App.openSectorCard(refreshed);
      }
      if (res.claimed > 0) {
        App.openModal("💎 星區採集收成", `<p class="info-text">已從 <b>${res.extractor_count}</b> 座晶礦採集站領取 <b style="color:#4ade80">+${res.claimed} 信用點</b>！<br>目前持有信用點：<b>${state.coins.toLocaleString()}</b></p><button class="primary" onclick="StarSector.closeModal()">確認</button>`);
      } else {
        App.openModal("💎 晶礦採集站", `<p class="info-text">${esc(res.message || "目前尚未累積可領取產出。")}<br><small style="color:#94a3b8">點擊自己的星區即可花費 300 信用點建造「💎 晶礦採集站」（每小時產 25～40 信用點，24 小時滿倉）。</small></p><button class="primary" onclick="StarSector.closeModal()">了解</button>`);
      }
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
    }
  };

  /* ============================================================
     星區戰術卡片（點擊任何星區滑出，包含改造設施與行動）
  ============================================================ */
  function actionFor(c) {
    if (c.owner === "player") return (c.ownerId || c.updatedBy) === state.playerId ? "train" : "attack";
    if (c.owner === "enemy") return "attack";
    return "expand";
  }
  function actionLabel(a) { return ({ expand: "星區擴張", attack: "星區進攻", train: "星區防禦強化" })[a]; }

  App.getQuestionCount = function (action, cell) {
    const difficulty =
      cell.owner === "enemy" && cell.hp >= 4 ? "hard"
      : cell.owner === "player" && cell.def >= 3 ? "hard"
      : cell.owner === "neutral" && cell.type === "habitable" ? "easy"
      : "normal";
    const diffRule = CONFIG.QUESTIONS_PER_DIFFICULTY[difficulty] || {};
    let count = Number(diffRule[action] ?? CONFIG.QUESTIONS_PER_ACTION[action] ?? 1);
    if (action === "attack") {
      count += Math.max(0, cell.hp - CONFIG.ENEMY_START_HP) * CONFIG.EXTRA_QUESTION_PER_ENEMY_HP;
      // 加入「📡 認知干擾塔」範圍防禦加題效果（最多 +2 題）
      count += App.getJammerBonusForTile(cell);
    } else if (action === "train") {
      count += Math.max(0, cell.def - 1) * CONFIG.EXTRA_QUESTION_PER_DEFENSE_LEVEL;
    }
    return Math.max(1, Math.min(CONFIG.MAX_QUESTIONS_PER_ACTION, Math.floor(count)));
  };

  App.closeSectorCard = function () {
    state.selected = null;
    $("#sectorCard").classList.add("hidden");
    App.renderMap();
  };

  App.openSectorCard = function (cell) {
    if (!cell) return;
    state.selected = cell;
    App.renderMap();

    const tk = App.tileKey(cell.q, cell.r);
    const ownerId = cell.ownerId || cell.updatedBy;
    const isMine = cell.owner === "player" && ownerId === state.playerId;
    const isHome = isMine && (tk === state.homeTile || cell.isHome);
    const isAllyTile = cell.owner === "player" && App.isAlly(ownerId);
    const adj = App.isAdjacentToMe(cell);
    const terrain = CONFIG.TERRAINS[cell.type] || CONFIG.TERRAINS.habitable;
    const buildingCfg = cell.building ? CONFIG.BUILDINGS[cell.building] : null;
    const jammerExtra = App.getJammerBonusForTile(cell);
    const underTurret = App.isUnderEnemyTurret(cell);

    let ownerBadge = `<span class="pill student">🌌 中立星區</span>`;
    if (isMine) {
      ownerBadge = isHome
        ? `<span class="pill admin">★ 你的母星（我家）</span>`
        : `<span class="pill ok">你的星區</span>`;
    } else if (cell.owner === "player") {
      const pName = App.getPlayerDisplayName(ownerId);
      const pCls = App.getPlayerClassName(ownerId);
      ownerBadge = isAllyTile
        ? `<span class="pill ok">🤝 盟友：${esc(pName)}（${esc(pCls)}）</span>`
        : `<span class="pill warn">🚩 ${esc(pName)}（${esc(pCls)}）</span>`;
    } else if (cell.owner === "enemy") {
      ownerBadge = `<span class="pill off">👾 叛軍守衛星區</span>`;
    }

    const metaPills = [
      `<span class="pill student">${terrain.icon} ${terrain.name}：${terrain.bonus}</span>`
    ];
    if (cell.owner !== "neutral") {
      metaPills.push(`<span class="pill ok">♥ HP ${cell.hp}｜🛡 防禦 ${cell.def}</span>`);
    }
    if (buildingCfg) {
      let bExtra = "";
      if (cell.building === "extractor") {
        const rate = cell.type === "crystal" ? buildingCfg.rateCrystal : buildingCfg.rateNormal;
        const pending = App.calcTilePendingIncome(cell);
        bExtra = `（${rate}/時，待收 +${pending}）`;
      }
      metaPills.push(`<span class="pill violet">${buildingCfg.icon} ${buildingCfg.name}${bExtra}</span>`);
    }
    if (jammerExtra > 0) {
      metaPills.push(`<span class="pill violet">📡 干擾塔保護：被攻多答 +${jammerExtra} 題</span>`);
    }
    if (underTurret) {
      metaPills.push(`<span class="pill off">☄️ 位於敵方軌道砲射程（每日 -1 HP 最低留 1）</span>`);
    }
    if (isAllyTile) {
      const shared = App.allyGuildNames(ownerId).join("、");
      metaPills.push(`<span class="pill ok">共同公會：${esc(shared)}（互不攻擊）</span>`);
    }

    // 計算動作按鈕
    let actionsHtml = "";
    if (isMine) {
      const trainCost = CONFIG.ENERGY_COST.train;
      const trainQ = App.getQuestionCount("train", cell);
      if (cell.building === "extractor") {
        actionsHtml += `<button class="secondary" disabled title="採集站 HP 鎖定為 1">🛡️ 採集站不可強化</button>`;
      } else {
        actionsHtml += `<button class="primary" id="actQuizMain">🛡️ 答題強化防禦 (-${trainCost}⚡｜${trainQ}題)</button>`;
      }

      if (!cell.building) {
        actionsHtml += `
          <button class="emerald-btn" data-build="extractor" title="${esc(CONFIG.BUILDINGS.extractor.desc)}">💎 建採集站 (${CONFIG.BUILDINGS.extractor.cost})</button>
          <button class="danger" data-build="turret" title="${esc(CONFIG.BUILDINGS.turret.desc)}">☄️ 建軌道砲 (${CONFIG.BUILDINGS.turret.cost})</button>
          <button class="secondary" style="border-color:#a78bfa;color:#ddd6fe" data-build="jammer" title="${esc(CONFIG.BUILDINGS.jammer.desc)}">📡 建干擾塔 (${CONFIG.BUILDINGS.jammer.cost})</button>
        `;
      } else {
        if (cell.building === "extractor" && App.calcTilePendingIncome(cell) > 0) {
          actionsHtml += `<button class="emerald-btn" id="actClaimQuick">💎 立即收成</button>`;
        }
        const refund = Math.floor(CONFIG.BUILDINGS[cell.building].cost * 0.5);
        actionsHtml += `<button class="danger" id="actDemolish">🔧 拆除設施（退還 ${refund}）</button>`;
      }
    } else if (isAllyTile) {
      actionsHtml = `<button class="secondary" disabled>🤝 同自訂公會盟友星區（互不攻擊）</button>`;
    } else if (!adj) {
      actionsHtml = `<button class="secondary" disabled>🔒 需與你的星區相鄰才可${cell.owner === "neutral" ? "擴張" : "進攻"}</button>`;
    } else {
      const act = actionFor(cell);
      const cost = CONFIG.ENERGY_COST[act];
      const qCount = App.getQuestionCount(act, cell);
      if (act === "expand") {
        actionsHtml = `<button class="emerald-btn" id="actQuizMain">🚀 答題擴張星區 (-${cost}⚡｜${qCount}題)</button>`;
      } else {
        actionsHtml = `<button class="danger" id="actQuizMain">⚔️ 答題發動進攻 (-${cost}⚡｜${qCount}題${jammerExtra ? `含干擾+${jammerExtra}` : ""})</button>`;
      }
    }

    $("#sectorCardBody").innerHTML = `
      <div class="sector-head">
       <h3>${terrain.icon} 星區 (${cell.q}, ${cell.r})</h3>
       ${ownerBadge}
      </div>
      <div class="sector-meta">${metaPills.join("")}</div>
      <div class="sector-actions">${actionsHtml}</div>
    `;
    $("#sectorCard").classList.remove("hidden");

    const mainBtn = $("#actQuizMain");
    if (mainBtn) mainBtn.onclick = () => App.beginAction(cell);

    const claimBtn = $("#actClaimQuick");
    if (claimBtn) claimBtn.onclick = App.handleClaimIncome;

    document.querySelectorAll("[data-build]").forEach((btn) => {
      btn.onclick = () => handleBuildFacility(cell, btn.dataset.build);
    });

    const demBtn = $("#actDemolish");
    if (demBtn) demBtn.onclick = () => handleDemolishFacility(cell);
  };

  async function handleBuildFacility(cell, building) {
    const cfg = CONFIG.BUILDINGS[building];
    if (!cfg) return;
    if (state.coins < cfg.cost) {
      alert(`信用點不足！建造「${cfg.name}」需要 ${cfg.cost} 信用點，你目前有 ${state.coins} 信用點。`);
      return;
    }
    if (!confirm(`確定花費 ${cfg.cost} 信用點，在 (${cell.q}, ${cell.r}) 建造「${cfg.icon} ${cfg.name}」嗎？\n\n說明：${cfg.desc}`)) return;

    try {
      const res = await App.api("build_facility", {
        tile_key: App.tileKey(cell.q, cell.r),
        building
      });
      App.remoteTiles[App.tileKey(cell.q, cell.r)] = res.tile;
      if (Number.isFinite(res.coins)) state.coins = res.coins;
      App.updateHUD();
      const refreshed = App.getTile(cell.q, cell.r);
      App.openSectorCard(refreshed);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDemolishFacility(cell) {
    const cfg = CONFIG.BUILDINGS[cell.building];
    const refund = cfg ? Math.floor(cfg.cost * 0.5) : 0;
    if (!confirm(`確定拆除「${cfg?.name || "設施"}」嗎？將退還 50% 信用點（+${refund}）${cell.building === "extractor" ? "並自動結算待領產出" : ""}。`)) return;
    try {
      const res = await App.api("demolish_facility", { tile_key: App.tileKey(cell.q, cell.r) });
      App.remoteTiles[App.tileKey(cell.q, cell.r)] = res.tile;
      if (Number.isFinite(res.coins)) state.coins = res.coins;
      App.updateHUD();
      App.openSectorCard(App.getTile(cell.q, cell.r));
    } catch (err) {
      alert(err.message);
    }
  }

  /* ============================================================
     答題流程（保持既有答題機制不變 ＋ 干擾塔額外題數）
  ============================================================ */
  App.beginAction = async function (cell) {
    if (!state.playerId) return;
    const ownerId = cell.ownerId || cell.updatedBy;
    const isMine = cell.owner === "player" && ownerId === state.playerId;

    if (cell.owner === "player" && App.isAlly(ownerId)) {
      App.openModal("🤝 同盟保護", `<p class="info-text">這塊星區屬於你的自訂公會盟友，雙方互不攻擊。</p><button class="primary" onclick="StarSector.closeModal()">了解</button>`);
      return;
    }
    if (!isMine && !App.isAdjacentToMe(cell)) {
      App.openModal("無法抵達", `<p class="info-text">目標星區未與你的星域相鄰，請先擴張相鄰星區。</p><button class="primary" onclick="StarSector.closeModal()">知道了</button>`);
      return;
    }

    const action = actionFor(cell);
    if (action === "train" && cell.building === "extractor") {
      App.openModal("無法強化", `<p class="info-text">晶礦採集站為高價值經濟設施，HP 鎖定為 1，無法強化加血。</p><button class="primary" onclick="StarSector.closeModal()">了解</button>`);
      return;
    }

    const cost = CONFIG.ENERGY_COST[action];
    if (state.energy < cost) {
      App.openModal("能量不足", `<p class="info-text">進行「${actionLabel(action)}」需要 ${cost} 點能量，目前只有 ${state.energy} 點。</p><button class="primary" onclick="StarSector.closeModal()">了解</button>`);
      return;
    }

    const total = App.getQuestionCount(action, cell);
    const jammerExtra = action === "attack" ? App.getJammerBonusForTile(cell) : 0;
    App.openModal(`📡 ${actionLabel(action)}`, `<p class="info-text">正在從題庫系統連線抽題…</p>`);
    try {
      const res = await App.api("get_questions", { category: state.category, count: total });
      if (Array.isArray(res.categories)) state.categories = res.categories;
      const questions = (res.questions || []).map((q) => ({
        q: q.question,
        a: q.options,
        c: Number(q.correct_index),
        e: q.explanation || "無解析",
        category: q.category
      }));
      state.quiz = { cell, action, cost, jammerExtra, questions, index: 0, correctCount: 0, answered: false, energyCharged: false };
      renderQuizQuestion();
    } catch (err) {
      App.openModal("無法開始答題", `<p class="info-text">${esc(err.message)}</p><button class="primary" onclick="StarSector.closeModal()">關閉</button>`);
    }
  };

  function renderQuizQuestion() {
    const z = state.quiz; if (!z) return;
    const q = z.questions[z.index]; z.answered = false;
    const letters = "ＡＢＣＤＥＦ";
    const options = q.a.map((a, i) => `<button class="answer" data-answer="${i}">${letters[i] || (i + 1)}． ${esc(a)}</button>`).join("");
    const jamNote = z.jammerExtra > 0 ? `　｜　<span class="pill violet">📡 干擾塔 +${z.jammerExtra} 題</span>` : "";

    App.openModal(
      `📡 ${actionLabel(z.action)}`,
      `<p class="info-text">目標星區：(${z.cell.q}, ${z.cell.r})　｜　分類：<b>${esc(q.category || "一般")}</b>　｜　消耗能量：${z.cost}${jamNote}<br><b>題目進度：（${z.index + 1}/${z.questions.length}）</b>　已答對：${z.correctCount}</p>
       <div class="question">${esc(q.q)}</div>
       <div class="answers">${options}</div>
       <div id="feedback"></div>
       <div id="explain"></div>
       <button class="primary" id="continue" style="display:none">${z.index + 1 === z.questions.length ? "完成並結算" : "下一題"}</button>`
    );
    document.querySelectorAll("[data-answer]").forEach((b) => b.addEventListener("click", () => answerQuiz(Number(b.dataset.answer))));
    $("#continue").addEventListener("click", nextQuestion);
  }

  function answerQuiz(index) {
    const z = state.quiz; if (!z || z.answered) return;
    z.answered = true;
    const q = z.questions[z.index], good = index === q.c;
    if (good) z.correctCount++;
    document.querySelectorAll("[data-answer]").forEach((b, i) => {
      b.disabled = true;
      if (i === q.c) b.classList.add("correct");
      if (i === index && !good) b.classList.add("wrong");
    });
    $("#feedback").textContent = good ? "🎉 回答正確！" : "再接再厲！這題沒有答對。";
    $("#feedback").style.color = good ? "#4ade80" : "#fb7185";
    $("#explain").innerHTML = `<p class="info-text">解析：${esc(q.e)}</p>`;
    $("#continue").style.display = "inline-block";
  }

  function nextQuestion() {
    const z = state.quiz; if (!z || !z.answered) return;
    if (z.index + 1 < z.questions.length) { z.index++; renderQuizQuestion(); }
    else finishAction();
  }

  async function finishAction() {
    const z = state.quiz; if (!z || z.saving) return; z.saving = true;
    const c = z.cell;
    const required = Math.ceil(z.questions.length * CONFIG.MIN_CORRECT_RATE);
    const passed = z.correctCount >= required;
    if (!z.energyCharged) { state.energy = Math.max(0, state.energy - z.cost); z.energyCharged = true; }

    try {
      if (!passed) {
        state.correctStreak = 0;
        await App.savePlayerState();
        const summary = `本次共答 ${z.questions.length} 題，答對 ${z.correctCount} 題（需至少 ${required} 題）。`;
        App.closeModal(); App.updateHUD();
        App.openModal("📘 行動未成功", `<p class="info-text">${summary}<br>正確題數未達門檻，星區狀態維持不變。</p><button class="primary" onclick="StarSector.closeModal()">返回星圖</button>`);
        return;
      }

      const res = await App.api("tile_action", {
        world_id: App.WORLD_ID,
        tile_key: App.tileKey(c.q, c.r),
        tile_action: z.action
      });

      App.remoteTiles[App.tileKey(c.q, c.r)] = res.tile;
      App.recountMyTerritories(false);
      state.coins += CONFIG.CORRECT_COINS[z.action];
      state.correctStreak++;
      await App.savePlayerState();

      const summary = `本次共答 ${z.questions.length} 題，答對 ${z.correctCount} 題（需至少 ${required} 題）。`;
      App.closeModal();
      App.updateHUD();
      App.renderMap();
      const refreshed = App.getTile(c.q, c.r);
      if (refreshed) App.openSectorCard(refreshed);
      App.openModal("🎉 行動成功", `<p class="info-text">${summary}<br>已完成「${actionLabel(z.action)}」，獲得 <b style="color:#4ade80">+${CONFIG.CORRECT_COINS[z.action]} 信用點</b>！</p><button class="primary" onclick="StarSector.closeModal()">返回星圖</button>`);
    } catch (err) {
      z.saving = false; App.updateHUD();
      App.openModal("同步失敗", `<p class="info-text">${esc(err.message)}</p><button class="primary" onclick="StarSector.closeModal()">關閉</button>`);
    }
  }

  /* ============================================================
     排行榜（班級爭霸榜 / 自訂公會榜 / 指揮官榜）、設定與指南
  ============================================================ */
  App.openLeaderboardModal = async function (tab = "class") {
    App.openModal(
      "🏆 星域勢力排行榜",
      `<div class="tabs">
         <button class="tab-btn ${tab === "class" ? "active" : ""}" id="lbClass">🏫 班級爭霸榜</button>
         <button class="tab-btn ${tab === "guild" ? "active" : ""}" id="lbGuild">🤝 自訂公會榜</button>
         <button class="tab-btn ${tab === "player" ? "active" : ""}" id="lbPlayer">👨‍🚀 指揮官榜</button>
       </div>
       <div id="lbBody"><p class="info-text">載入最新戰績…</p></div>`,
      true
    );
    $("#lbClass").onclick = () => App.openLeaderboardModal("class");
    $("#lbGuild").onclick = () => App.openLeaderboardModal("guild");
    $("#lbPlayer").onclick = () => App.openLeaderboardModal("player");

    try { await App.refreshGuilds(); } catch {}

    if (tab === "class") {
      const list = state.guilds.class_leaderboard || [];
      const rows = list.map((c, idx) => {
        const isMyCls = c.class_name === (state.className || "未分班");
        return `<tr style="${isMyCls ? "background:rgba(34,197,94,0.14);font-weight:800" : ""}">
          <td>#${idx + 1}</td>
          <td>🏫 ${esc(c.class_name)}${isMyCls ? "（你的班級）" : ""}</td>
          <td>${c.members} 人</td>
          <td><b>${c.territories}</b> 星區</td>
          <td>💎 ${Number(c.coins || 0).toLocaleString()}</td>
        </tr>`;
      }).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>班級公會</th><th>人數</th><th>總掌控星區</th><th>總信用點</th></tr></thead><tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:16px">尚無資料</td></tr>`}</tbody></table></div>`;
    } else if (tab === "guild") {
      const list = state.guilds.guild_leaderboard || [];
      const rows = list.map((g, idx) => `<tr>
        <td>#${idx + 1}</td>
        <td><i class="swatch" style="background:${esc(g.color)};border-color:#fff8"></i><b>${esc(g.name)}</b></td>
        <td>${g.member_count} 人</td>
        <td><b>${g.territories}</b> 星區</td>
        <td>💎 ${Number(g.coins || 0).toLocaleString()}</td>
      </tr>`).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>自訂公會</th><th>成員數</th><th>合計星區</th><th>合計信用點</th></tr></thead><tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:16px">目前還沒有自訂公會</td></tr>`}</tbody></table></div>`;
    } else {
      const list = Object.entries(App.remotePlayers)
        .map(([uid, d]) => ({ uid, name: d.name || "指揮官", className: d.className || "未分班", territories: Number(d.territories || 0), coins: Number(d.coins || 0), streak: Number(d.streak || 0) }))
        .sort((a, b) => b.territories - a.territories || b.coins - a.coins)
        .slice(0, 50);
      const rows = list.map((p, idx) => {
        const isMe = p.uid === state.playerId;
        const allyTag = App.isAlly(p.uid) ? ` <span class="pill ok">🤝 盟友</span>` : "";
        return `<tr style="${isMe ? "background:rgba(34,197,94,0.14);font-weight:800" : ""}">
          <td>#${idx + 1}</td>
          <td>${esc(p.name)}${isMe ? "（你）" : ""}${allyTag}</td>
          <td>${esc(p.className)}</td>
          <td><b>${p.territories}</b> 星區</td>
          <td>💎 ${p.coins.toLocaleString()}</td>
          <td>🔥 ${p.streak}</td>
        </tr>`;
      }).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>指揮官</th><th>班級</th><th>星區數</th><th>信用點</th><th>連勝</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="text-align:center;padding:16px">尚無資料</td></tr>`}</tbody></table></div>`;
    }
  };

  App.openSettingsModal = function () {
    const catOpts = [`<option value="all" ${state.category === "all" ? "selected" : ""}>全部題庫（隨機抽取）</option>`]
      .concat(state.categories.map((c) => `<option value="${esc(c)}" ${state.category === c ? "selected" : ""}>${esc(c)}</option>`)).join("");

    App.openModal("⚙ 指揮官設定", `
      <div class="field"><label>指揮官顯示名稱</label><input id="settingName" value="${esc(state.name)}" maxlength="30"></div>
      <div class="field"><label>答題題庫分類（由管理員透過 JSON 匯入管理）</label><select id="settingCategory">${catOpts}</select></div>
      <button class="primary" id="saveSetting">儲存設定</button>
    `);
    $("#saveSetting").onclick = async () => {
      state.name = $("#settingName").value.trim() || state.username;
      state.category = $("#settingCategory").value || "all";
      App.updateHUD();
      await App.savePlayerState().catch(console.error);
      App.closeModal();
    };
  };

  App.openGuideModal = function () {
    App.openModal("❔ 星域紀元｜戰略作戰指南", `
      <div class="admin-card">
       <h3>1. 基本操作與地形加成</h3>
       <p class="info-text" style="margin:0;font-size:13px">
        • <b>★ 母星</b> 是你的基地，點右上「★ 回到母星」可隨時飛回。<br>
        • 點選星區會從下方滑出<b>戰術卡</b>，可進行答題擴張、進攻、強化或建造設施。<br>
        • <b>☄️ 隕石帶</b>：佔領時天然防禦 +1、HP +1。<br>
        • <b>💎 晶礦星帶</b>：蓋「晶礦採集站」產量 +60%（40 信用點/時）。<br>
        • <b>🌟 恆星能源核</b>：每佔 1 格提升能量上限 +15（最多 +90）。
       </p>
      </div>
      <div class="admin-card">
       <h3>2. 三大功能型星區改造（花信用點）</h3>
       <p class="info-text" style="margin:0;font-size:13px">
        • <b>💎 晶礦採集站（300）</b>：每小時產 25 信用點（晶礦帶 40/時），24 小時滿倉；HP 鎖定 1（不可訓練），建議藏在領地內圈保護！<br>
        • <b>☄️ 軌道脈衝砲（450）</b>：射程 2 格，每天對範圍內非盟友敵方星區削弱 -1 HP（最低保留 1 HP，不傷盟友）。<br>
        • <b>📡 認知干擾塔（400）</b>：保護自身與周圍 1 格己方星區，敵人來攻時需額外多答 +1 題（範圍內最多疊加 +2 題封頂）。
       </p>
      </div>
      <div class="admin-card">
       <h3>3. 班級競爭 × 多盟友自訂公會</h3>
       <p class="info-text" style="margin:0;font-size:13px">
        • 每位學員皆隸屬<b>強制班級公會</b>，共同競爭「班級爭霸榜」（可點右上切換 <b>🏫 班級版圖視角</b>）。<br>
        • 每人最多可透過 6 碼分享碼加入 <b>3 個自訂公會</b>（可跨班、不限人數）。同自訂公會盟友標記為 <b>🤝</b>，彼此<b>互不攻擊且軌道砲不誤傷</b>；同班不同公會則可自由切磋！
       </p>
      </div>
    `);
  };

  /* ============================================================
     星圖滑鼠／觸控互動與 Hover 浮動資訊卡
  ============================================================ */
  App.bindMapInteractions = function () {
    const canvas = $("#mapCanvas");
    const tooltip = $("#tileTooltip");

    function updateTooltip(clientX, clientY, cell) {
      if (!cell || drag) { tooltip.style.display = "none"; return; }
      const tk = App.tileKey(cell.q, cell.r);
      const ownerId = cell.ownerId || cell.updatedBy;
      const isMine = cell.owner === "player" && ownerId === state.playerId;
      const isHome = isMine && (tk === state.homeTile || cell.isHome);
      const isAllyTile = cell.owner === "player" && App.isAlly(ownerId);
      const terrain = CONFIG.TERRAINS[cell.type] || CONFIG.TERRAINS.habitable;
      const bCfg = cell.building ? CONFIG.BUILDINGS[cell.building] : null;
      const jam = App.getJammerBonusForTile(cell);

      let title = "", sub = "";
      if (isMine) {
        title = isHome ? "★ 你的母星（我家）" : "🟩 你的星區";
        sub = `HP ${cell.hp}｜防禦 ${cell.def}${bCfg ? `｜${bCfg.icon}${bCfg.name}` : ""}`;
      } else if (cell.owner === "player") {
        const pName = App.getPlayerDisplayName(ownerId);
        const pCls = App.getPlayerClassName(ownerId);
        title = isAllyTile ? `🤝 盟友：${pName} (${pCls})` : `🚩 ${pName} (${pCls})`;
        sub = isAllyTile ? "同自訂公會盟友（互不攻擊）" : `HP ${cell.hp}${jam ? `｜📡 干擾 +${jam} 題` : ""}${bCfg ? `｜${bCfg.icon}${bCfg.name}` : ""}`;
      } else if (cell.owner === "enemy") {
        title = "👾 叛軍守衛星區";
        sub = `HP ${cell.hp}｜點擊查看進攻資訊`;
      } else {
        title = `${terrain.icon} 中立・${terrain.name}`;
        sub = App.isAdjacentToMe(cell) ? `可答題擴張 (-${CONFIG.ENERGY_COST.expand}⚡)` : "需先佔領相鄰星區";
      }

      tooltip.innerHTML = `<b>${esc(title)}</b> <small style="color:#94a3b8">(${cell.q}, ${cell.r})</small><br><span style="color:#cbd5e1">${esc(sub)}</span>`;
      tooltip.style.left = `${Math.min(window.innerWidth - 275, clientX + 14)}px`;
      tooltip.style.top = `${Math.min(window.innerHeight - 75, clientY + 14)}px`;
      tooltip.style.display = "block";
    }

    canvas.addEventListener("pointerdown", (e) => {
      drag = { x: e.clientX, y: e.clientY, ox: App.view.x, oy: App.view.y };
      moved = false;
      canvas.classList.add("dragging");
      canvas.setPointerCapture(e.pointerId);
      tooltip.style.display = "none";
    });

    canvas.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        if (moved) { App.view.x = drag.ox + dx; App.view.y = drag.oy + dy; App.renderMap(); }
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const c = App.cellAt(e.clientX - rect.left, e.clientY - rect.top);
      const prev = state.hovered;
      state.hovered = c;
      updateTooltip(e.clientX, e.clientY, c);
      if ((prev?.q !== c?.q) || (prev?.r !== c?.r)) App.renderMap();
    });

    canvas.addEventListener("pointerleave", () => {
      state.hovered = null;
      tooltip.style.display = "none";
      App.renderMap();
    });

    canvas.addEventListener("pointerup", (e) => {
      canvas.classList.remove("dragging");
      if (!drag) return;
      if (!moved) {
        const rect = canvas.getBoundingClientRect();
        const c = App.cellAt(e.clientX - rect.left, e.clientY - rect.top);
        if (c) App.openSectorCard(c);
        else App.closeSectorCard();
      }
      drag = null;
    });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top, old = App.view.scale;
      App.view.scale = Math.max(CONFIG.ZOOM_MIN, Math.min(CONFIG.ZOOM_MAX, App.view.scale * (e.deltaY < 0 ? 1.12 : 0.89)));
      App.view.x = mx - (mx - App.view.x) * App.view.scale / old;
      App.view.y = my - (my - App.view.y) * App.view.scale / old;
      App.renderMap();
    }, { passive: false });
  };
})(window.StarSector);

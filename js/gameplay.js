"use strict";

/* ============================================================
   js/gameplay.js — 領地建設、資源懶計算、純淨答題、自動攻城引擎、戰報與排行
   《六角王國｜HEX REALM》
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG, FACILITIES, TERRAINS, EDGE_DIRS } = App;

  const BUILDABLE_TYPES = ["house", "farm", "mine", "barracks", "wall", "tower"];

  function kName(k) {
    return k?.kingdom_name || k?.name || "未命名王國";
  }

  function kColor(k) {
    return k?.banner_color || k?.color || "#2563eb";
  }

  function getFacilityCfg(type) {
    if (FACILITIES && FACILITIES[type]) return FACILITIES[type];
    return { name: "空地", icon: "🌿", maxLv: 3, hp: [0, 60, 60, 60], desc: "可建造王國設施" };
  }

  function getTerrainCfg(terrain) {
    if (TERRAINS && TERRAINS[terrain]) return TERRAINS[terrain];
    return { name: "翠綠草原", icon: "🌿", bonus: "適合自由建造各類王國設施" };
  }

  function getFacilityHp(type, lv = 1) {
    const f = getFacilityCfg(type);
    const level = Math.max(1, Math.min(3, Number(lv) || 1));
    if (Array.isArray(f.hp)) return Number(f.hp[level] ?? f.hp[1] ?? 100);
    return 100;
  }

  function getTowerDmg(lv = 1) {
    const f = getFacilityCfg("tower");
    const level = Math.max(1, Math.min(3, Number(lv) || 1));
    if (Array.isArray(f.dmg)) return Number(f.dmg[level] ?? 3);
    return 3;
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

    const food = Math.min(stats.foodCap, Math.floor(Number(kingdom.food || 0) + elapsedHrs * stats.foodRate));
    const gold = Math.min(stats.goldCap, Math.floor(Number(kingdom.gold || 0) + elapsedHrs * stats.goldRate));
    const soldiers = Math.min(stats.popCap, Math.floor(Number(kingdom.soldiers || 0) + elapsedHrs * stats.soldierRate));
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
      $("#playerSubline").textContent = state.username
        ? `班級：${state.className || "未分班"}｜帳號：${state.username}`
        : "班級：—";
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
        shieldEl.textContent = `🛡️ 護盾剩餘 ${mins} 分`;
        shieldEl.style.display = "inline-flex";
      } else {
        shieldEl.textContent = "";
        shieldEl.style.display = "none";
      }
    }

    const isAdmin = Boolean(state.playerId && state.role === "admin");
    document.querySelectorAll(".admin-only").forEach((el) => {
      el.style.display = isAdmin ? "inline-flex" : "none";
    });
    const badge = $("#roleBadge");
    if (badge) {
      if (state.playerId) {
        badge.textContent = isAdmin ? "👑 管理員" : "🏰 領主";
        badge.classList.toggle("admin", isAdmin);
        badge.classList.toggle("student", !isAdmin);
      } else {
        badge.textContent = "未登入";
        badge.classList.remove("admin");
      }
    }
  };

  App.tickResources = function () {
    if (!state.playerId || !state.kingdom) return;
    App.updateHUD();
    if (state.siege) updateSiegeBar();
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
        btn.textContent = "✅ 已同步";
        setTimeout(() => { btn.textContent = old; }, 1100);
      }
    } catch (err) {
      alert(err.message);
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
      const lv = Math.max(1, Math.min(3, Number(tile.lv || 1)));
      const fCfg = getFacilityCfg(type);
      const hp = Number(tile.hp || getFacilityHp(type, lv));

      let prodText = fCfg.desc || "";
      if (type === "farm") {
        const rate = lv * (terrain === "wheat" ? 45 : 30);
        prodText = `產出：+${rate} 糧食/時${terrain === "wheat" ? "（沃土麥田加成）" : ""}`;
      } else if (type === "mine") {
        const rate = lv * (terrain === "gold_vein" ? 40 : 25);
        prodText = `產出：+${rate} 金幣/時${terrain === "gold_vein" ? "（金礦脈加成）" : ""}`;
      } else if (type === "house") {
        prodText = `人口上限 +${lv * 15}`;
      } else if (type === "barracks") {
        prodText = `自動訓練 +${lv * 6} 士兵/時`;
      } else if (type === "tower") {
        prodText = `防禦箭塔：每 3 秒造成 ${getTowerDmg(lv)} 兵力傷害（射程 2 格）`;
      }

      let bodyHtml = `
        <div class="sector-head">
          <h3>${fCfg.icon} ${esc(fCfg.name)}${type !== "empty" ? ` <small>Lv.${lv}</small>` : ""} <small style="color:#64748b">(${q}, ${r})</small></h3>
          <span class="pill ok">我的領地</span>
        </div>
        <div class="sector-meta">
          <span class="pill student">${tCfg.icon} ${esc(tCfg.name)}：${esc(tCfg.bonus)}</span>
          ${type !== "empty" ? `<span class="pill ok">🛡️ 耐久 ${hp} HP</span>` : ""}
          <span class="pill student">${esc(prodText)}</span>
        </div>
      `;

      if (type === "empty") {
        const cards = BUILDABLE_TYPES.map((bType) => {
          const b = getFacilityCfg(bType);
          return `
            <button type="button" class="facility-btn" data-build-type="${bType}" title="${esc(b.desc || "")}">
              <div class="fac-top"><span>${b.icon} <b>${esc(b.name)}</b></span></div>
              <div class="fac-cost">🌾${b.food || 0} 🪙${b.gold || 0}</div>
            </button>
          `;
        }).join("");
        bodyHtml += `<div class="facility-grid">${cards}</div>`;
      } else {
        let actionsHtml = "";
        if (lv < (fCfg.maxLv || 3)) {
          const upCost = App.getUpgradeCost(type, lv + 1);
          actionsHtml += `<button type="button" class="primary" id="actUpgradeTile">⬆️ 升級至 Lv.${lv + 1}（🌾${upCost.food} 🪙${upCost.gold}）</button>`;
        } else {
          actionsHtml += `<button type="button" class="secondary" disabled>✨ 已達最高等級 Lv.3</button>`;
        }
        if (type === "barracks") {
          const rf = CONFIG.RECRUIT_FOOD || 12;
          const rg = CONFIG.RECRUIT_GOLD || 8;
          actionsHtml += `
            <button type="button" class="emerald-btn" data-recruit="5">⚔️ 立即徵兵 +5（🌾${rf * 5} 🪙${rg * 5}）</button>
            <button type="button" class="emerald-btn" data-recruit="10">⚔️ 立即徵兵 +10（🌾${rf * 10} 🪙${rg * 10}）</button>
          `;
        }
        if (type !== "capital") {
          actionsHtml += `<button type="button" class="danger" id="actDemolishTile">🗑️ 拆除（退還 50%）</button>`;
        }
        bodyHtml += `<div class="sector-actions">${actionsHtml}</div>`;
      }

      $("#sectorCardBody").innerHTML = bodyHtml;
      $("#sectorCard").classList.remove("hidden");

      document.querySelectorAll("[data-build-type]").forEach((btn) => {
        btn.onclick = () => handleBuildTile(q, r, btn.dataset.buildType);
      });
      const upBtn = $("#actUpgradeTile");
      if (upBtn) upBtn.onclick = () => handleUpgradeTile(q, r);
      const demBtn = $("#actDemolishTile");
      if (demBtn) demBtn.onclick = () => handleDemolishTile(q, r);
      document.querySelectorAll("[data-recruit]").forEach((btn) => {
        btn.onclick = () => handleRecruitSoldiers(Number(btn.dataset.recruit));
      });
      return;
    }

    // Case B: 無人相鄰陸地（非水域）
    if (!ownerId) {
      const isWater = terrain === "water";
      const adjacent = !isWater && App.isAdjacentToMyKingdom(q, r);
      const tileCount = Object.keys(state.kingdom?.tiles || {}).length;
      const cost = App.getExpandCost(tileCount, false);
      const half = App.getExpandCost(tileCount, true);

      let actionsHtml = "";
      if (isWater) {
        actionsHtml = `<button type="button" class="secondary" disabled>🌊 蔚藍海域無法擴張國土</button>`;
      } else if (!adjacent) {
        actionsHtml = `<button type="button" class="secondary" disabled>🔒 需與你的王國領地相鄰才可擴張</button>`;
      } else {
        actionsHtml = `
          <button type="button" class="primary" id="actExpandNormal">🌱 擴張國土（🌾${cost.food} 🪙${cost.gold}）</button>
          <button type="button" class="emerald-btn" id="actExpandQuiz">📚 答題半價擴張（🌾${half.food} 🪙${half.gold}）</button>
        `;
      }

      $("#sectorCardBody").innerHTML = `
        <div class="sector-head">
          <h3>${tCfg.icon} 無主・${esc(tCfg.name)} <small style="color:#64748b">(${q}, ${r})</small></h3>
          <span class="pill student">${isWater ? "海洋" : "可拓荒"}</span>
        </div>
        <div class="sector-meta">
          <span class="pill student">${esc(tCfg.bonus)}</span>
        </div>
        <div class="sector-actions">${actionsHtml}</div>
      `;
      $("#sectorCard").classList.remove("hidden");

      const normBtn = $("#actExpandNormal");
      if (normBtn) normBtn.onclick = () => handleExpandTile(q, r, false);
      const quizBtn = $("#actExpandQuiz");
      if (quizBtn) quizBtn.onclick = () => openExpandDiscountQuiz(q, r);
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
    const tile = enemy?.tiles?.[tk];
    const fCfg = tile ? getFacilityCfg(tile.type || "empty") : getFacilityCfg("empty");

    let actionHtml = "";
    if (isAlly) {
      actionHtml = `<button type="button" class="secondary" disabled>🤝 盟友禁止互打</button>`;
    } else if (shieldMins > 0) {
      actionHtml = `<button type="button" class="secondary" disabled>🛡️ 對方和平護盾中（剩餘 ${shieldMins} 分）</button>`;
    } else {
      actionHtml = `<button type="button" class="danger" id="actStartSiege">⚔️ 出兵入侵此王國</button>`;
    }

    $("#sectorCardBody").innerHTML = `
      <div class="sector-head">
        <h3>${fCfg.icon} ${esc(enemyName)} <small style="color:#64748b">(${q}, ${r})</small></h3>
        ${isAlly ? `<span class="pill ok">🤝 盟友禁止互打</span>` : `<span class="pill warn">🚩 敵對王國</span>`}
      </div>
      <div class="sector-meta">
        <span class="pill student">🏫 ${esc(enemyClass)}</span>
        <span class="pill student">🏆 ${enemyTrophies} 獎盃</span>
        <span class="pill student">⬡ ${enemyTiles} 格領地</span>
        ${tile?.type && tile.type !== "empty" ? `<span class="pill student">${fCfg.icon} ${esc(fCfg.name)} Lv.${tile.lv || 1}</span>` : ""}
        ${shieldMins > 0 ? `<span class="pill ok">🛡️ 護盾剩餘 ${shieldMins} 分</span>` : ""}
      </div>
      <div class="sector-actions">${actionHtml}</div>
    `;
    $("#sectorCard").classList.remove("hidden");

    const siegeBtn = $("#actStartSiege");
    if (siegeBtn) siegeBtn.onclick = () => App.startSiege(ownerId);
  };
  App.openSectorCard = (cellOrQ, r) => {
    if (cellOrQ && typeof cellOrQ === "object") App.openTileCard(cellOrQ.q, cellOrQ.r);
    else App.openTileCard(cellOrQ, r);
  };

  /* -------------------- 建設 / 升級 / 拆除 / 擴張 / 徵兵 API -------------------- */
  async function handleBuildTile(q, r, type) {
    try {
      const res = await App.api("build_facility", { q, r, tile_key: App.tileKey(q, r), type });
      applyKingdomUpdate(res);
      App.openTileCard(q, r);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleUpgradeTile(q, r) {
    try {
      const res = await App.api("upgrade_facility", { q, r, tile_key: App.tileKey(q, r) });
      applyKingdomUpdate(res);
      App.openTileCard(q, r);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDemolishTile(q, r) {
    if (!confirm("確定要拆除這座設施嗎？將退還 50% 建造成本。")) return;
    try {
      const res = await App.api("demolish_facility", { q, r, tile_key: App.tileKey(q, r) });
      applyKingdomUpdate(res);
      App.openTileCard(q, r);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleExpandTile(q, r, quizDiscount = false) {
    try {
      const res = await App.api("expand_tile", { q, r, tile_key: App.tileKey(q, r), quiz_discount: quizDiscount });
      applyKingdomUpdate(res);
      App.openTileCard(q, r);
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleRecruitSoldiers(count) {
    try {
      const res = await App.api("recruit_soldiers", { count });
      applyKingdomUpdate(res);
      if (state.selected) App.openTileCard(state.selected.q, state.selected.r);
    } catch (err) {
      alert(err.message);
    }
  }

  App.openRecruitQuickModal = function () {
    const res = App.getDisplayResources(state.kingdom);
    const rf = CONFIG.RECRUIT_FOOD || 12;
    const rg = CONFIG.RECRUIT_GOLD || 8;
    App.openModal("⚔️ 快速徵兵", `
      <p class="info-text" style="margin-top:0">
        目前兵力：<b>${res.soldiers}</b>（人口上限 ${res.popCap}）<br>
        單兵成本：🌾 ${rf} 糧食 ＋ 🪙 ${rg} 金幣
      </p>
      <div class="sector-actions" style="margin-top:12px">
        <button type="button" class="emerald-btn" id="qRec5">⚔️ 徵兵 +5（🌾${rf * 5} 🪙${rg * 5}）</button>
        <button type="button" class="primary" id="qRec10">⚔️ 徵兵 +10（🌾${rf * 10} 🪙${rg * 10}）</button>
        <button type="button" class="primary" id="qRec25">⚔️ 徵兵 +25（🌾${rf * 25} 🪙${rg * 25}）</button>
      </div>
      <div id="recruitMsg" class="auth-msg" style="margin-top:10px"></div>
    `);
    const bindRec = (id, n) => {
      $(id).onclick = async () => {
        const msg = $("#recruitMsg");
        msg.textContent = "";
        try {
          const r = await App.api("recruit_soldiers", { count: n });
          applyKingdomUpdate(r);
          msg.classList.add("ok");
          msg.textContent = `✅ 成功徵召 +${n} 名士兵！`;
          setTimeout(() => App.openRecruitQuickModal(), 650);
        } catch (err) {
          msg.classList.remove("ok");
          msg.textContent = err.message;
        }
      };
    };
    bindRec("#qRec5", 5);
    bindRec("#qRec10", 10);
    bindRec("#qRec25", 25);
  };

  /* -------------------- 答題半價擴張（1 題純淨答題） -------------------- */
  async function openExpandDiscountQuiz(q, r) {
    App.openModal("📚 答題半價擴張", `<p class="info-text">正在抽取題目…</p>`);
    try {
      const res = await App.api("get_questions", { category: state.category || "all", count: 1 });
      if (Array.isArray(res.categories)) state.categories = res.categories;
      const item = (res.questions || [])[0];
      if (!item) throw new Error("目前題庫尚無題目，請先使用一般擴張。");
      const letters = "ＡＢＣＤＥＦ";
      const opts = (item.options || []).map((opt, idx) =>
        `<button type="button" class="answer" data-eq-opt="${idx}">${letters[idx] || idx + 1}． ${esc(opt)}</button>`
      ).join("");

      App.openModal("📚 答題半價擴張", `
        <div class="quiz-clean">
          <div class="quiz-meta">目標領地 (${q}, ${r})｜分類：<b>${esc(item.category || "一般")}</b>｜答對即享 5 折擴張</div>
          <div class="question">${esc(item.question)}</div>
          <div class="answers">${opts}</div>
          <div id="eqFeedback" style="font-weight:800;margin-top:10px"></div>
          <div id="eqExplain" style="font-size:13px;color:#475569;margin-top:4px"></div>
          <div id="eqActions" style="margin-top:12px"></div>
        </div>
      `);

      let answered = false;
      document.querySelectorAll("[data-eq-opt]").forEach((btn) => {
        btn.onclick = async () => {
          if (answered) return;
          answered = true;
          const pick = Number(btn.dataset.eqOpt);
          const correct = Number(item.correct_index);
          const good = pick === correct;

          document.querySelectorAll("[data-eq-opt]").forEach((b, i) => {
            b.disabled = true;
            if (i === correct) b.classList.add("correct");
            if (i === pick && !good) b.classList.add("wrong");
          });
          $("#eqExplain").textContent = item.explanation ? `解析：${item.explanation}` : "";

          if (good) {
            $("#eqFeedback").style.color = "#16a34a";
            $("#eqFeedback").textContent = "🎉 答對了！正在以半價擴張領地…";
            try {
              const expRes = await App.api("expand_tile", { q, r, tile_key: App.tileKey(q, r), quiz_discount: true });
              applyKingdomUpdate(expRes);
              $("#eqFeedback").textContent = "🎉 答對了！領地已半價擴張成功！";
              $("#eqActions").innerHTML = `<button type="button" class="primary" id="eqDone">返回地圖</button>`;
              $("#eqDone").onclick = () => { App.closeModal(); App.openTileCard(q, r); };
            } catch (err) {
              $("#eqFeedback").style.color = "#dc2626";
              $("#eqFeedback").textContent = err.message;
              $("#eqActions").innerHTML = `<button type="button" class="secondary" onclick="HexRealm.closeModal()">關閉</button>`;
            }
          } else {
            $("#eqFeedback").style.color = "#dc2626";
            $("#eqFeedback").textContent = "這題答錯了，沒有消耗資源，歡迎再試一次。";
            $("#eqActions").innerHTML = `<button type="button" class="secondary" onclick="HexRealm.closeModal()">返回地圖</button>`;
          }
        };
      });
    } catch (err) {
      App.openModal("無法抽取題目", `<p class="info-text">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
    }
  }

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
        if (!silent) alert(err.message);
        return null;
      } finally {
        session.claiming = false;
      }
    }

    async function loadBatch() {
      App.openModal("📚 王國知識補給", `<p class="info-text">正在準備 5 題練習題…</p>`);
      try {
        const res = await App.api("get_questions", { category: state.category || "all", count: 5 });
        if (Array.isArray(res.categories)) state.categories = res.categories;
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
        `<button type="button" class="answer" data-hq-opt="${idx}">${letters[idx] || idx + 1}． ${esc(opt)}</button>`
      ).join("");

      const rewardSoldiers = session.sessionCorrect * 3;
      const rewardFood = session.sessionCorrect * 25;
      const rewardGold = session.sessionCorrect * 25;

      App.openModal("📚 王國知識補給", `
        <div class="quiz-clean">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <span class="quiz-meta">第 <b>${session.index + 1} / ${session.questions.length}</b> 題｜分類：<b>${esc(q.category || "一般")}</b></span>
            <select id="hqCatSelect" style="padding:4px 8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-size:12px">${catOpts}</select>
          </div>
          <div class="quiz-tally" id="hqTally">
            本次答對 <b>${session.sessionCorrect}</b> 題 → 獲得 ⚔️ +${rewardSoldiers} 士兵・🌾 +${rewardFood} 糧食・🪙 +${rewardGold} 金幣
          </div>
          <div class="question">${esc(q.question)}</div>
          <div class="answers">${optsHtml}</div>
          <div id="hqFeedback" style="font-weight:800;margin-top:10px"></div>
          <div id="hqExplain" style="font-size:13px;color:#475569;margin-top:4px;line-height:1.5"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;flex-wrap:wrap">
            <button type="button" class="secondary" id="hqLeave">領取離開</button>
            <button type="button" class="primary" id="hqNext" style="display:none">${session.index + 1 < session.questions.length ? "下一題 →" : "領取並繼續下一批 →"}</button>
          </div>
        </div>
      `);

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
          $("#hqFeedback").textContent = good ? "✓ 回答正確！已記入補給獎勵。" : "× 這題答錯了，看看下方解析吧。";
          $("#hqExplain").textContent = q.explanation ? `解析：${q.explanation}` : "";
          $("#hqTally").innerHTML = `本次答對 <b>${session.sessionCorrect}</b> 題 → 獲得 ⚔️ +${session.sessionCorrect * 3} 士兵・🌾 +${session.sessionCorrect * 25} 糧食・🪙 +${session.sessionCorrect * 25} 金幣`;
          $("#hqNext").style.display = "inline-flex";
        };
      });

      $("#hqNext").onclick = async () => {
        if (session.index + 1 < session.questions.length) {
          session.index++;
          renderQuestion();
        } else {
          await claimPending(false);
          loadBatch();
        }
      };

      $("#hqLeave").onclick = async () => {
        await claimPending(true);
        state.quiz = null;
        App.closeModal();
      };
    }

    session.onClose = () => { claimPending(true); };
    await loadBatch();
  };

  /* ============================================================
     自動攻城引擎 (Auto-Siege Engine — 與 map.js 特效和血條完全對齊)
  ============================================================ */
  function isAttackableSiegeTile(s, q, r) {
    if (!s || !s.defender) return false;
    const tk = App.tileKey(q, r);
    if (typeof s.tileHp[tk] !== "number" || s.broken.has(tk)) return false;
    return EDGE_DIRS.some(([dq, dr]) => {
      const ntk = App.tileKey(q + dq, r + dr);
      return typeof s.tileHp[ntk] !== "number" || s.broken.has(ntk);
    });
  }

  function pickAutoSiegeTarget(s) {
    if (!s) return null;
    const capQ = Number(s.defender.home_q ?? 0);
    const capR = Number(s.defender.home_r ?? 0);
    const candidates = [];
    for (const tk of Object.keys(s.tileHp)) {
      if (s.broken.has(tk)) continue;
      const { q, r } = App.parseTileKey(tk);
      if (isAttackableSiegeTile(s, q, r)) {
        const meta = s.tileMeta[tk] || {};
        candidates.push({
          q, r, key: tk,
          isCap: meta.type === "capital" ? 0 : 1,
          dist: App.hexDistance(q, r, capQ, capR)
        });
      }
    }
    candidates.sort((a, b) => a.isCap - b.isCap || a.dist - b.dist);
    return candidates[0] ? { q: candidates[0].q, r: candidates[0].r, key: candidates[0].key } : null;
  }

  function setSiegeTarget(s, target) {
    s.activeTarget = target;
    s.targetKey = target ? target.key : null;
  }

  function updateSiegeBar() {
    const s = state.siege;
    const bar = $("#siegeBar");
    if (!s || !bar) return;
    bar.classList.remove("hidden");
    if ($("#siegeTargetName")) $("#siegeTargetName").textContent = `進攻「${kName(s.defender)}」`;
    if ($("#siegeSoldiersLeft")) $("#siegeSoldiersLeft").textContent = String(Math.max(0, Math.round(s.soldiersLeft)));
    if ($("#siegeLootPreview")) $("#siegeLootPreview").textContent = `🌾${s.lootFood} 🪙${s.lootGold}`;
    const prog = $("#siegeProgressText");
    if (prog) {
      if (s.activeTarget && typeof s.tileHp[s.activeTarget.key] === "number") {
        const key = s.activeTarget.key;
        const meta = s.tileMeta[key] || { type: "empty" };
        const fCfg = getFacilityCfg(meta.type);
        prog.textContent = `正在攻打 ${fCfg.icon}${fCfg.name}（${Math.max(0, Math.round(s.tileHp[key]))}/${s.tileMaxHp[key]} HP）`;
      } else {
        prog.textContent = "點擊敵國邊界格（或破口相鄰格）鎖定目標";
      }
    }
  }

  function applyDamageToActiveTarget(dmg, isBoost = false) {
    const s = state.siege;
    if (!s || s.finishing) return;
    if (!s.activeTarget || s.broken.has(s.activeTarget.key)) {
      setSiegeTarget(s, pickAutoSiegeTarget(s));
    }
    if (!s.activeTarget) return;

    const { q, r, key } = s.activeTarget;
    if (typeof s.tileHp[key] !== "number" || s.broken.has(key)) return;

    s.tileHp[key] = Math.max(0, s.tileHp[key] - dmg);
    if (App.spawnSiegeEffect) {
      if (isBoost) App.spawnSiegeEffect("strike", q, r, q, r, "");
      App.spawnSiegeEffect("float", q, r, q, r, isBoost ? `⚡-${dmg}` : `-${dmg}`);
    }

    if (s.tileHp[key] <= 0) {
      s.broken.add(key);
      s.brokenTiles[key] = true;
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
      setSiegeTarget(s, pickAutoSiegeTarget(s));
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

    if (s.activeTarget && !s.broken.has(s.activeTarget.key)) {
      const dmg = Math.max(5, Math.round(s.soldiersLeft * 0.45));
      applyDamageToActiveTarget(dmg, false);
      if (!state.siege || state.siege.finishing) return;

      // 每 3 秒：2 格內所有未破敵方箭塔放箭
      if (s.tickCount % 3 === 0 && s.activeTarget) {
        const { q: tq, r: tr } = s.activeTarget;
        for (const [tk, meta] of Object.entries(s.tileMeta)) {
          if (s.broken.has(tk) || meta.type !== "tower") continue;
          const { q: fq, r: fr } = App.parseTileKey(tk);
          if (App.hexDistance(fq, fr, tq, tr) <= 2) {
            const arrowDmg = getTowerDmg(meta.lv);
            const actual = Math.min(s.soldiersLeft, arrowDmg);
            s.soldiersLeft -= actual;
            s.soldiersLost += actual;
            if (App.spawnSiegeEffect) {
              App.spawnSiegeEffect("arrow", fq, fr, tq, tr, "");
              App.spawnSiegeEffect("float", tq, tr, tq, tr, `-${actual} 兵`);
            }
          }
        }
      }

      // 每 4 秒：城牆／王都造成輕微守軍消耗（1 兵）
      if (s.tickCount % 4 === 0 && s.activeTarget) {
        const curMeta = s.tileMeta[s.activeTarget.key];
        if (curMeta && (curMeta.type === "wall" || curMeta.type === "capital") && s.soldiersLeft > 0) {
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
    }

    updateSiegeBar();
    if (App.renderMap) App.renderMap();
  }

  App.startSiege = function (defenderId) {
    if (!state.playerId || !state.kingdom) return;
    if (defenderId === state.playerId) { alert("無法攻打自己的王國！"); return; }
    if (App.isAlly(defenderId)) { alert("對方是同自訂公會盟友，禁止互打！"); return; }

    const defender = App.worldKingdoms?.[defenderId];
    if (!defender) { alert("找不到目標王國資料，請刷新大地圖。"); return; }

    const shieldMins = getShieldMinutesLeft(defender);
    if (shieldMins > 0) { alert(`對方王國正處於和平護盾中（剩餘 ${shieldMins} 分鐘），暫時無法入侵。`); return; }

    const mySoldiers = Number(state.kingdom.soldiers || 0);
    if (mySoldiers < 5) {
      alert(`出兵入侵至少需要 5 名士兵！你目前有 ${mySoldiers} 名士兵，請先徵兵或答題補給。`);
      return;
    }

    if (state.siege?.timerId) clearInterval(state.siege.timerId);
    App.closeModal();
    App.closeTileCard();

    const tileHp = {};
    const tileMaxHp = {};
    const tileMeta = {};
    for (const [tk, t] of Object.entries(defender.tiles || {})) {
      const type = t?.type || "empty";
      const lv = Math.max(1, Math.min(3, Number(t?.lv || 1)));
      const maxHp = Number(t?.hp || getFacilityHp(type, lv));
      tileHp[tk] = maxHp;
      tileMaxHp[tk] = maxHp;
      tileMeta[tk] = { type, lv };
    }

    const s = {
      defenderId,
      defender,
      tileHp,
      tileMaxHp,
      tileMeta,
      broken: new Set(),
      brokenTiles: {},
      activeTarget: null,
      targetKey: null,
      soldiersSent: mySoldiers,
      soldiersLeft: mySoldiers,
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
    setSiegeTarget(s, pickAutoSiegeTarget(s));
    state.siege = s;

    if (App.centerOnKingdom) App.centerOnKingdom(defenderId);
    updateSiegeBar();
    if (App.renderMap) App.renderMap();
    s.timerId = setInterval(siegeTick, 1000);
  };

  App.selectSiegeTarget = function (q, r) {
    const s = state.siege;
    if (!s || s.finishing) return;
    const tk = App.tileKey(q, r);
    if (typeof s.tileHp[tk] !== "number") return;
    if (s.broken.has(tk)) return;
    if (!isAttackableSiegeTile(s, q, r)) {
      if (App.spawnSiegeEffect) {
        App.spawnSiegeEffect("float", q, r, q, r, "須先攻破外圍！");
      }
      return;
    }
    setSiegeTarget(s, { q, r, key: tk });
    updateSiegeBar();
    if (App.renderMap) App.renderMap();
  };

  App.triggerSiegeQuizBoost = async function () {
    const s = state.siege;
    if (!s || s.finishing) return;
    s.pausedForQuiz = true;

    App.openModal("⚡ 答題加速衝鋒", `<p class="info-text">正在抽取突擊題目（答題期間已暫停敵方箭塔傷害）…</p>`);
    try {
      const res = await App.api("get_questions", { category: state.category || "all", count: 3 });
      if (Array.isArray(res.categories)) state.categories = res.categories;
      const questions = res.questions || [];
      if (!questions.length) throw new Error("目前題庫尚無題目。");

      let idx = 0;
      const quizSession = {
        onClose: () => {
          if (state.siege) state.siege.pausedForQuiz = false;
        }
      };
      state.quiz = quizSession;

      function renderBoostQ() {
        if (!state.siege || state.siege.finishing) { App.closeModal(); return; }
        const q = questions[idx];
        const letters = "ＡＢＣＤＥＦ";
        const opts = (q.options || []).map((opt, i) =>
          `<button type="button" class="answer" data-sq-opt="${i}">${letters[i] || i + 1}． ${esc(opt)}</button>`
        ).join("");

        App.openModal("⚡ 答題加速衝鋒", `
          <div class="quiz-clean">
            <div class="quiz-meta">答對 1 題立即對目標造成 <b>+95 重擊傷害</b> 並空降 <b>+6 增援士兵</b>（答錯零懲罰）</div>
            <div class="question">${esc(q.question)}</div>
            <div class="answers">${opts}</div>
            <div id="sqFeedback" style="font-weight:800;margin-top:10px"></div>
            <div id="sqExplain" style="font-size:13px;color:#475569;margin-top:4px"></div>
            <div style="display:flex;justify-content:space-between;gap:8px;margin-top:14px">
              <button type="button" class="secondary" id="sqBack">返回戰場</button>
              <button type="button" class="primary" id="sqNext" style="display:none">再答一題衝鋒 →</button>
            </div>
          </div>
        `);

        let answered = false;
        document.querySelectorAll("[data-sq-opt]").forEach((btn) => {
          btn.onclick = () => {
            if (answered || !state.siege) return;
            answered = true;
            const pick = Number(btn.dataset.sqOpt);
            const correct = Number(q.correct_index);
            const good = pick === correct;

            document.querySelectorAll("[data-sq-opt]").forEach((b, i) => {
              b.disabled = true;
              if (i === correct) b.classList.add("correct");
              if (i === pick && !good) b.classList.add("wrong");
            });
            $("#sqExplain").textContent = q.explanation ? `解析：${q.explanation}` : "";

            if (good) {
              state.siege.quizCorrect++;
              state.siege.soldiersLeft += 6;
              if (state.siege.activeTarget && App.spawnSiegeEffect) {
                const t = state.siege.activeTarget;
                App.spawnSiegeEffect("reinforce", t.q, t.r, t.q, t.r, "+6 增援!");
              }
              applyDamageToActiveTarget(95, true);
              updateSiegeBar();
              if (App.renderMap) App.renderMap();
              if (!state.siege || state.siege.finishing) return;
              $("#sqFeedback").style.color = "#16a34a";
              $("#sqFeedback").textContent = "⚡ 衝鋒命中！造成 +95 攻城傷害並增援 +6 名士兵！";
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

    const result = forcedResult || (isRetreat ? "retreat" : "defeat");
    const siegeBar = $("#siegeBar");
    if (siegeBar) siegeBar.classList.add("hidden");

    const payload = {
      defender_id: s.defenderId,
      result,
      soldiers_sent: s.soldiersSent,
      soldiers_lost: s.soldiersLost,
      loot_food: s.lootFood,
      loot_gold: s.lootGold,
      buildings_broken: s.buildingsBroken,
      quiz_correct: s.quizCorrect
    };

    const defenderName = kName(s.defender);
    state.siege = null;
    if (App.renderMap) App.renderMap();

    App.openModal("⚔️ 正在結算攻城戰果…", `<p class="info-text">正在向王國議會回報戰報…</p>`);
    try {
      const res = await App.api("finish_siege", payload);
      applyKingdomUpdate(res);
      App.loadWorldKingdoms().catch(() => {});

      const titleMap = {
        victory: "🏆 攻城大捷！攻破敵國王都！",
        retreat: "🏳️ 撤軍結算完成",
        defeat:  "🛡️ 攻城失利・全軍覆沒"
      };
      const trophiesDelta = Number(res.trophies_delta ?? (result === "victory" ? 30 : 0));
      const finalFood = Number(res.loot_food ?? payload.loot_food);
      const finalGold = Number(res.loot_gold ?? payload.loot_gold);

      App.openModal(titleMap[result] || "⚔️ 攻城戰報", `
        <div class="admin-card" style="margin-bottom:12px">
          <p class="info-text" style="margin:0;line-height:1.8">
            目標王國：<b>${esc(defenderName)}</b><br>
            攻破設施：<b>${payload.buildings_broken}</b> 座｜答題衝鋒：<b>${payload.quiz_correct}</b> 次<br>
            出動兵力：<b>${payload.soldiers_sent}</b>｜陣亡：<b>${payload.soldiers_lost}</b><br>
            掠奪戰利品：<b style="color:#16a34a">🌾 +${finalFood} 糧食・🪙 +${finalGold} 金幣</b><br>
            榮譽獎盃變動：<b>${trophiesDelta >= 0 ? `+${trophiesDelta}` : trophiesDelta} 🏆</b>
          </p>
        </div>
        <button type="button" class="primary" onclick="HexRealm.closeModal()">返回大地圖</button>
      `);
    } catch (err) {
      App.openModal("戰報回報失敗", `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p><button type="button" class="primary" onclick="HexRealm.closeModal()">關閉</button>`);
    }
  };

  /* -------------------- 世界王國清單 (openWorldListModal) -------------------- */
  App.openWorldListModal = function (keyword = "") {
    const all = Object.values(App.worldKingdoms || {}).sort((a, b) => {
      const tDiff = Number(b.trophies || 0) - Number(a.trophies || 0);
      if (tDiff !== 0) return tDiff;
      return Object.keys(b.tiles || {}).length - Object.keys(a.tiles || {}).length;
    });

    function renderRows(kw) {
      const q = kw.trim().toLowerCase();
      const list = all.filter((k) =>
        !q ||
        kName(k).toLowerCase().includes(q) ||
        (k.class_name || "").toLowerCase().includes(q)
      );
      return list.map((k, idx) => {
        const isMe = k.account_id === state.playerId;
        const isAlly = App.isAlly(k.account_id);
        const shieldMins = getShieldMinutesLeft(k);
        const size = Object.keys(k.tiles || {}).length;
        return `<tr>
          <td>#${idx + 1}</td>
          <td>
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(kColor(k))};margin-right:6px"></span>
            <b>${esc(kName(k))}</b>
            ${isMe ? `<span class="pill ok">你</span>` : ""}
            ${isAlly ? `<span class="pill ok">🤝 盟友</span>` : ""}
            ${shieldMins > 0 ? `<span class="pill student">🛡️ ${shieldMins}分</span>` : ""}
          </td>
          <td>${esc(k.class_name || "未分班")}</td>
          <td>⬡ ${size} 格</td>
          <td>🏆 ${Number(k.trophies || 0).toLocaleString()}</td>
          <td>
            <div class="actions-inline">
              <button type="button" class="secondary sm-btn" data-visit-k="${esc(k.account_id)}">📍 前往查看</button>
              ${!isMe && !isAlly && shieldMins <= 0 ? `<button type="button" class="danger sm-btn" data-siege-k="${esc(k.account_id)}">⚔️ 出兵入侵</button>` : ""}
            </div>
          </td>
        </tr>`;
      }).join("");
    }

    App.openModal("🌍 世界王國一覽", `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <input id="worldSearchInput" value="${esc(keyword)}" placeholder="搜尋王國名稱或班級…" style="padding:7px 11px;border:1px solid #cbd5e1;border-radius:8px;width:240px">
        <span style="font-size:12px;color:#64748b">共 ${all.length} 座王國</span>
      </div>
      <div class="table-wrap" style="max-height:420px">
        <table>
          <thead><tr><th>#</th><th>王國</th><th>班級</th><th>領地</th><th>獎盃</th><th>操作</th></tr></thead>
          <tbody id="worldListTbody">${renderRows(keyword) || `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b">尚無王國資料</td></tr>`}</tbody>
        </table>
      </div>
    `, true);

    function bindWorldButtons() {
      document.querySelectorAll("[data-visit-k]").forEach((btn) => {
        btn.onclick = () => {
          App.closeModal();
          if (App.centerOnKingdom) App.centerOnKingdom(btn.dataset.visitK);
        };
      });
      document.querySelectorAll("[data-siege-k]").forEach((btn) => {
        btn.onclick = () => App.startSiege(btn.dataset.siegeK);
      });
    }
    bindWorldButtons();

    $("#worldSearchInput").oninput = (e) => {
      $("#worldListTbody").innerHTML = renderRows(e.target.value) || `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b">沒有符合的王國</td></tr>`;
      bindWorldButtons();
    };
  };

  /* -------------------- 戰報與一鍵復仇 (openBattleLogsModal) -------------------- */
  App.openBattleLogsModal = async function () {
    App.openModal("📜 王國戰報紀錄", `<p class="info-text">正在載入近期攻防紀錄…</p>`, true);
    try {
      const res = await App.api("get_battle_logs");
      if (state.kingdom) state.kingdom.unread_battles = 0;
      state.unreadBattles = 0;
      App.updateHUD();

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

      App.openModal("📜 王國戰報紀錄", `
        <div class="table-wrap" style="max-height:430px">
          <table>
            <thead><tr><th>類型</th><th>對手／時間</th><th>結果</th><th>戰利品</th><th>行動</th></tr></thead>
            <tbody>${rows || `<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748b">目前還沒有任何攻防戰報</td></tr>`}</tbody>
          </table>
        </div>
      `, true);

      document.querySelectorAll("[data-revenge]").forEach((btn) => {
        btn.onclick = () => App.startSiege(btn.dataset.revenge);
      });
    } catch (err) {
      App.openModal("📜 王國戰報紀錄", `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`);
    }
  };

  /* -------------------- 排行榜（王國個人榜 / 班級爭霸榜 / 自訂公會榜） -------------------- */
  App.openLeaderboardModal = async function (tab = "player") {
    App.openModal(
      "🏆 六角王國排行榜",
      `<div class="tabs">
         <button type="button" class="tab-btn ${tab === "player" ? "active" : ""}" id="lbPlayer">🏆 王國個人榜</button>
         <button type="button" class="tab-btn ${tab === "class" ? "active" : ""}" id="lbClass">🏫 班級爭霸榜</button>
         <button type="button" class="tab-btn ${tab === "guild" ? "active" : ""}" id="lbGuild">🛡️ 自訂公會榜</button>
       </div>
       <div id="lbBody"><p class="info-text">載入最新戰績…</p></div>`,
      true
    );
    $("#lbPlayer").onclick = () => App.openLeaderboardModal("player");
    $("#lbClass").onclick = () => App.openLeaderboardModal("class");
    $("#lbGuild").onclick = () => App.openLeaderboardModal("guild");

    try { await App.refreshGuilds(); } catch {}

    if (tab === "player") {
      const list = Object.values(App.worldKingdoms || {})
        .map((k) => ({
          id: k.account_id,
          name: kName(k),
          className: k.class_name || "未分班",
          color: kColor(k),
          trophies: Number(k.trophies || 0),
          tiles: Object.keys(k.tiles || {}).length,
          streak: Number(k.streak || 0)
        }))
        .sort((a, b) => b.trophies - a.trophies || b.tiles - a.tiles)
        .slice(0, 50);

      const rows = list.map((p, idx) => {
        const isMe = p.id === state.playerId;
        const allyTag = App.isAlly(p.id) ? ` <span class="pill ok">🤝 盟友</span>` : "";
        return `<tr style="${isMe ? "background:#ecfdf5;font-weight:800" : ""}">
          <td>#${idx + 1}</td>
          <td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(p.color)};margin-right:6px"></span>${esc(p.name)}${isMe ? "（你）" : ""}${allyTag}</td>
          <td>${esc(p.className)}</td>
          <td><b>🏆 ${p.trophies.toLocaleString()}</b></td>
          <td>⬡ ${p.tiles} 格</td>
          <td>🔥 ${p.streak}</td>
        </tr>`;
      }).join("");
      $("#lbBody").innerHTML = `<div class="table-wrap"><table><thead><tr><th>排名</th><th>王國</th><th>班級</th><th>獎盃</th><th>領地</th><th>連勝</th></tr></thead><tbody>${rows || `<tr><td colspan="6" style="text-align:center;padding:16px">尚無資料</td></tr>`}</tbody></table></div>`;
    } else if (tab === "class") {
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

  /* -------------------- 遊戲指南 (openGuideModal) -------------------- */
  App.openGuideModal = function () {
    App.openModal("❔ 六角王國｜領主指南", `
      <div class="admin-card">
        <h3>1. 領地擴張與 6 大王國設施</h3>
        <p class="info-text" style="margin:0;font-size:13px;line-height:1.7">
          • 點擊自家相鄰的無主陸地可<b>🌱 擴張國土</b>，或選擇<b>📚 答題半價擴張</b>（答對 1 題即享 5 折）。<br>
          • <b>🏠 民宅</b>：提升人口上限。<b>🌾 農田</b>：生產糧食（沃土麥田 +45/時/級）。<b>⛏️ 金礦</b>：開採金幣（金礦脈 +40/時/級）。<br>
          • <b>⚔️ 兵營</b>：自動訓練士兵並支援快速徵兵。<b>🧱 城牆</b>：高耐久防線。<b>🏰 箭塔堡壘</b>：射程 2 格，守城時每 3 秒放箭擊殺敵兵。<br>
          • 所有設施皆可升級至 <b>Lv.3</b>，非首都建築可拆除並退還 50% 成本。
        </p>
      </div>
      <div class="admin-card">
        <h3>2. 自動攻城 × 純淨答題加速</h3>
        <p class="info-text" style="margin:0;font-size:13px;line-height:1.7">
          • 擁有至少 5 名士兵即可從地圖、世界王國清單或戰報<b>🔥 復仇</b>出兵入侵非盟友王國。<br>
          • 攻城開始後，士兵會自動攻打你點擊的敵國邊界設施；擊破農田/金礦可掠奪 <b>+45 資源</b>，攻破<b>👑 首都主堡</b>即獲得大捷！<br>
          • 點擊<b>⚡ 答題加速衝鋒</b>：答題時會暫停箭塔傷害，每答對 1 題立刻造成 <b>+95 重擊傷害</b>並空降 <b>+6 增援士兵</b>（答錯零懲罰）。
        </p>
      </div>
      <div class="admin-card">
        <h3>3. 雙軌公會外交與和平護盾</h3>
        <p class="info-text" style="margin:0;font-size:13px;line-height:1.7">
          • 每位學員皆隸屬<b>🏫 強制班級公會</b>，並可透過 6 碼分享碼加入最多 <b>3 個自訂公會</b>（可跨班、不限人數）。<br>
          • 凡屬同一個自訂公會即為<b>🤝 盟友</b>，禁止互相入侵。<br>
          • 被攻破後王國會自動獲得<b>🛡️ 和平護盾</b>，護盾期間內免受其他王國攻擊。
        </p>
      </div>
    `);
  };
})(window.HexRealm);

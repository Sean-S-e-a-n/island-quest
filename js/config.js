"use strict";

/* ============================================================
   js/config.js — 全域命名空間、Supabase 設定、平衡數值、API 封裝
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  App.SUPABASE_URL = "https://apkxmtgrvjumecrqsnbz.supabase.co";
  App.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Z-GVnUtVw7PDXxCIC0FnJw_SOthEHI_";
  App.API_BASE_URL = `${App.SUPABASE_URL}/functions/v1`;
  App.API_URL = `${App.API_BASE_URL}/game-auth`;
  App.API_ROUTES = {
    // game-world (領地、建築、擴張、加速、世界地圖、攻城、戰報)
    sync_kingdom: "game-world",
    rename_kingdom: "game-world",
    build_facility: "game-world",
    upgrade_facility: "game-world",
    demolish_facility: "game-world",
    expand_tile: "game-world",
    speedup_tile: "game-world",
    recruit_soldiers: "game-world",
    quiz_reward: "game-world",
    get_world_kingdoms: "game-world",
    finish_siege: "game-world",
    get_battle_logs: "game-world",
    // game-shop (商城皮膚、稱號、每日任務)
    buy_skin: "game-shop",
    equip_skin: "game-shop",
    equip_title: "game-shop",
    claim_daily_quest: "game-shop",
    // game-guilds (公會、聯軍、防守條約、戰術留言)
    get_guilds_overview: "game-guilds",
    create_guild: "game-guilds",
    join_guild: "game-guilds",
    leave_guild: "game-guilds",
    propose_defense_pact: "game-guilds",
    propose_coalition_war: "game-guilds",
    respond_guild_proposal: "game-guilds",
    get_guild_messages: "game-guilds",
    post_guild_message: "game-guilds",
    // game-quiz (題庫、離線快取打包、答題記錄、作業與教師派題)
    get_questions: "game-quiz",
    get_quiz_bundle: "game-quiz",
    record_quiz_attempt: "game-quiz",
    record_quiz_attempts_batch: "game-quiz",
    get_quiz_stats: "game-quiz",
    get_my_assignments: "game-quiz",
    claim_assignment_reward: "game-quiz",
    teacher_list_assignments: "game-quiz",
    teacher_create_assignment: "game-quiz",
    teacher_delete_assignment: "game-quiz",
    // game-admin (管理員後台、帳號、題庫、公告、全校排行、外掛終端)
    admin_system_usage: "game-admin",
    admin_quiz_leaderboard: "game-admin",
    admin_list_accounts: "game-admin",
    admin_create_account: "game-admin",
    admin_bulk_create_accounts: "game-admin",
    admin_update_account: "game-admin",
    admin_set_password: "game-admin",
    admin_delete_account: "game-admin",
    admin_bulk_delete_accounts: "game-admin",
    admin_list_questions: "game-admin",
    admin_import_questions: "game-admin",
    admin_delete_question: "game-admin",
    admin_clear_questions: "game-admin",
    admin_list_announcements: "game-admin",
    admin_save_announcement: "game-admin",
    admin_delete_announcement: "game-admin",
    admin_god_update_kingdom: "game-admin",
    admin_god_edit_tile: "game-admin"
  };
  App.getApiUrl = function (action) {
    const fn = App.API_ROUTES[String(action || "")] || "game-auth";
    return `${App.API_BASE_URL}/${fn}`;
  };
  App.SUPABASE_USAGE_URL = "https://supabase.com/dashboard/org/rydzbfydsuznrmyrbnzz/usage";
  App.SESSION_STORAGE_KEY = "hex_realm_session_v1";

  App.EDGE_DIRS = [
    [1, 0],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [0, -1],
    [1, -1]
  ];

  App.BANNER_COLORS = [
    "#2563eb",
    "#dc2626",
    "#7c3aed",
    "#d97706",
    "#0d9488",
    "#db2777",
    "#4f46e5",
    "#ea580c"
  ];

  App.CONFIG = {
    WORLD_RADIUS: 80,
    HEX_SIZE: 44,
    ZOOM_MIN: 0.38,
    ZOOM_MAX: 1.9,
    MAX_ONLINE: 200,
    MAX_CUSTOM_GUILDS: 3,
    GUILD_CREATE_COST: 200,
    RECRUIT_FOOD: 12,
    RECRUIT_GOLD: 8,
    QUIZ_SPEEDUP_SEC: 60,
    BUILD_TIME_SEC: 300,
    EXPAND_TIME_SEC: 480,
    UPGRADE_TIME_SEC: { 2: 900, 3: 2400, 4: 4500, 5: 7200 },
    CAPITAL_UPGRADE_TIME_SEC: { 2: 1200, 3: 3000, 4: 5400, 5: 9000 }
  };

  App.TIERS = {
    capitalPop: [0, 25, 80, 220, 520, 1200],
    capitalCap: [0, 400, 1400, 4000, 10000, 25000],
    capitalRate: [0, 12, 42, 120, 280, 650],
    housePop: [0, 20, 65, 170, 380, 850],
    farmNormal: [0, 25, 85, 220, 520, 1200],
    farmWheat: [0, 35, 120, 310, 740, 1700],
    mineNormal: [0, 22, 75, 200, 480, 1100],
    mineGold: [0, 32, 110, 290, 700, 1600],
    barracksBonus: [0, 4, 12, 30, 68, 150],
    barracksRange: [0, 2, 3, 3, 4, 5]
  };

  App.FACILITIES = {
    capital: {
      name: "首都主堡",
      icon: "👑",
      maxLv: 5,
      hp: [0, 250, 650, 1400, 2800, 5200],
      upgGold: [0, 0, 450, 1350, 3600, 9000],
      upgFood: [0, 0, 250, 800, 2200, 5500],
      desc: "王國核心，每級大幅暴增人口上限、倉儲與產出"
    },
    house: {
      name: "民宅",
      icon: "🏠",
      maxLv: 5,
      hp: [0, 100, 260, 580, 1150, 2200],
      gold: 80,
      food: 40,
      desc: "人口上限 +20 / +65 / +170 / +380 / +850"
    },
    farm: {
      name: "農田",
      icon: "🌾",
      maxLv: 5,
      hp: [0, 95, 240, 540, 1080, 2050],
      gold: 70,
      food: 0,
      desc: "產糧 +25→+1200/時（沃土最高 +1700/時）"
    },
    mine: {
      name: "金礦",
      icon: "⛏️",
      maxLv: 5,
      hp: [0, 105, 270, 600, 1200, 2300],
      gold: 40,
      food: 70,
      desc: "產金 +22→+1100/時（金脈最高 +1600/時）"
    },
    barracks: {
      name: "兵營",
      icon: "⚔️",
      maxLv: 5,
      hp: [0, 120, 320, 720, 1450, 2700],
      gold: 100,
      food: 60,
      range: [0, 2, 3, 3, 4, 5],
      desc: "駐防覆蓋 2~5 格（範圍內遇襲才出兵）· 答題徵兵 +4→+150/題"
    },
    wall: {
      name: "城牆",
      icon: "🧱",
      maxLv: 5,
      hp: [0, 180, 480, 1100, 2300, 4500],
      gold: 60,
      food: 20,
      desc: "堅固白石防線，阻擋敵軍推進（最高 4500 HP）"
    },
    tower: {
      name: "箭塔堡壘",
      icon: "🏰",
      maxLv: 5,
      hp: [0, 130, 340, 760, 1550, 2900],
      gold: 130,
      food: 40,
      range: 2,
      dmg: [0, 4, 10, 22, 44, 85],
      desc: "射程 2 格，箭傷 4 / 10 / 22 / 44 / 85"
    }
  };

  App.getBarracksRange = (lv) => {
    const clean = Math.max(1, Math.min(5, Number(lv) || 1));
    return (App.TIERS.barracksRange && App.TIERS.barracksRange[clean]) || 2;
  };

  App.getUpgradeQuizReq = (type, nextLv) => {
    const lv = Math.max(2, Math.min(5, Number(nextLv) || 2));
    if (type === "capital") {
      return ({ 2: 12, 3: 25, 4: 40, 5: 60 })[lv] || 60;
    }
    return ({ 2: 10, 3: 20, 4: 32, 5: 50 })[lv] || 50;
  };

  App.TERRAINS = {
    grass: { name: "翠綠草原", icon: "🌿", bonus: "適合自由建造各類王國設施" },
    forest: { name: "蒼翠森林", icon: "🌲", bonus: "優美林地，可開發建設" },
    wheat: { name: "沃土麥田", icon: "🌾", bonus: "建造農田產量提升至 +28 糧食/時/級" },
    gold_vein: { name: "金礦脈", icon: "✨", bonus: "建造金礦產量提升至 +25 金幣/時/級" },
    water: { name: "蔚藍海域", icon: "🌊", bonus: "天然水域屏障，無法佔領或建設" }
  };

  /* -------------------- 基礎工具函式 -------------------- */
  App.$ = (s) => document.querySelector(s);

  App.esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[m]));

  App.renderMarkdown = function (md) {
    const escaped = App.esc(String(md ?? "")).replace(/\r\n?/g, "\n");
    if (!escaped.trim()) return "";

    function formatInline(text) {
      const codeSpans = [];
      let s = text.replace(/`([^`\n]+)`/g, (_, code) => {
        const idx = codeSpans.length;
        codeSpans.push(`<code>${code}</code>`);
        return `\u0000CODE${idx}\u0000`;
      });
      s = s.replace(/!\[([^\]]*)\]\(((?:https?:\/\/|data:image\/(?:png|jpeg|jpg|webp|gif);base64,)[^\s)]+)\)/g, (_, alt, url) => {
        return `<img class="md-img" src="${url}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`;
      });
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
        return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      });
      s = s.replace(/\*\*([^*\n]+?)\*\*/g, "<strong>$1</strong>");
      s = s.replace(/~~([^~\n]+?)~~/g, "<del>$1</del>");
      s = s.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, "$1<em>$2</em>");
      s = s.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || "");
      return s;
    }

    const lines = escaped.split("\n");
    const out = [];
    let listType = null;
    let paraLines = [];
    let quoteLines = [];

    function flushPara() {
      if (!paraLines.length) return;
      out.push(`<p>${paraLines.map(formatInline).join("<br>")}</p>`);
      paraLines = [];
    }
    function flushList() {
      if (!listType) return;
      out.push(`</${listType}>`);
      listType = null;
    }
    function flushQuote() {
      if (!quoteLines.length) return;
      out.push(`<blockquote>${quoteLines.map(formatInline).join("<br>")}</blockquote>`);
      quoteLines = [];
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        flushPara();
        flushList();
        flushQuote();
        continue;
      }

      if (/^(?:-{3,}|\*{3,})$/.test(trimmed)) {
        flushPara();
        flushList();
        flushQuote();
        out.push("<hr>");
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        flushPara();
        flushList();
        flushQuote();
        const level = hMatch[1].length;
        out.push(`<h${level}>${formatInline(hMatch[2])}</h${level}>`);
        continue;
      }

      const bqMatch = trimmed.match(/^&gt;\s?(.*)$/);
      if (bqMatch) {
        flushPara();
        flushList();
        quoteLines.push(bqMatch[1]);
        continue;
      }
      flushQuote();

      const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
      if (ulMatch) {
        flushPara();
        if (listType !== "ul") {
          flushList();
          out.push("<ul>");
          listType = "ul";
        }
        out.push(`<li>${formatInline(ulMatch[1])}</li>`);
        continue;
      }

      const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
      if (olMatch) {
        flushPara();
        if (listType !== "ol") {
          flushList();
          out.push("<ol>");
          listType = "ol";
        }
        out.push(`<li>${formatInline(olMatch[1])}</li>`);
        continue;
      }

      flushList();
      paraLines.push(line);
    }

    flushPara();
    flushList();
    flushQuote();
    return out.join("");
  };

  App.tileKey = (q, r) => `${q}_${r}`;

  App.parseTileKey = (key) => {
    const parts = String(key).split("_");
    return { q: Number(parts[0]), r: Number(parts[1]) };
  };

  App.hexDistance = (q1, r1, q2, r2) =>
    Math.max(
      Math.abs(q1 - q2),
      Math.abs(r1 - r2),
      Math.abs((q1 + r1) - (q2 + r2))
    );

  // 與後端完全一致的 32-bit 確定性雜湊
  App.hash32 = (q, r, seed = 20261225) => {
    let x = (Math.imul(q | 0, 374761393) + Math.imul(r | 0, 668265263) + seed) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return (x ^ (x >>> 16)) >>> 0;
  };

  App.getTerrain = (q, r) => {
    const dist = App.hexDistance(q, r, 0, 0);
    if (dist > App.CONFIG.WORLD_RADIUS) return "water";
    if (dist > 3 && App.hash32(q, r) % 37 === 0) return "water";
    const m = App.hash32(q, r) % 20;
    return m < 3 ? "wheat" : m < 5 ? "gold_vein" : m < 8 ? "forest" : "grass";
  };

  App.getUpgradeCost = (type, nextLv) => {
    const f = App.FACILITIES[type];
    if (!f) return { gold: 0, food: 0 };
    if (type === "capital") {
      return {
        gold: f.upgGold[nextLv] || 0,
        food: f.upgFood[nextLv] || 0
      };
    }
    const multMap = { 2: 2.8, 3: 6.5, 4: 16, 5: 38 };
    const mult = multMap[nextLv] || 38;
    return {
      gold: Math.round((f.gold || 0) * mult),
      food: Math.round((f.food || 0) * mult)
    };
  };

  App.getExpandCost = (tileCount, discounted = false) => {
    const extra = Math.max(0, (tileCount || 0) - 7);
    const g = 50 + extra * 15;
    const f = 30 + extra * 10;
    if (discounted) {
      return { gold: Math.floor(g * 0.5), food: Math.floor(f * 0.5) };
    }
    return { gold: g, food: f };
  };

  App.formatDuration = (sec, shortMin = false) => {
    const s = Math.max(0, Math.ceil(Number(sec) || 0));
    if (shortMin && s >= 60 && s % 60 === 0) {
      return `${Math.round(s / 60)} 分`;
    }
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  };

  App.getTileBusyRemaining = (tile) => {
    if (!tile || !tile.busy_until) return 0;
    const ms = Date.parse(tile.busy_until) - Date.now();
    return ms > 0 ? Math.ceil(ms / 1000) : 0;
  };

  App.getUpgradeDurationSec = (type, nextLv) => {
    const map = type === "capital"
      ? App.CONFIG.CAPITAL_UPGRADE_TIME_SEC
      : App.CONFIG.UPGRADE_TIME_SEC;
    return Number((map && map[nextLv]) || 360);
  };

  App.getFacilityStatRows = (type, lv, terrain) => {
    const curLv = Math.max(1, Math.min(5, Number(lv) || 1));
    if (curLv >= 5) return [];
    const nextLv = curLv + 1;
    const f = App.FACILITIES[type];
    if (!f) return [];
    const hp = Array.isArray(f.hp) ? f.hp : [0, 100, 260, 580, 1150, 2200];

    const T = App.TIERS;
    switch (type) {
      case "capital":
        return [
          { label: "👥 人口上限", cur: `+${T.capitalPop[curLv]}`, next: `+${T.capitalPop[nextLv]}`, unit: "" },
          { label: "📦 倉儲上限", cur: `+${T.capitalCap[curLv]}`, next: `+${T.capitalCap[nextLv]}`, unit: "" },
          { label: "🌾🪙 雙產出/時", cur: `+${T.capitalRate[curLv]}`, next: `+${T.capitalRate[nextLv]}`, unit: "/h" },
          { label: "🛡️ 主堡耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "house":
        return [
          { label: "👥 人口上限", cur: `+${T.housePop[curLv]}`, next: `+${T.housePop[nextLv]}`, unit: "" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "farm": {
        const arr = terrain === "wheat" ? T.farmWheat : T.farmNormal;
        return [
          { label: "🌾 產糧/時", cur: `+${arr[curLv]}`, next: `+${arr[nextLv]}`, unit: "/h" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      }
      case "mine": {
        const arr = terrain === "gold_vein" ? T.mineGold : T.mineNormal;
        return [
          { label: "🪙 產金/時", cur: `+${arr[curLv]}`, next: `+${arr[nextLv]}`, unit: "/h" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      }
      case "barracks":
        return [
          { label: "⚔️ 答題徵兵", cur: `+${T.barracksBonus[curLv]}兵/題`, next: `+${T.barracksBonus[nextLv]}兵/題`, unit: "" },
          { label: "🛡️ 駐防覆蓋", cur: `${App.getBarracksRange(curLv)}格`, next: `${App.getBarracksRange(nextLv)}格`, unit: "" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "wall":
        return [
          { label: "🛡️ 城牆耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "tower": {
        const dmg = Array.isArray(f.dmg) ? f.dmg : [0, 4, 10, 22, 44, 85];
        return [
          { label: "🏹 箭塔傷害", cur: String(dmg[curLv]), next: String(dmg[nextLv]), unit: "傷" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      }
      default:
        return [];
    }
  };

  App.computeKingdomStats = (kingdom) => {
    const tiles = (kingdom && kingdom.tiles) ? kingdom.tiles : {};
    const keys = Object.keys(tiles);
    const tileCount = keys.length;
    const T = App.TIERS;

    let popCap = 20;
    let foodCap = 400 + tileCount * 40;
    let goldCap = 400 + tileCount * 40;
    let foodRate = 0;
    let goldRate = 0;
    const soldierRate = 0;
    let barracksLvSum = 0;
    let barracksBonusSum = 0;
    let hasBarracks = false;

    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const t = tiles[k];
      if (!t || !t.type || t.type === "expanding") continue;
      const lv = Math.max(1, Math.min(5, Number(t.lv) || 1));
      const { q, r } = App.parseTileKey(k);
      const terrain = t.terrain || App.getTerrain(q, r);

      switch (t.type) {
        case "capital":
          popCap += T.capitalPop[lv];
          foodCap += T.capitalCap[lv];
          goldCap += T.capitalCap[lv];
          foodRate += T.capitalRate[lv];
          goldRate += T.capitalRate[lv];
          break;
        case "house":
          popCap += T.housePop[lv];
          break;
        case "farm":
          foodRate += (terrain === "wheat" ? T.farmWheat[lv] : T.farmNormal[lv]);
          break;
        case "mine":
          goldRate += (terrain === "gold_vein" ? T.mineGold[lv] : T.mineNormal[lv]);
          break;
        case "barracks":
          barracksLvSum += lv;
          barracksBonusSum += T.barracksBonus[lv];
          hasBarracks = true;
          break;
        default:
          break;
      }
    }

    const quizSoldiersPerCorrect = 3 + barracksBonusSum;

    return {
      tileCount,
      popCap,
      foodCap,
      goldCap,
      foodRate,
      goldRate,
      soldierRate,
      barracksLvSum,
      quizSoldiersPerCorrect,
      hasBarracks
    };
  };

  /* -------------------- 全域共用狀態 -------------------- */
  App.state = {
    token: localStorage.getItem(App.SESSION_STORAGE_KEY) || "",
    playerId: null,
    username: "",
    name: "",
    className: "",
    role: "student",
    kingdom: null,
    categories: [],
    category: "all",
    selected: null,
    hovered: null,
    quiz: null,
    onlineCount: 0,
    unreadBattles: 0,
    announcements: [],
    siege: null,
    guilds: {
      my_guilds: [],
      ally_ids: [],
      ally_guild_map: {},
      guild_leaderboard: [],
      class_leaderboard: []
    }
  };

  App.worldKingdoms = {};
  App.tileOwnerIndex = {};
  App.supabaseClient = null;
  App.realtimeChannel = null;
  App.presenceChannel = null;

  App.rebuildTileIndex = function () {
    const idx = {};
    const kingdoms = App.worldKingdoms || {};
    for (const accId in kingdoms) {
      if (!Object.prototype.hasOwnProperty.call(kingdoms, accId)) continue;
      const k = kingdoms[accId];
      if (!k || !k.tiles) continue;
      const ownerId = k.account_id || accId;
      for (const tk in k.tiles) {
        if (Object.prototype.hasOwnProperty.call(k.tiles, tk)) {
          idx[tk] = ownerId;
        }
      }
    }
    App.tileOwnerIndex = idx;
    return idx;
  };

  /* -------------------- API 與 UI 共用封裝 -------------------- */
  App.api = async function (action, payload = {}) {
    const headers = {
      "Content-Type": "application/json",
      "apikey": App.SUPABASE_PUBLISHABLE_KEY
    };
    if (App.state.token) {
      headers["x-game-session"] = App.state.token;
    }

    const res = await fetch(App.getApiUrl(action), {
      method: "POST",
      headers,
      body: JSON.stringify({ action, ...payload })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `請求失敗 (${res.status})`);
      err.status = res.status;
      err.code = data.code;
      err.details = data;
      throw err;
    }
    return data;
  };

  App.setConnection = function (text, online = false) {
    const el = App.$("#networkStatus");
    if (!el) return;
    const txt = App.$("#connectionText");
    if (txt) txt.textContent = text;
    el.classList.toggle("online", !!online);
  };

  let lastClickPt = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
  let modalCloseTimer = null;
  window.addEventListener("pointerdown", (e) => {
    lastClickPt = { x: e.clientX, y: e.clientY };
  }, { capture: true, passive: true });

  App.openModal = function (title, body, wide = false) {
    const dialog = App.$("#modalDialog");
    const content = App.$("#modalContent");
    const modal = App.$("#modal");
    if (modalCloseTimer) {
      clearTimeout(modalCloseTimer);
      modalCloseTimer = null;
    }
    const isQuiz = String(body || "").includes("quiz-clean") || String(title || "").includes("答題");
    const isHacker = String(body || "").includes("hk-terminal");
    const wasOpen = !!(modal && modal.classList.contains("show") && !modal.classList.contains("hidden"));

    if (dialog) {
      dialog.classList.toggle("wide", !!wide);
      dialog.classList.toggle("quiz-mode", isQuiz);
      dialog.classList.toggle("hacker-mode", isHacker);
      if (!wasOpen) {
        const dx = Math.max(-44, Math.min(44, (lastClickPt.x - window.innerWidth * 0.5) * 0.14));
        const dy = Math.max(-36, Math.min(36, (lastClickPt.y - window.innerHeight * 0.5) * 0.14));
        dialog.style.setProperty("--pop-x", `${dx.toFixed(1)}px`);
        dialog.style.setProperty("--pop-y", `${(dy + 10).toFixed(1)}px`);
      }
    }
    if (content) {
      content.innerHTML = `<h2>${title}</h2>${body}`;
      if (wasOpen) {
        content.classList.remove("content-swap");
        requestAnimationFrame(() => content.classList.add("content-swap"));
      }
    }
    if (modal) {
      modal.classList.remove("closing", "hidden");
      if (!wasOpen) {
        modal.classList.remove("show");
        requestAnimationFrame(() => modal.classList.add("show"));
      } else {
        modal.classList.add("show");
      }
    }
  };

  App.closeModal = function () {
    App.quizAudio?.stop?.();
    App.speech?.cancel?.();
    const modal = App.$("#modal");
    if (modal && modal.classList.contains("show")) {
      modal.classList.remove("show");
      modal.classList.add("closing");
      if (modalCloseTimer) clearTimeout(modalCloseTimer);
      modalCloseTimer = setTimeout(() => {
        modalCloseTimer = null;
        modal.classList.remove("closing");
        modal.classList.add("hidden");
      }, 155);
    } else if (modal) {
      modal.classList.remove("show", "closing");
      modal.classList.add("hidden");
    }
    App.state.quiz = null;
  };

  App.SHOP_SKINS = [
    {
      id: "cosmic_void_citadel",
      target: "capital",
      theme: "cosmic",
      name: "虛空星核・宇宙能源塔",
      subtitle: "👑 首都主堡限定宇宙風動態皮膚",
      priceGold: 12345,
      desc: "黑曜石宇宙反應爐高塔與 4 座磁場約束尖塔，源源不絕向上輸送紫紅等離子能量波，供能給上方懸浮旋轉的紫黑色星核能量球與雙層陀螺星環！",
      awakening: {
        id: "cosmic_void_citadel_awakened",
        name: "超新星覺醒形態",
        priceGold: 100000,
        desc: "下塔超載能量束直貫星核、紫黑能量球朝蒼穹射出貫穿夜空的宇宙光柱，漸層照亮周圍 5 格疆域，並持續向外擴散 3 層宇宙能量衝擊波！"
      }
    },
    {
      id: "meme_67_projector",
      target: "capital",
      theme: "meme67",
      name: "67 迷因全息投影儀",
      subtitle: "📽️ 傳奇迷因限定・立體光束全息主堡",
      priceGold: 67677,
      desc: "精密六角鈦金投影底座搭配 6 座散熱晶柱與 3 組微距光束噴嘴，自中央藍晶光學鏡頭向上投射立體光錐，讓閃耀流金的「67」全息數字與雙層霓虹星環在王國上空懸浮自轉，夜幕降臨時全城綻放耀眼光芒！"
    },
    {
      id: "admin_hacker_fortress",
      target: "capital",
      theme: "hacker",
      adminOnly: true,
      name: "ROOT://矩陣駭客要塞",
      subtitle: "💻 系統管理員專屬限定・量子伺服器主堡",
      priceGold: 0,
      desc: "碳黑六角主機板基座、4 座霓虹 LED 伺服器機櫃高塔與 4 面終端機螢幕，上方懸浮旋轉雙層矩陣加密立方體與流動綠色代碼雨全息光幕，並持續向外發射雷達掃描波！"
    }
  ];

  App.RANK_TIERS = [
    { id: "peerless", name: "舉世無雙", icon: "👑", reqText: "全服第 1 名", color: "#b45309", bg: "linear-gradient(135deg,#fef08a,#fde047)" },
    { id: "overlord", name: "蓋世霸主", icon: "🔥", reqText: "全服前 5%", color: "#b91c1c", bg: "linear-gradient(135deg,#fecaca,#fca5a5)" },
    { id: "marshal",  name: "帝國統帥", icon: "⚔️", reqText: "全服前 15%", color: "#6d28d9", bg: "linear-gradient(135deg,#e9d5ff,#d8b4fe)" },
    { id: "lord",     name: "榮耀領主", icon: "🛡️", reqText: "全服前 35%", color: "#1d4ed8", bg: "linear-gradient(135deg,#bfdbfe,#93c5fd)" },
    { id: "knight",   name: "黃金騎士", icon: "🌟", reqText: "全服前 65%", color: "#047857", bg: "linear-gradient(135deg,#a7f3d0,#6ee7b7)" },
    { id: "pioneer",  name: "新銳拓荒者", icon: "🌱", reqText: "65% 以後", color: "#475569", bg: "linear-gradient(135deg,#e2e8f0,#cbd5e1)" }
  ];

  let _rankCacheAt = 0;
  let _rankCacheMapRef = null;
  let _rankCacheKeyCount = -1;
  let _rankCacheResult = new Map();
  let _rankCacheTotal = 0;

  App.getKingdomRankTier = function (accountId, kingdomsMap) {
    const map = kingdomsMap || App.worldKingdoms || {};
    const now = Date.now();
    const keyCount = Object.keys(map).length;
    if (map !== _rankCacheMapRef || keyCount !== _rankCacheKeyCount || now - _rankCacheAt > 2500) {
      const list = Object.values(map).filter((k) => k && k.account_id);
      list.sort((a, b) => {
        const td = Number(b.trophies || 0) - Number(a.trophies || 0);
        if (td !== 0) return td;
        const ld = Object.keys(b.tiles || {}).length - Object.keys(a.tiles || {}).length;
        if (ld !== 0) return ld;
        return String(a.account_id).localeCompare(String(b.account_id));
      });
      const total = list.length;
      const nextCache = new Map();
      for (let i = 0; i < total; i++) {
        const k = list[i];
        const rank = i + 1;
        const pct = (rank / total) * 100;
        let tier = App.RANK_TIERS[5];
        if (rank === 1) tier = App.RANK_TIERS[0];
        else if (pct <= 5) tier = App.RANK_TIERS[1];
        else if (pct <= 15) tier = App.RANK_TIERS[2];
        else if (pct <= 35) tier = App.RANK_TIERS[3];
        else if (pct <= 65) tier = App.RANK_TIERS[4];
        nextCache.set(k.account_id, { rank, total, percentile: Math.round(pct * 10) / 10, tier });
      }
      _rankCacheMapRef = map;
      _rankCacheKeyCount = keyCount;
      _rankCacheAt = now;
      _rankCacheTotal = total;
      _rankCacheResult = nextCache;
    }
    const hit = _rankCacheResult.get(accountId);
    if (hit) return hit;
    return { rank: 0, total: _rankCacheTotal, percentile: 100, tier: App.RANK_TIERS[5] };
  };

  App.isAlly = function (ownerId) {
    if (!ownerId || ownerId === App.state.playerId) return false;
    return (App.state.guilds.ally_ids || []).includes(ownerId);
  };

  App.allyGuildNames = function (ownerId) {
    return (App.state.guilds.ally_guild_map || {})[ownerId] || [];
  };

  /* -------------------- 極簡毛玻璃 Toast 與確認視窗（取代原生 alert / confirm） -------------------- */
  App.toast = function (message, type = "", durationMs = 2800) {
    const text = String(message ?? "").trim();
    if (!text) return;
    let stack = document.getElementById("glassToastStack");
    if (!stack && document.body) {
      stack = document.createElement("div");
      stack.id = "glassToastStack";
      stack.className = "glass-toast-stack";
      stack.setAttribute("role", "status");
      stack.setAttribute("aria-live", "polite");
      document.body.appendChild(stack);
    }
    if (!stack) return;

    let kind = type;
    if (!kind) {
      if (/^[✅🎉✓]/.test(text) || /成功|完成|已複製/.test(text)) kind = "ok";
      else if (/^⚠️|護盾|不足|至少|禁止|無法|失敗|錯誤/.test(text)) kind = "warn";
      else kind = "info";
    }

    // 避免同時堆疊過多氣泡
    while (stack.children.length >= 3) {
      stack.firstElementChild.remove();
    }

    const el = document.createElement("div");
    el.className = `glass-toast toast-${kind}`;
    el.innerHTML = `<span class="toast-dot" aria-hidden="true"></span><span class="toast-text"></span>`;
    el.querySelector(".toast-text").textContent = text;
    stack.appendChild(el);

    const dismiss = () => {
      if (el._closing) return;
      el._closing = true;
      el.classList.add("toast-out");
      setTimeout(() => el.remove(), 220);
    };
    el.onclick = dismiss;
    const ms = Math.max(1600, Math.min(7000, Number(durationMs) || (text.length > 36 ? 3800 : 2800)));
    setTimeout(dismiss, ms);
  };

  App.confirmModal = function (message, opts = {}) {
    return new Promise((resolve) => {
      const existing = document.getElementById("glassConfirmOverlay");
      if (existing) existing.remove();

      const overlay = document.createElement("div");
      overlay.id = "glassConfirmOverlay";
      overlay.className = "glass-confirm-overlay";
      overlay.setAttribute("role", "alertdialog");
      overlay.setAttribute("aria-modal", "true");

      const title = opts.title || "請確認操作";
      const okText = opts.okText || "確定";
      const cancelText = opts.cancelText || "取消";
      const isDanger = Boolean(opts.danger);

      overlay.innerHTML = `
        <div class="glass-confirm-card">
          <div class="glass-confirm-title"></div>
          <div class="glass-confirm-msg"></div>
          <div class="glass-confirm-actions">
            <button type="button" class="secondary" data-gconf="cancel"></button>
            <button type="button" class="${isDanger ? "danger" : "primary"}" data-gconf="ok"></button>
          </div>
        </div>
      `;
      overlay.querySelector(".glass-confirm-title").textContent = title;
      overlay.querySelector(".glass-confirm-msg").textContent = String(message ?? "");
      const btnCancel = overlay.querySelector('[data-gconf="cancel"]');
      const btnOk = overlay.querySelector('[data-gconf="ok"]');
      btnCancel.textContent = cancelText;
      btnOk.textContent = okText;

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("keydown", onKey, true);
        overlay.classList.add("closing");
        setTimeout(() => overlay.remove(), 160);
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          done(false);
        } else if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          done(true);
        }
      };

      btnCancel.onclick = () => done(false);
      btnOk.onclick = () => done(true);
      overlay.onclick = (e) => { if (e.target === overlay) done(false); };
      window.addEventListener("keydown", onKey, true);

      document.body.appendChild(overlay);
      requestAnimationFrame(() => btnOk.focus());
    });
  };
})(window.HexRealm);

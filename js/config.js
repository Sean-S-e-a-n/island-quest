"use strict";

/* ============================================================
   js/config.js — 全域命名空間、Supabase 設定、平衡數值、API 封裝
============================================================ */
window.StarSector = window.StarSector || {};

(function (App) {
  App.SUPABASE_URL = "https://apkxmtgrvjumecrqsnbz.supabase.co";
  App.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Z-GVnUtVw7PDXxCIC0FnJw_SOthEHI_";
  App.API_URL = `${App.SUPABASE_URL}/functions/v1/game-auth`;
  App.SUPABASE_USAGE_URL = "https://supabase.com/dashboard/org/rydzbfydsuznrmyrbnzz/usage";
  App.SESSION_STORAGE_KEY = "star_sector_session_v1";
  App.WORLD_ID = "main";

  App.CONFIG = {
    WORLD_SIZE: 90,
    WORLD_SEED: 20261219,
    MAX_ONLINE: 200,
    BASE_MAX_ENERGY: 200,
    CORE_ENERGY_BONUS: 15,
    MAX_CORE_ENERGY_BONUS: 90,
    START_ENERGY: 200,
    START_COINS: 600,
    ENERGY_COST: { expand: 10, attack: 14, train: 8 },
    ENERGY_REGEN_PER_MIN: 2,
    CORRECT_COINS: { expand: 35, attack: 45, train: 20 },
    ENEMY_START_HP: 2,
    HEX_SIZE: 40,
    ZOOM_MIN: 0.42,
    ZOOM_MAX: 1.85,
    QUESTIONS_PER_ACTION: { expand: 2, attack: 3, train: 1 },
    QUESTIONS_PER_DIFFICULTY: {
      easy: { expand: 1, attack: 2, train: 1 },
      normal: { expand: 2, attack: 3, train: 1 },
      hard: { expand: 3, attack: 5, train: 2 }
    },
    EXTRA_QUESTION_PER_ENEMY_HP: 1,
    EXTRA_QUESTION_PER_DEFENSE_LEVEL: 1,
    MAX_JAMMER_EXTRA_QUESTIONS: 2,
    MAX_QUESTIONS_PER_ACTION: 8,
    MIN_CORRECT_RATE: 0.6,
    CHARGE_ENERGY_ON_ABANDON: false,
    MAX_CUSTOM_GUILDS: 3,
    GUILD_CREATE_COST: 200,
    BUILDINGS: {
      extractor: {
        name: "晶礦採集站",
        icon: "💎",
        cost: 300,
        rateNormal: 25,
        rateCrystal: 40,
        maxHours: 24,
        desc: "每小時產 25 信用點（晶礦星帶 40/時），24h 滿倉；HP 鎖定為 1（脆皮高價值）"
      },
      turret: {
        name: "軌道脈衝砲",
        icon: "☄️",
        cost: 450,
        range: 2,
        desc: "射程 2 格，每日削弱敵方星區 -1 HP（最低留 1 血、每日限一次、不傷盟友）"
      },
      jammer: {
        name: "認知干擾塔",
        icon: "📡",
        cost: 400,
        range: 1,
        desc: "涵蓋自身與周圍 1 格，敵人攻擊時多答 +1 題（最多疊加 +2 題封頂）"
      }
    },
    TERRAINS: {
      habitable: { name: "宜居星區", icon: "🌌", bonus: "標準星區，可自由改造設施" },
      asteroid: { name: "隕石防禦帶", icon: "☄️", bonus: "天然護盾：佔領時初始防禦 +1、HP +1" },
      crystal: { name: "晶礦星帶", icon: "💎", bonus: "建造晶礦採集站產量 +60%（40 信用點/時）" },
      core: { name: "恆星能源核", icon: "🌟", bonus: "每佔領 1 格提升能量上限 +15（最多 +90）" }
    }
  };

  // 其他指揮官／班級高對比星際霓虹配色盤（避開己方翠綠與叛軍磚紅）
  App.NEON_PALETTES = [
    { fill: "#173766", border: "#38bdf8", glow: "rgba(56,189,248,0.45)", badge: "#0284c7" }, // 電光藍
    { fill: "#381f66", border: "#a78bfa", glow: "rgba(167,139,250,0.45)", badge: "#7c3aed" }, // 星雲紫
    { fill: "#573910", border: "#fbbf24", glow: "rgba(251,191,36,0.45)", badge: "#d97706" }, // 恆星金
    { fill: "#591c47", border: "#f472b6", glow: "rgba(244,114,182,0.45)", badge: "#db2777" }, // 超新星粉
    { fill: "#12494d", border: "#2dd4bf", glow: "rgba(45,212,191,0.45)", badge: "#0d9488" }, // 離子青
    { fill: "#282e6e", border: "#818cf8", glow: "rgba(129,140,248,0.45)", badge: "#4f46e5" }, // 深空靛
    { fill: "#5c2b14", border: "#fb923c", glow: "rgba(251,146,60,0.45)", badge: "#ea580c" }, // 烈焰橘
    { fill: "#4b1f5c", border: "#e879f9", glow: "rgba(232,121,249,0.45)", badge: "#c026d3" }  // 量子洋紅
  ];

  App.EDGE_DIRS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

  App.$ = (s) => document.querySelector(s);
  App.esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));

  App.hashString = function (str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  App.hexDistance = function (q1, r1, q2, r2) {
    return Math.max(Math.abs(q1 - q2), Math.abs(r1 - r2), Math.abs((q1 + r1) - (q2 + r2)));
  };

  // 全域共用狀態
  App.state = {
    token: localStorage.getItem(App.SESSION_STORAGE_KEY) || "",
    playerId: null,
    username: "",
    name: "",
    className: "",
    role: "student",
    avatar: 0,
    energy: App.CONFIG.START_ENERGY,
    maxEnergy: App.CONFIG.BASE_MAX_ENERGY,
    coins: App.CONFIG.START_COINS,
    territories: 0,
    correctStreak: 0,
    homeTile: null,
    category: "all",
    categories: [],
    viewMode: "tactical", // "tactical" | "class"
    selected: null,
    hovered: null,
    quiz: null,
    onlineCount: 0,
    guilds: {
      my_guilds: [],
      ally_ids: [],
      ally_guild_map: {},
      guild_leaderboard: [],
      class_leaderboard: []
    }
  };

  App.remoteTiles = {};
  App.remotePlayers = {};
  App.supabaseClient = null;
  App.realtimeChannel = null;
  App.presenceChannel = null;

  App.api = async function (action, payload = {}) {
    const headers = {
      "Content-Type": "application/json",
      "apikey": App.SUPABASE_PUBLISHABLE_KEY
    };
    if (App.state.token) headers["x-game-session"] = App.state.token;

    const res = await fetch(App.API_URL, {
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
    App.$("#connectionText").textContent = text;
    el.classList.toggle("online", online);
  };

  App.openModal = function (title, body, wide = false) {
    App.$("#modalDialog").classList.toggle("wide", wide);
    App.$("#modalContent").innerHTML = `<h2>${title}</h2>${body}`;
    App.$("#modal").classList.add("show");
  };

  App.closeModal = function () {
    const z = App.state.quiz;
    if (z && !z.energyCharged && App.CONFIG.CHARGE_ENERGY_ON_ABANDON) {
      App.state.energy = Math.max(0, App.state.energy - z.cost);
      if (App.updateHUD) App.updateHUD();
    }
    App.$("#modal").classList.remove("show");
    App.state.quiz = null;
  };

  App.isAlly = function (ownerId) {
    if (!ownerId || ownerId === App.state.playerId) return false;
    return (App.state.guilds.ally_ids || []).includes(ownerId);
  };

  App.allyGuildNames = function (ownerId) {
    return (App.state.guilds.ally_guild_map || {})[ownerId] || [];
  };
})(window.StarSector);

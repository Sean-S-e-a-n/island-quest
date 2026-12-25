"use strict";

/* ============================================================
   js/config.js — 全域命名空間、Supabase 設定、平衡數值、API 封裝
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  App.SUPABASE_URL = "https://apkxmtgrvjumecrqsnbz.supabase.co";
  App.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Z-GVnUtVw7PDXxCIC0FnJw_SOthEHI_";
  App.API_URL = `${App.SUPABASE_URL}/functions/v1/game-auth`;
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
    UPGRADE_TIME_SEC: { 2: 1200, 3: 3600 },
    CAPITAL_UPGRADE_TIME_SEC: { 2: 1800, 3: 5400 }
  };

  App.FACILITIES = {
    capital: {
      name: "首都主堡",
      icon: "👑",
      maxLv: 3,
      hp: [0, 220, 340, 480],
      upgGold: [0, 0, 450, 1200],
      upgFood: [0, 0, 250, 700],
      desc: "王國核心，提升人口上限，敵軍攻陷此處即判勝"
    },
    house: {
      name: "民宅",
      icon: "🏠",
      maxLv: 3,
      hp: [0, 90, 140, 200],
      gold: 80,
      food: 40,
      desc: "每級提升人口上限 +15"
    },
    farm: {
      name: "農田",
      icon: "🌾",
      maxLv: 3,
      hp: [0, 85, 130, 180],
      gold: 70,
      food: 0,
      desc: "每小時產糧食 +20/級（沃土麥田 +28/級）"
    },
    mine: {
      name: "金礦",
      icon: "⛏️",
      maxLv: 3,
      hp: [0, 95, 145, 210],
      gold: 40,
      food: 70,
      desc: "每小時產金幣 +18/級（金礦脈 +25/級）"
    },
    barracks: {
      name: "兵營",
      icon: "⚔️",
      maxLv: 3,
      hp: [0, 110, 170, 240],
      gold: 100,
      food: 60,
      desc: "取消掛機送兵；每級提升「答題徵兵」效率 +3 士兵/題"
    },
    wall: {
      name: "城牆",
      icon: "🧱",
      maxLv: 3,
      hp: [0, 150, 250, 380],
      gold: 60,
      food: 20,
      desc: "堅固白石防線，阻擋敵軍推進"
    },
    tower: {
      name: "箭塔堡壘",
      icon: "🏰",
      maxLv: 3,
      hp: [0, 120, 200, 300],
      gold: 130,
      food: 40,
      range: 2,
      dmg: [0, 3, 5, 7],
      desc: "射程 2 格，敵軍攻城時自動反擊消耗其士兵"
    }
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
    const mult = nextLv === 2 ? 2.8 : 6.5;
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
    const curLv = Math.max(1, Math.min(3, Number(lv) || 1));
    if (curLv >= 3) return [];
    const nextLv = curLv + 1;
    const f = App.FACILITIES[type];
    if (!f) return [];
    const hp = Array.isArray(f.hp) ? f.hp : [0, 100, 150, 220];

    switch (type) {
      case "capital":
        return [
          { label: "👥 人口上限", cur: `+${20 * curLv}`, next: `+${20 * nextLv}`, unit: "" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" },
          { label: "📦 倉儲", cur: `+${300 * curLv}`, next: `+${300 * nextLv}`, unit: "" }
        ];
      case "house":
        return [
          { label: "👥 人口上限", cur: `+${15 * curLv}`, next: `+${15 * nextLv}`, unit: "" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "farm": {
        const rate = terrain === "wheat" ? 28 : 20;
        return [
          { label: "🌾 產糧/時", cur: `+${rate * curLv}`, next: `+${rate * nextLv}`, unit: "/h" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      }
      case "mine": {
        const rate = terrain === "gold_vein" ? 25 : 18;
        return [
          { label: "🪙 產金/時", cur: `+${rate * curLv}`, next: `+${rate * nextLv}`, unit: "/h" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      }
      case "barracks":
        return [
          { label: "⚔️ 答題徵兵", cur: `+${3 * curLv}兵/題`, next: `+${3 * nextLv}兵/題`, unit: "" },
          { label: "🛡️ 耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "wall":
        return [
          { label: "🛡️ 城牆耐久", cur: String(hp[curLv]), next: String(hp[nextLv]), unit: "HP" }
        ];
      case "tower": {
        const dmg = Array.isArray(f.dmg) ? f.dmg : [0, 3, 5, 7];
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

    let popCap = 20;
    let foodCap = 400 + tileCount * 40;
    let goldCap = 400 + tileCount * 40;
    let foodRate = 0;
    let goldRate = 0;
    const soldierRate = 0;
    let barracksLvSum = 0;
    let hasBarracks = false;

    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const t = tiles[k];
      if (!t || !t.type) continue;
      const lv = Math.max(1, Number(t.lv) || 1);
      const { q, r } = App.parseTileKey(k);
      const terrain = t.terrain || App.getTerrain(q, r);

      switch (t.type) {
        case "capital":
          popCap += lv * 20;
          foodCap += lv * 300;
          goldCap += lv * 300;
          foodRate += 10 * lv;
          goldRate += 10 * lv;
          break;
        case "house":
          popCap += lv * 15;
          break;
        case "farm":
          foodRate += lv * (terrain === "wheat" ? 28 : 20);
          break;
        case "mine":
          goldRate += lv * (terrain === "gold_vein" ? 25 : 18);
          break;
        case "barracks":
          barracksLvSum += lv;
          hasBarracks = true;
          break;
        default:
          break;
      }
    }

    const quizSoldiersPerCorrect = 3 + barracksLvSum * 3;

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
    const wasOpen = !!(modal && modal.classList.contains("show") && !modal.classList.contains("hidden"));

    if (dialog) {
      dialog.classList.toggle("wide", !!wide);
      dialog.classList.toggle("quiz-mode", isQuiz);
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
        void content.offsetWidth;
        content.classList.add("content-swap");
      }
    }
    if (modal) {
      modal.classList.remove("closing", "hidden");
      if (!wasOpen) {
        modal.classList.remove("show");
        void modal.offsetWidth;
      }
      modal.classList.add("show");
    }
  };

  App.closeModal = function () {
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

  App.isAlly = function (ownerId) {
    if (!ownerId || ownerId === App.state.playerId) return false;
    return (App.state.guilds.ally_ids || []).includes(ownerId);
  };

  App.allyGuildNames = function (ownerId) {
    return (App.state.guilds.ally_guild_map || {})[ownerId] || [];
  };
})(window.HexRealm);

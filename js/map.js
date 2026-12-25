"use strict";

/* ============================================================
   js/map.js — Polytopia × Dorfromantik 低多邊形 3D 立體微縮地圖引擎
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SQRT3 = Math.sqrt(3);
  const RENDER_MODE_KEY = "hex_realm_render_mode";
  const MODE_CFG = {
    "2d": {
      tiltY: 1.0,
      extrudeY: 0,
      extrudeX: 0,
      uprightScale: 1.0,
      castShadow: false,
      clouds: false,
      cliffStrata: false
    },
    "2.5d": {
      tiltY: 0.85,
      extrudeY: 9.5,
      extrudeX: 1.8,
      uprightScale: 1.15,
      castShadow: true,
      clouds: false,
      cliffStrata: false
    },
    "3d": {
      tiltY: 0.62,
      extrudeY: 22,
      extrudeX: 3.2,
      uprightScale: 1.55,
      castShadow: true,
      clouds: true,
      cliffStrata: true
    }
  };

  function loadRenderMode() {
    try {
      const saved = localStorage.getItem(RENDER_MODE_KEY);
      if (saved && Object.prototype.hasOwnProperty.call(MODE_CFG, saved)) {
        return saved;
      }
    } catch (_) {}
    return "3d";
  }

  let renderMode = loadRenderMode();

  function getRenderMode() {
    return renderMode;
  }

  function getModeCfg() {
    return MODE_CFG[renderMode] || MODE_CFG["3d"];
  }

  function setRenderMode(mode) {
    if (!Object.prototype.hasOwnProperty.call(MODE_CFG, mode)) return renderMode;
    renderMode = mode;
    try {
      localStorage.setItem(RENDER_MODE_KEY, mode);
    } catch (_) {}
    renderMap();
    return renderMode;
  }

  // Pointy-top 六角形單位頂點（角度 -30°, 30°, 90°, 150°, 210°, 270°）
  // 邊 i (v[i] -> v[(i+1)%6]) 精準對應 App.EDGE_DIRS[i]
  const HEX_CORNERS = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    HEX_CORNERS.push({ x: Math.cos(ang), y: Math.sin(ang) });
  }

  // 和諧日光低多邊形色板（3 側面立體明暗）
  const TERRAIN_PALETTE = {
    grass: {
      top: "#7ae582",
      topAlt: "#68d873",
      sideRightDeep: "#15803d",
      sideRight: "#22a559",
      sideLeft: "#48c774",
      stroke: "rgba(21, 128, 61, 0.16)"
    },
    forest: {
      top: "#34c77b",
      topAlt: "#2cb970",
      sideRightDeep: "#065f46",
      sideRight: "#0c855d",
      sideLeft: "#1fa873",
      stroke: "rgba(6, 95, 70, 0.18)"
    },
    wheat: {
      top: "#fde047",
      topAlt: "#facc15",
      sideRightDeep: "#a16207",
      sideRight: "#ca8a04",
      sideLeft: "#eab308",
      stroke: "rgba(161, 98, 7, 0.18)"
    },
    gold_vein: {
      top: "#cbd5e1",
      topAlt: "#dbe3ec",
      sideRightDeep: "#475569",
      sideRight: "#64748b",
      sideLeft: "#94a3b8",
      stroke: "rgba(51, 65, 85, 0.2)"
    },
    water: {
      top: "#38bdf8",
      topAlt: "#2cb3f0",
      shallow: "#67e8f9",
      shallowAlt: "#56e0f5",
      stroke: "rgba(2, 132, 199, 0.15)"
    }
  };

  let canvas = null;
  let ctx = null;
  let rafId = 0;
  let animLoopRunning = false;
  let lastAnimDraw = 0;
  let effects = [];
  let terrainCache = new Map();
  let coastMaskCache = new Map();
  let rgbaCache = new Map();
  let shadeCache = new Map();

  App.view = {
    x: 0,
    y: 0,
    zoom: 1.0,
    w: 800,
    h: 600,
    dpr: 1
  };

  /* -------------------- 座標轉換 -------------------- */
  function hexToPixel(q, r) {
    const s = App.CONFIG.HEX_SIZE;
    return {
      x: s * SQRT3 * (q + r * 0.5),
      y: s * 1.5 * r
    };
  }

  function pixelToHex(px, py) {
    const s = App.CONFIG.HEX_SIZE;
    const qf = ((SQRT3 / 3) * px - (1 / 3) * py) / s;
    const rf = ((2 / 3) * py) / s;
    const sf = -qf - rf;

    let rq = Math.round(qf);
    let rr = Math.round(rf);
    const rs = Math.round(sf);

    const dq = Math.abs(rq - qf);
    const dr = Math.abs(rr - rf);
    const ds = Math.abs(rs - sf);

    if (dq > dr && dq > ds) {
      rq = -rr - rs;
    } else if (dr > ds) {
      rr = -rq - rs;
    }
    return { q: rq, r: rr };
  }

  function screenToWorld(sx, sy) {
    const cfg = getModeCfg();
    return {
      x: (sx - App.view.w * 0.5) / App.view.zoom + App.view.x,
      y: (sy - App.view.h * 0.5) / (App.view.zoom * cfg.tiltY) + App.view.y
    };
  }

  function getCachedTerrain(q, r) {
    const key = App.tileKey(q, r);
    let t = terrainCache.get(key);
    if (!t) {
      t = App.getTerrain(q, r);
      terrainCache.set(key, t);
    }
    return t;
  }

  function getWaterCoastMask(q, r) {
    const key = App.tileKey(q, r);
    const cached = coastMaskCache.get(key);
    if (cached !== undefined) return cached;
    let mask = 0;
    for (let d = 0; d < 6; d++) {
      const nq = q + App.EDGE_DIRS[d][0];
      const nr = r + App.EDGE_DIRS[d][1];
      if (getCachedTerrain(nq, nr) !== "water") {
        mask |= (1 << d);
      }
    }
    coastMaskCache.set(key, mask);
    return mask;
  }

  function hexToRgba(hex, alpha) {
    const key = `${hex}_${alpha}`;
    const cached = rgbaCache.get(key);
    if (cached) return cached;
    const h = String(hex || "#2563eb").replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const num = parseInt(full, 16);
    const out = Number.isNaN(num)
      ? `rgba(37,99,235,${alpha})`
      : `rgba(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255},${alpha})`;
    rgbaCache.set(key, out);
    return out;
  }

  function shadeHex(hex, factor) {
    const key = `${hex}_${factor}`;
    const cached = shadeCache.get(key);
    if (cached) return cached;
    const h = String(hex || "#2563eb").replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const num = parseInt(full, 16);
    if (Number.isNaN(num)) return hex || "#2563eb";
    const r = Math.max(0, Math.min(255, Math.round(((num >> 16) & 255) * factor)));
    const g = Math.max(0, Math.min(255, Math.round(((num >> 8) & 255) * factor)));
    const b = Math.max(0, Math.min(255, Math.round((num & 255) * factor)));
    const out = `rgb(${r},${g},${b})`;
    shadeCache.set(key, out);
    return out;
  }

  /* -------------------- 初始化與視窗縮放 -------------------- */
  function initMapCanvas() {
    canvas = App.$("#mapCanvas");
    if (!canvas) return;
    ctx = canvas.getContext("2d", { alpha: false });
    resizeMap();
  }

  function resizeMap() {
    if (!canvas) return;
    const parent = canvas.parentElement || document.body;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    App.view.w = Math.max(1, Math.floor(rect.width));
    App.view.h = Math.max(1, Math.floor(rect.height));
    App.view.dpr = dpr;

    canvas.width = Math.floor(App.view.w * dpr);
    canvas.height = Math.floor(App.view.h * dpr);
    canvas.style.width = App.view.w + "px";
    canvas.style.height = App.view.h + "px";
    renderMap();
  }

  function centerOnTile(q, r, zoom) {
    const p = hexToPixel(q, r);
    App.view.x = p.x;
    App.view.y = p.y;
    if (typeof zoom === "number") {
      App.view.zoom = Math.max(App.CONFIG.ZOOM_MIN, Math.min(App.CONFIG.ZOOM_MAX, zoom));
    }
    renderMap();
  }

  function centerOnKingdom(kingdomOrId, zoom) {
    const kingdom = (typeof kingdomOrId === "string")
      ? (App.worldKingdoms && App.worldKingdoms[kingdomOrId])
      : kingdomOrId;
    if (!kingdom) return;
    const q = typeof kingdom.capital_q === "number" ? kingdom.capital_q : (typeof kingdom.home_q === "number" ? kingdom.home_q : 0);
    const r = typeof kingdom.capital_r === "number" ? kingdom.capital_r : (typeof kingdom.home_r === "number" ? kingdom.home_r : 0);
    centerOnTile(q, r, zoom);
  }

  function centerOnHome(zoom) {
    const k = App.state.kingdom || (App.state.playerId && App.worldKingdoms[App.state.playerId]);
    if (k) {
      centerOnKingdom(k, zoom);
    } else {
      centerOnTile(0, 0, zoom);
    }
  }

  /* -------------------- 幾何繪製輔助 -------------------- */
  function traceHex(cx, cy, radius) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const vx = cx + HEX_CORNERS[i].x * radius;
      const vy = cy + HEX_CORNERS[i].y * radius;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
  }

  function drawRoundedRect(x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawSparkleStar(x, y, size) {
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size * 0.28, y - size * 0.28);
    ctx.lineTo(x + size, y);
    ctx.lineTo(x + size * 0.28, y + size * 0.28);
    ctx.lineTo(x, y + size);
    ctx.lineTo(x - size * 0.28, y + size * 0.28);
    ctx.lineTo(x - size, y);
    ctx.lineTo(x - size * 0.28, y - size * 0.28);
    ctx.closePath();
    ctx.fill();
  }

  function drawCastShadow(cx, cy, rx, ry, cfg) {
    if (!cfg || !cfg.castShadow) return;
    const is3d = !!cfg.cliffStrata;
    const stretch = is3d ? (cfg.uprightScale * 0.78) : 0.85;
    const ox = (is3d ? 10 : 5) * stretch * 0.85;
    const oy = (is3d ? 7 : 4) * stretch * 0.85;
    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.rotate(0.26);
    ctx.fillStyle = is3d ? "rgba(15, 23, 42, 0.18)" : "rgba(15, 23, 42, 0.12)";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx * stretch, ry * stretch, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /* -------------------- 3D 低多邊形漂浮雲層與雲影 -------------------- */
  const CLOUD_SEEDS = [
    { xRatio: 0.12, yRatio: 0.16, scale: 1.15, speed: 6.5 },
    { xRatio: 0.48, yRatio: 0.28, scale: 0.92, speed: 5.0 },
    { xRatio: 0.82, yRatio: 0.14, scale: 1.25, speed: 7.4 },
    { xRatio: 0.26, yRatio: 0.66, scale: 1.05, speed: 5.8 },
    { xRatio: 0.72, yRatio: 0.78, scale: 1.18, speed: 6.2 }
  ];

  function drawLowPolyCloudPuff(cx, cy, r, fillTop, fillBottom) {
    ctx.beginPath();
    ctx.moveTo(cx - r, cy + r * 0.12);
    ctx.lineTo(cx - r * 0.52, cy - r * 0.58);
    ctx.lineTo(cx + r * 0.32, cy - r * 0.66);
    ctx.lineTo(cx + r, cy - r * 0.05);
    ctx.lineTo(cx + r * 0.65, cy + r * 0.42);
    ctx.lineTo(cx - r * 0.68, cy + r * 0.42);
    ctx.closePath();
    ctx.fillStyle = fillTop;
    ctx.fill();

    if (fillBottom) {
      ctx.beginPath();
      ctx.moveTo(cx - r, cy + r * 0.12);
      ctx.lineTo(cx + r, cy - r * 0.05);
      ctx.lineTo(cx + r * 0.65, cy + r * 0.42);
      ctx.lineTo(cx - r * 0.68, cy + r * 0.42);
      ctx.closePath();
      ctx.fillStyle = fillBottom;
      ctx.fill();
    }
  }

  function drawDriftingClouds(minX, maxX, minY, maxY, now, cfg) {
    if (!cfg || !cfg.clouds) return;
    const spanX = Math.max(900, (maxX - minX) + 320);
    const spanY = Math.max(700, (maxY - minY) + 240);
    const baseLeft = Math.floor(minX / spanX) * spanX - 160;
    const baseTop = minY - 60;
    const tSec = now * 0.001;

    ctx.save();
    for (let i = 0; i < CLOUD_SEEDS.length; i++) {
      const c = CLOUD_SEEDS[i];
      const rawX = (c.xRatio * spanX + tSec * c.speed) % spanX;
      const wx = baseLeft + (rawX < 0 ? rawX + spanX : rawX);
      const wy = baseTop + c.yRatio * spanY;
      const sc = c.scale;

      // 地面柔和雲影（平貼傾斜海面與地形）
      ctx.save();
      ctx.translate(wx + 48, wy + 52);
      ctx.scale(sc, sc * 0.9);
      drawLowPolyCloudPuff(-28, 6, 30, "rgba(15, 23, 42, 0.065)", null);
      drawLowPolyCloudPuff(6, -6, 38, "rgba(15, 23, 42, 0.065)", null);
      drawLowPolyCloudPuff(36, 8, 26, "rgba(15, 23, 42, 0.065)", null);
      ctx.restore();

      // 半透明幾何浮雲本體
      ctx.save();
      ctx.translate(wx, wy);
      ctx.scale(sc, sc / cfg.tiltY * 0.72);
      drawLowPolyCloudPuff(-28, 6, 30, "rgba(255, 255, 255, 0.42)", "rgba(226, 232, 240, 0.28)");
      drawLowPolyCloudPuff(4, -8, 40, "rgba(255, 255, 255, 0.46)", "rgba(226, 232, 240, 0.28)");
      drawLowPolyCloudPuff(36, 8, 27, "rgba(255, 255, 255, 0.40)", "rgba(226, 232, 240, 0.25)");
      ctx.restore();
    }
    ctx.restore();
  }

  /* -------------------- 蔚藍海洋背景與柔和幾何浪紋 -------------------- */
  function drawOceanBackground(minX, maxX, minY, maxY, now, cfg) {
    const grad = ctx.createLinearGradient(0, minY - 40, 0, maxY + 40);
    if (cfg && cfg.clouds) {
      // 3D 日光天際線至淺海大氣漸層
      grad.addColorStop(0, "#38bdf8");
      grad.addColorStop(0.28, "#60d5fa");
      grad.addColorStop(0.68, "#7dd3fc");
      grad.addColorStop(1, "#bae6fd");
    } else {
      grad.addColorStop(0, "#7dd3fc");
      grad.addColorStop(1, "#bae6fd");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(minX - 60, minY - 60, (maxX - minX) + 120, (maxY - minY) + 120);

    // 柔和弧形幾何波紋（依世界座標固定，輕微漂移）
    const stepX = 118;
    const stepY = 78;
    const startX = Math.floor(minX / stepX) * stepX;
    const startY = Math.floor(minY / stepY) * stepY;
    const drift = Math.sin(now * 0.0012) * 5;

    ctx.strokeStyle = "rgba(224, 242, 254, 0.45)";
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let y = startY; y <= maxY + stepY; y += stepY) {
      const rowOffset = (Math.round(y / stepY) & 1) ? stepX * 0.5 : 0;
      for (let x = startX; x <= maxX + stepX; x += stepX) {
        const wx = x + rowOffset + drift;
        ctx.moveTo(wx - 15, y);
        ctx.quadraticCurveTo(wx - 7.5, y - 4.5, wx, y);
        ctx.quadraticCurveTo(wx + 7.5, y - 4.5, wx + 15, y);
      }
    }
    ctx.stroke();
  }

  /* -------------------- 3D 低多邊形六角格塊 -------------------- */
  function drawWaterTile(cx, cy, s, h, coastMask, now, cfg) {
    const r = s - 0.5;
    const pal = TERRAIN_PALETTE.water;
    const wy = cy + (cfg && cfg.extrudeY > 0 ? Math.min(6, cfg.extrudeY * 0.36) : 0);

    traceHex(cx, wy, r);
    if (coastMask) {
      ctx.fillStyle = (h & 1) ? pal.shallow : pal.shallowAlt;
    } else {
      ctx.fillStyle = (h & 1) ? pal.top : pal.topAlt;
    }
    ctx.fill();

    ctx.strokeStyle = coastMask ? "rgba(14, 165, 233, 0.16)" : pal.stroke;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // 鄰接陸地邊緣的淺水浪花白邊
    if (coastMask) {
      const rBand = r - 2.3;
      const rRim = r - 0.9;
      ctx.lineCap = "round";
      for (let d = 0; d < 6; d++) {
        if (!(coastMask & (1 << d))) continue;
        const c1 = HEX_CORNERS[d];
        const c2 = HEX_CORNERS[(d + 1) % 6];

        // 柔和白沫寬帶
        ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.moveTo(cx + c1.x * rBand, wy + c1.y * rBand);
        ctx.lineTo(cx + c2.x * rBand, wy + c2.y * rBand);
        ctx.stroke();

        // 銳利海岸線浪花高光
        ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(cx + c1.x * rRim, wy + c1.y * rRim);
        ctx.lineTo(cx + c2.x * rRim, wy + c2.y * rRim);
        ctx.stroke();
      }
    } else if ((h % 3) === 0) {
      // 深水弧形光紋
      ctx.strokeStyle = "rgba(224, 242, 254, 0.52)";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(cx - 10, wy - 1);
      ctx.quadraticCurveTo(cx - 5, wy - 4.5, cx, wy - 1);
      ctx.quadraticCurveTo(cx + 5, wy - 4.5, cx + 10, wy - 1);
      ctx.stroke();
    }

    // 3D 日光水面微閃星芒
    if (cfg && cfg.clouds && (h % 7) === 0) {
      const shimmer = 0.45 + 0.55 * Math.sin(now * 0.0024 + (h & 31));
      if (shimmer > 0.55) {
        const gx = cx + ((h & 7) - 3.5) * 4;
        const gy = wy + (((h >> 3) & 7) - 3.5) * 3;
        ctx.save();
        ctx.globalAlpha = (shimmer - 0.5) * 1.4;
        drawSparkleStar(gx, gy, 3.2);
        ctx.restore();
      }
    }
  }

  function drawLandPrism(cx, cy, s, terrain, h, hasFacility, now, cfg) {
    const r = s - 0.7;
    const pal = TERRAIN_PALETTE[terrain] || TERRAIN_PALETTE.grass;
    const ex = cfg ? cfg.extrudeX : 0;
    const ey = cfg ? cfg.extrudeY : 0;

    // 計算 6 個頂點
    const v = [];
    for (let i = 0; i < 6; i++) {
      v.push({
        x: cx + HEX_CORNERS[i].x * r,
        y: cy + HEX_CORNERS[i].y * r
      });
    }

    // 立體岩壁（2D 模式 extrudeY === 0 時完全跳過）
    if (ey > 0) {
      if (cfg.cliffStrata) {
        // 3D 雙層雕刻岩壁：上 28% 垂懸草坡／地貌邊緣 + 下 72% 岩石／砂岩岩層
        const lipX = ex * 0.28;
        const lipY = ey * 0.28;
        const isSandstone = terrain === "wheat";
        const rockDeep = isSandstone ? "#92400e" : "#475569";
        const rockMid = isSandstone ? "#b45309" : "#64748b";
        const rockLight = isSandstone ? "#d97706" : "#94a3b8";

        // 下層 72% 岩石岩層
        // 1. 右側深暗岩面 (v0 -> v1)
        ctx.beginPath();
        ctx.moveTo(v[0].x + lipX, v[0].y + lipY);
        ctx.lineTo(v[1].x + lipX, v[1].y + lipY);
        ctx.lineTo(v[1].x + ex, v[1].y + ey);
        ctx.lineTo(v[0].x + ex, v[0].y + ey);
        ctx.closePath();
        ctx.fillStyle = rockDeep;
        ctx.fill();

        // 2. 右下暗岩面 (v1 -> v2)
        ctx.beginPath();
        ctx.moveTo(v[1].x + lipX, v[1].y + lipY);
        ctx.lineTo(v[2].x + lipX, v[2].y + lipY);
        ctx.lineTo(v[2].x + ex, v[2].y + ey);
        ctx.lineTo(v[1].x + ex, v[1].y + ey);
        ctx.closePath();
        ctx.fillStyle = rockMid;
        ctx.fill();

        // 3. 左下暖中明岩面 (v2 -> v3)
        ctx.beginPath();
        ctx.moveTo(v[2].x + lipX, v[2].y + lipY);
        ctx.lineTo(v[3].x + lipX, v[3].y + lipY);
        ctx.lineTo(v[3].x + ex, v[3].y + ey);
        ctx.lineTo(v[2].x + ex, v[2].y + ey);
        ctx.closePath();
        ctx.fillStyle = rockLight;
        ctx.fill();

        // 岩層中段紋理折痕
        const midX = ex * 0.64;
        const midY = ey * 0.64;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.14)";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(v[0].x + midX, v[0].y + midY);
        ctx.lineTo(v[1].x + midX, v[1].y + midY);
        ctx.lineTo(v[2].x + midX, v[2].y + midY);
        ctx.lineTo(v[3].x + midX, v[3].y + midY);
        ctx.stroke();

        // 上層 28% 地貌草皮／土層垂邊
        ctx.beginPath();
        ctx.moveTo(v[0].x, v[0].y);
        ctx.lineTo(v[1].x, v[1].y);
        ctx.lineTo(v[1].x + lipX, v[1].y + lipY);
        ctx.lineTo(v[0].x + lipX, v[0].y + lipY);
        ctx.closePath();
        ctx.fillStyle = pal.sideRightDeep;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(v[1].x, v[1].y);
        ctx.lineTo(v[2].x, v[2].y);
        ctx.lineTo(v[2].x + lipX, v[2].y + lipY);
        ctx.lineTo(v[1].x + lipX, v[1].y + lipY);
        ctx.closePath();
        ctx.fillStyle = pal.sideRight;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(v[2].x, v[2].y);
        ctx.lineTo(v[3].x, v[3].y);
        ctx.lineTo(v[3].x + lipX, v[3].y + lipY);
        ctx.lineTo(v[2].x + lipX, v[2].y + lipY);
        ctx.closePath();
        ctx.fillStyle = pal.sideLeft;
        ctx.fill();

        // 草坡垂邊下緣陰影線
        ctx.strokeStyle = "rgba(15, 23, 42, 0.22)";
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(v[0].x + lipX, v[0].y + lipY);
        ctx.lineTo(v[1].x + lipX, v[1].y + lipY);
        ctx.lineTo(v[2].x + lipX, v[2].y + lipY);
        ctx.lineTo(v[3].x + lipX, v[3].y + lipY);
        ctx.stroke();

        // 岩壁底緣水面接觸環境光遮蔽（AO）暗線
        ctx.strokeStyle = "rgba(15, 23, 42, 0.34)";
        ctx.lineWidth = 2.0;
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(v[0].x + ex, v[0].y + ey);
        ctx.lineTo(v[1].x + ex, v[1].y + ey);
        ctx.lineTo(v[2].x + ex, v[2].y + ey);
        ctx.lineTo(v[3].x + ex, v[3].y + ey);
        ctx.stroke();
      } else {
        // 2.5D 經典單層 3 側面立體斜角岩壁
        ctx.beginPath();
        ctx.moveTo(v[0].x, v[0].y);
        ctx.lineTo(v[1].x, v[1].y);
        ctx.lineTo(v[1].x + ex, v[1].y + ey);
        ctx.lineTo(v[0].x + ex, v[0].y + ey);
        ctx.closePath();
        ctx.fillStyle = pal.sideRightDeep;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(v[1].x, v[1].y);
        ctx.lineTo(v[2].x, v[2].y);
        ctx.lineTo(v[2].x + ex, v[2].y + ey);
        ctx.lineTo(v[1].x + ex, v[1].y + ey);
        ctx.closePath();
        ctx.fillStyle = pal.sideRight;
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(v[2].x, v[2].y);
        ctx.lineTo(v[3].x, v[3].y);
        ctx.lineTo(v[3].x + ex, v[3].y + ey);
        ctx.lineTo(v[2].x + ex, v[2].y + ey);
        ctx.closePath();
        ctx.fillStyle = pal.sideLeft;
        ctx.fill();
      }

      // 側面轉角細緻折線
      ctx.strokeStyle = "rgba(15, 23, 42, 0.16)";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(v[1].x, v[1].y);
      ctx.lineTo(v[1].x + ex, v[1].y + ey);
      ctx.moveTo(v[2].x, v[2].y);
      ctx.lineTo(v[2].x + ex, v[2].y + ey);
      ctx.stroke();
    }

    // 頂面主色
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(v[i].x, v[i].y);
    ctx.closePath();
    ctx.fillStyle = (h % 5 === 0) ? pal.topAlt : pal.top;
    ctx.fill();

    // 左上方向性日光微暖漸層面（2.5D/3D）
    if (ey > 0) {
      ctx.beginPath();
      ctx.moveTo(v[3].x, v[3].y);
      ctx.lineTo(v[4].x, v[4].y);
      ctx.lineTo(v[5].x, v[5].y);
      ctx.lineTo(v[0].x, v[0].y);
      ctx.closePath();
      ctx.fillStyle = "rgba(255, 255, 240, 0.09)";
      ctx.fill();

      // 左上明亮斜角高光邊緣
      ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
      ctx.lineWidth = 1.4;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(v[3].x, v[3].y);
      ctx.lineTo(v[4].x, v[4].y);
      ctx.lineTo(v[5].x, v[5].y);
      ctx.lineTo(v[0].x, v[0].y);
      ctx.stroke();
    }

    // 細緻外框
    ctx.strokeStyle = ey > 0 ? pal.stroke : "rgba(15, 23, 42, 0.14)";
    ctx.lineWidth = ey > 0 ? 0.9 : 1.05;
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(v[i].x, v[i].y);
    ctx.closePath();
    ctx.stroke();

    // 地貌低多邊形微縮裝飾（無建築時完整呈現）
    if (hasFacility) return;

    if (terrain === "forest") {
      drawPineTree(cx - 11, cy - 2, 0.88, cfg);
      drawPineTree(cx + 10, cy - 1, 0.82, cfg);
      drawPineTree(cx, cy + 7, 1.02, cfg);
    } else if (terrain === "wheat") {
      drawWheatField(cx, cy, h, now, cfg);
    } else if (terrain === "gold_vein") {
      drawGoldCrystals(cx, cy, cfg);
    } else if (terrain === "grass") {
      drawGrassDetails(cx, cy, h);
    }
  }

  function drawGrassDetails(cx, cy, h) {
    // 細緻小草叢 V 葉
    ctx.strokeStyle = "#22a559";
    ctx.lineWidth = 1.2;
    ctx.lineCap = "round";
    const ox = ((h & 7) - 3.5) * 2.2;
    const oy = (((h >> 3) & 7) - 3.5) * 1.8;

    ctx.beginPath();
    ctx.moveTo(cx + ox - 5, cy + oy + 2);
    ctx.lineTo(cx + ox - 7, cy + oy - 2);
    ctx.moveTo(cx + ox - 5, cy + oy + 2);
    ctx.lineTo(cx + ox - 3, cy + oy - 1.5);
    ctx.stroke();

    if ((h % 3) === 0) {
      // 粉彩野花點綴（粉紅 / 奶油黃 / 純白）
      const colors = ["#f9a8d4", "#fef08a", "#ffffff"];
      ctx.fillStyle = colors[h % 3];
      ctx.beginPath();
      ctx.arc(cx - 8 + (h % 5), cy + 5 - (h % 4), 1.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = colors[(h + 1) % 3];
      ctx.beginPath();
      ctx.arc(cx + 9 - (h % 4), cy - 4 + (h % 5), 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPineTree(x, y, sc, cfg) {
    // 傾斜地表方向性投射陰影（在直立變換之前）
    drawCastShadow(x, y + 3.5 * sc, 7.2 * sc, 3.6 * sc, cfg);

    ctx.save();
    ctx.translate(x, y);
    if (cfg && cfg.tiltY !== 1) {
      ctx.scale(1, 1 / cfg.tiltY);
    }

    // 地面投影橢圓
    ctx.fillStyle = "rgba(6, 78, 59, 0.26)";
    ctx.beginPath();
    ctx.ellipse(1.5 * sc, 4.8 * sc, 7.2 * sc, 2.8 * sc, 0, 0, Math.PI * 2);
    ctx.fill();

    // 樹幹（左亮右暗）
    ctx.fillStyle = "#92400e";
    ctx.fillRect(-1.8 * sc, 0.5 * sc, 1.8 * sc, 4.6 * sc);
    ctx.fillStyle = "#5c2608";
    ctx.fillRect(0, 0.5 * sc, 1.8 * sc, 4.6 * sc);

    // 三層堆疊低多邊形松樹冠（左向陽亮面 / 右背光暗面）
    const tiers = [
      { topY: -6.5, baseY: 1.8, halfW: 8.2, left: "#10b981", right: "#047857" },
      { topY: -12.0, baseY: -3.0, halfW: 6.6, left: "#16c784", right: "#059669" },
      { topY: -17.0, baseY: -8.2, halfW: 4.8, left: "#34d399", right: "#0d9466" }
    ];

    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      ctx.fillStyle = t.left;
      ctx.beginPath();
      ctx.moveTo(0, t.topY * sc);
      ctx.lineTo(-t.halfW * sc, t.baseY * sc);
      ctx.lineTo(0, (t.baseY + 0.8) * sc);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = t.right;
      ctx.beginPath();
      ctx.moveTo(0, t.topY * sc);
      ctx.lineTo(t.halfW * sc, t.baseY * sc);
      ctx.lineTo(0, (t.baseY + 0.8) * sc);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawWheatField(cx, cy, h, now, cfg) {
    // 整齊斜向犁溝線條（平貼地表）
    ctx.strokeStyle = "rgba(180, 83, 9, 0.22)";
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    for (let row = -8; row <= 8; row += 5.5) {
      const len = 14 - Math.abs(row) * 0.55;
      ctx.beginPath();
      ctx.moveTo(cx - len, cy + row - 2);
      ctx.lineTo(cx + len, cy + row + 3);
      ctx.stroke();
    }

    // 搖曳金黃麥穗（在 3D 模式下直立挺拔）
    const sway = Math.sin(now * 0.0022 + (h & 15)) * 1.4;
    const invTilt = (cfg && cfg.tiltY) ? (1 / cfg.tiltY) : 1;
    const stalks = [
      [-11, -4], [-3, -8], [7, -5],
      [-9, 6], [1, 2], [10, 6]
    ];
    for (let i = 0; i < stalks.length; i++) {
      const ox = cx + stalks[i][0];
      const oy = cy + stalks[i][1];
      ctx.save();
      ctx.translate(ox, oy + 4);
      if (invTilt !== 1) ctx.scale(1, invTilt);

      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(sway * 0.5, -4, sway, -8);
      ctx.stroke();

      // 麥穗頭
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.ellipse(sway, -8.5, 1.5, 2.6, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawGoldCrystals(cx, cy, cfg) {
    // 傾斜地表方向性投射陰影
    drawCastShadow(cx, cy + 5, 13.5, 6.2, cfg);

    ctx.save();
    ctx.translate(cx, cy);
    if (cfg && cfg.tiltY !== 1) {
      ctx.scale(1, 1 / cfg.tiltY);
    }

    // 地面陰影
    ctx.fillStyle = "rgba(30, 41, 59, 0.22)";
    ctx.beginPath();
    ctx.ellipse(1, 8, 16, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 刻面岩石丘
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(-15, 8);
    ctx.lineTo(-5, -3);
    ctx.lineTo(3, 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#64748b";
    ctx.beginPath();
    ctx.moveTo(-5, -3);
    ctx.lineTo(15, 8);
    ctx.lineTo(2, 8);
    ctx.closePath();
    ctx.fill();

    // 左側小金晶
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.moveTo(-11, -5);
    ctx.lineTo(-14, 6);
    ctx.lineTo(-9, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(-11, -5);
    ctx.lineTo(-6, 5);
    ctx.lineTo(-9, 7);
    ctx.closePath();
    ctx.fill();

    // 中央主金晶柱（多刻面）
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(-6.5, 3);
    ctx.lineTo(-1, 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(-1, 8);
    ctx.lineTo(4.5, 7);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#d97706";
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(7.5, 3);
    ctx.lineTo(4.5, 7);
    ctx.closePath();
    ctx.fill();

    // 右側小金晶
    ctx.fillStyle = "#fde047";
    ctx.beginPath();
    ctx.moveTo(11, -4);
    ctx.lineTo(7, 6);
    ctx.lineTo(11, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#b45309";
    ctx.beginPath();
    ctx.moveTo(11, -4);
    ctx.lineTo(15, 5);
    ctx.lineTo(11, 7);
    ctx.closePath();
    ctx.fill();

    // 銳利 4 芒星高光
    drawSparkleStar(-2, -13, 3.6);
    drawSparkleStar(11, -5, 2.5);
    ctx.restore();
  }

  /* -------------------- 手工低多邊形向量王國建築（全 7 種零 Emoji） -------------------- */
  function drawFacility(cx, cy, tileData, bannerColor, now, cfg) {
    const type = tileData.type;
    const lv = Math.max(1, Number(tileData.lv) || 1);
    const col = bannerColor || "#2563eb";
    const colDark = shadeHex(col, 0.72);
    const colLight = shadeHex(col, 1.15);

    // 在傾斜六角地表投射方向性日光陰影（先於直立變換）
    if (cfg && cfg.castShadow) {
      const shadowSizes = {
        capital: [20, 10],
        wall: [19, 8],
        tower: [13, 9],
        house: [16, 8],
        farm: [14, 7],
        mine: [18, 9],
        barracks: [17, 8.5]
      };
      const sz = shadowSizes[type] || [14, 7];
      drawCastShadow(cx, cy + 8, sz[0], sz[1], cfg);
    }

    ctx.save();
    ctx.translate(cx, cy);
    if (cfg && cfg.tiltY !== 1) {
      ctx.scale(1, 1 / cfg.tiltY);
    }
    cx = 0;
    cy = 0;
    switch (type) {
      case "capital": {
        // 地面接觸陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
        ctx.beginPath();
        ctx.ellipse(cx + 1, cy + 12.5, 21, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // 寬石底座（左向陽 / 右背光）
        ctx.fillStyle = "#f1f5f9";
        ctx.fillRect(cx - 19, cy + 6, 20, 6);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx + 1, cy + 6, 18, 6);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(cx - 19, cy + 11, 38, 1.6);

        // 主城堡白石城牆
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 14, cy - 7, 15, 14);
        ctx.fillStyle = "#dbe3ec";
        ctx.fillRect(cx + 1, cy - 7, 13, 14);

        // 左右角塔
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 20, cy - 13, 5, 21);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(cx - 15, cy - 13, 4, 21);

        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(cx + 11, cy - 13, 4.5, 21);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx + 15.5, cy - 13, 4.5, 21);

        // 角塔城垛
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 20.5, cy - 16, 3.5, 3);
        ctx.fillRect(cx - 14.5, cy - 16, 3.5, 3);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(cx + 11, cy - 16, 3.5, 3);
        ctx.fillRect(cx + 17, cy - 16, 3.5, 3);

        // 牆身細石縫與箭孔
        ctx.fillStyle = "#334155";
        ctx.fillRect(cx - 16.5, cy - 7, 2, 4.5);
        ctx.fillRect(cx + 14.5, cy - 7, 2, 4.5);

        // 中央主樓塔身
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 9, cy - 16, 9, 10);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx, cy - 16, 9, 10);

        // 中央尖錐王國色屋頂（左亮右暗）
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx - 11, cy - 15);
        ctx.lineTo(cx, cy - 15);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = colDark;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx + 11, cy - 15);
        ctx.lineTo(cx, cy - 15);
        ctx.closePath();
        ctx.fill();

        // 拱形木鐵城門
        ctx.fillStyle = "#94a3b8";
        ctx.beginPath();
        ctx.arc(cx, cy + 11, 6.2, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = "#451a03";
        ctx.beginPath();
        ctx.arc(cx, cy + 11, 4.8, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = "#1e293b";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 6.5);
        ctx.lineTo(cx, cy + 11);
        ctx.moveTo(cx - 4.2, cy + 9);
        ctx.lineTo(cx + 4.2, cy + 9);
        ctx.stroke();

        // 向量金色王冠尖飾（無 Emoji）
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.moveTo(cx - 3.5, cy - 16.5);
        ctx.lineTo(cx - 4.2, cy - 20.5);
        ctx.lineTo(cx - 1.5, cy - 18.5);
        ctx.lineTo(cx, cy - 21.5);
        ctx.lineTo(cx + 1.5, cy - 18.5);
        ctx.lineTo(cx + 4.2, cy - 20.5);
        ctx.lineTo(cx + 3.5, cy - 16.5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#a16207";
        ctx.lineWidth = 0.7;
        ctx.stroke();

        // 飄揚燕尾王旗
        const wave = Math.sin(now * 0.005) * 2.2;
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx, cy - 39);
        ctx.stroke();

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 39);
        ctx.lineTo(cx + 13, cy - 36.5 + wave);
        ctx.lineTo(cx + 9.5, cy - 34 + wave * 0.6);
        ctx.lineTo(cx + 13, cy - 31.5 + wave);
        ctx.lineTo(cx, cy - 32);
        ctx.closePath();
        ctx.fill();
        break;
      }

      case "wall": {
        // 地面接觸陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
        ctx.beginPath();
        ctx.ellipse(cx + 1, cy + 10.5, 22, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // 左右傾斜石扶壁
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(cx - 21, cy + 10);
        ctx.lineTo(cx - 17, cy - 4);
        ctx.lineTo(cx - 14, cy - 4);
        ctx.lineTo(cx - 14, cy + 10);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#94a3b8";
        ctx.beginPath();
        ctx.moveTo(cx + 14, cy - 4);
        ctx.lineTo(cx + 17, cy - 4);
        ctx.lineTo(cx + 21, cy + 10);
        ctx.lineTo(cx + 14, cy + 10);
        ctx.closePath();
        ctx.fill();

        // 主白石城牆（左亮右暗）
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(cx - 17, cy - 6, 21, 16);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx + 4, cy - 6, 13, 16);

        // 頂部走道高光
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 17, cy - 7.5, 34, 2);

        // 4 座立體城垛
        for (let i = 0; i < 4; i++) {
          const mx = cx - 17 + i * 9.5;
          ctx.fillStyle = i < 2 ? "#ffffff" : "#f1f5f9";
          ctx.fillRect(mx, cy - 12, 5.5, 5);
          ctx.fillStyle = "#94a3b8";
          ctx.fillRect(mx + 4.2, cy - 12, 1.5, 5);
        }

        // 精緻石磚灰縫
        ctx.strokeStyle = "rgba(100, 116, 139, 0.42)";
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(cx - 17, cy - 1);
        ctx.lineTo(cx + 17, cy - 1);
        ctx.moveTo(cx - 17, cy + 4.5);
        ctx.lineTo(cx + 17, cy + 4.5);
        ctx.moveTo(cx - 8, cy - 6);
        ctx.lineTo(cx - 8, cy - 1);
        ctx.moveTo(cx + 6, cy - 6);
        ctx.lineTo(cx + 6, cy - 1);
        ctx.moveTo(cx - 2, cy - 1);
        ctx.lineTo(cx - 2, cy + 4.5);
        ctx.moveTo(cx + 10, cy - 1);
        ctx.lineTo(cx + 10, cy + 4.5);
        ctx.stroke();
        break;
      }

      case "tower": {
        // 地面接觸陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
        ctx.beginPath();
        ctx.ellipse(cx + 1, cy + 11.5, 13.5, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        // 錐形白石塔身（左亮右暗）
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy + 11);
        ctx.lineTo(cx - 7, cy - 12);
        ctx.lineTo(cx, cy - 12);
        ctx.lineTo(cx, cy + 11);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#cbd5e1";
        ctx.beginPath();
        ctx.moveTo(cx, cy + 11);
        ctx.lineTo(cx, cy - 12);
        ctx.lineTo(cx + 7, cy - 12);
        ctx.lineTo(cx + 10, cy + 11);
        ctx.closePath();
        ctx.fill();

        // 底部石座
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(cx - 10.5, cy + 9, 21, 2.5);

        // 外挑雉堞平台（托架）
        ctx.fillStyle = "#94a3b8";
        for (let bx = -9; bx <= 7; bx += 4) {
          ctx.fillRect(cx + bx, cy - 13, 2, 2.5);
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 10.5, cy - 17.5, 10.5, 5);
        ctx.fillStyle = "#dbe3ec";
        ctx.fillRect(cx, cy - 17.5, 10.5, 5);

        // 錐形王國色尖頂
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx - 9.5, cy - 17.5);
        ctx.lineTo(cx, cy - 17.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = colDark;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx + 9.5, cy - 17.5);
        ctx.lineTo(cx, cy - 17.5);
        ctx.closePath();
        ctx.fill();

        // 塔頂小旗
        const twave = Math.sin(now * 0.0055) * 1.5;
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 28);
        ctx.lineTo(cx, cy - 35);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 35);
        ctx.lineTo(cx + 8, cy - 32.8 + twave);
        ctx.lineTo(cx, cy - 30.5);
        ctx.closePath();
        ctx.fill();

        // 深色射擊孔
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(cx - 1.5, cy - 9, 3, 6.5);
        ctx.fillRect(cx - 1.2, cy + 1, 2.4, 4.5);
        break;
      }

      case "house": {
        // 溫馨 3 棟半木結構村莊小屋群
        const drawCottage = (ox, oy, sc, roofL, roofR, hasChimney) => {
          // 陰影
          ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
          ctx.beginPath();
          ctx.ellipse(ox + 1 * sc, oy + 7.5 * sc, 9.5 * sc, 3.6 * sc, 0, 0, Math.PI * 2);
          ctx.fill();

          // 牆面（左亮奶油白 / 右暖陰影）
          ctx.fillStyle = "#fef9ee";
          ctx.fillRect(ox - 7.5 * sc, oy - 3 * sc, 7.5 * sc, 10 * sc);
          ctx.fillStyle = "#e7dcc8";
          ctx.fillRect(ox, oy - 3 * sc, 7.5 * sc, 10 * sc);

          // 木樑邊框
          ctx.strokeStyle = "#92400e";
          ctx.lineWidth = Math.max(0.8, 1 * sc);
          ctx.strokeRect(ox - 7.5 * sc, oy - 3 * sc, 15 * sc, 10 * sc);

          // 迷你煙囪
          if (hasChimney) {
            ctx.fillStyle = "#9a3412";
            ctx.fillRect(ox + 3.5 * sc, oy - 12 * sc, 3 * sc, 6 * sc);
            ctx.fillStyle = "#7c2d12";
            ctx.fillRect(ox + 3 * sc, oy - 12.6 * sc, 4 * sc, 1.3 * sc);
          }

          // 斜頂陶瓦屋頂（左向陽 / 右暗面）
          ctx.fillStyle = roofL;
          ctx.beginPath();
          ctx.moveTo(ox, oy - 12.5 * sc);
          ctx.lineTo(ox - 9.8 * sc, oy - 2.2 * sc);
          ctx.lineTo(ox, oy - 2.2 * sc);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = roofR;
          ctx.beginPath();
          ctx.moveTo(ox, oy - 12.5 * sc);
          ctx.lineTo(ox + 9.8 * sc, oy - 2.2 * sc);
          ctx.lineTo(ox, oy - 2.2 * sc);
          ctx.closePath();
          ctx.fill();

          // 暖黃微光小窗 + 木門
          ctx.fillStyle = "#fde047";
          ctx.fillRect(ox - 5.2 * sc, oy - 0.5 * sc, 3 * sc, 3 * sc);
          ctx.fillStyle = "#78350f";
          ctx.fillRect(ox + 1.8 * sc, oy + 1.5 * sc, 3.2 * sc, 5.5 * sc);
        };

        drawCottage(cx - 2, cy - 6, 0.72, "#fb923c", "#ea580c", false);
        drawCottage(cx - 10, cy + 4, 0.82, "#f97316", "#c2410c", false);
        drawCottage(cx + 8, cy + 5, 0.96, "#ef4444", "#b91c1c", true);
        break;
      }

      case "farm": {
        // 金黃整齊犁溝田畦
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 2.1;
        ctx.lineCap = "round";
        for (let row = -5; row <= 8; row += 4.5) {
          ctx.beginPath();
          ctx.moveTo(cx - 17, cy + row);
          ctx.lineTo(cx + 1, cy + row + 3);
          ctx.stroke();
        }

        // 迷你木柵欄
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 16, cy - 7);
        ctx.lineTo(cx - 4, cy - 9.5);
        ctx.stroke();
        for (let fx = -15; fx <= -5; fx += 5) {
          ctx.fillStyle = "#78350f";
          ctx.fillRect(cx + fx, cy - 10, 1.5, 4.5);
        }

        // 兩堆金黃乾草垛
        const drawHaystack = (hx, hy, hr) => {
          ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
          ctx.beginPath();
          ctx.ellipse(hx, hy + 1, hr + 1, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#facc15";
          ctx.beginPath();
          ctx.arc(hx, hy, hr, Math.PI, 0);
          ctx.fill();
          ctx.fillStyle = "#ca8a04";
          ctx.beginPath();
          ctx.arc(hx, hy, hr, -Math.PI * 0.5, 0);
          ctx.lineTo(hx, hy);
          ctx.closePath();
          ctx.fill();
        };
        drawHaystack(cx - 11, cy + 9, 4.2);
        drawHaystack(cx - 3, cy + 10.5, 3.4);

        // 白牆紅頂微縮風車
        const wx = cx + 10;
        const wy = cy - 1;
        ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
        ctx.beginPath();
        ctx.ellipse(wx + 0.5, wy + 11, 7.5, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // 塔身（左亮右暗）
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(wx - 5.8, wy + 10.5);
        ctx.lineTo(wx - 3.5, wy - 7);
        ctx.lineTo(wx, wy - 7);
        ctx.lineTo(wx, wy + 10.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#dbe3ec";
        ctx.beginPath();
        ctx.moveTo(wx, wy + 10.5);
        ctx.lineTo(wx, wy - 7);
        ctx.lineTo(wx + 3.5, wy - 7);
        ctx.lineTo(wx + 5.8, wy + 10.5);
        ctx.closePath();
        ctx.fill();

        // 陶紅圓頂
        ctx.fillStyle = "#dc2626";
        ctx.beginPath();
        ctx.arc(wx, wy - 7, 4, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = "#78350f";
        ctx.fillRect(wx - 1.5, wy + 5.5, 3, 5);

        // 4 片木格風車帆葉旋轉
        ctx.save();
        ctx.translate(wx, wy - 5.5);
        ctx.rotate((now * 0.0016) % (Math.PI * 2));
        for (let b = 0; b < 4; b++) {
          ctx.rotate(Math.PI * 0.5);
          ctx.fillStyle = "rgba(254, 249, 195, 0.9)";
          ctx.fillRect(1.5, 0.5, 9.5, 2.8);
          ctx.strokeStyle = "#78350f";
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(11, 0);
          ctx.stroke();
          ctx.strokeStyle = "rgba(120, 53, 15, 0.55)";
          ctx.lineWidth = 0.7;
          ctx.strokeRect(2, 0.5, 9, 2.8);
        }
        ctx.fillStyle = "#78350f";
        ctx.beginPath();
        ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case "mine": {
        // 地面陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
        ctx.beginPath();
        ctx.ellipse(cx + 1, cy + 11, 19, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // 後層次岩峰
        ctx.fillStyle = "#cbd5e1";
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy + 9);
        ctx.lineTo(cx + 7, cy - 11);
        ctx.lineTo(cx + 17, cy + 9);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#64748b";
        ctx.beginPath();
        ctx.moveTo(cx + 7, cy - 11);
        ctx.lineTo(cx + 17, cy + 9);
        ctx.lineTo(cx + 8, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 主低多邊形岩峰
        ctx.fillStyle = "#94a3b8";
        ctx.beginPath();
        ctx.moveTo(cx - 18, cy + 10);
        ctx.lineTo(cx - 4, cy - 14);
        ctx.lineTo(cx + 9, cy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#475569";
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 14);
        ctx.lineTo(cx + 9, cy + 10);
        ctx.lineTo(cx - 1, cy + 10);
        ctx.closePath();
        ctx.fill();

        // 坑道深色洞口 + 木質支架
        ctx.fillStyle = "#0f172a";
        ctx.beginPath();
        ctx.arc(cx - 4, cy + 10, 5.8, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = "#92400e";
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy + 10);
        ctx.lineTo(cx - 10, cy + 2);
        ctx.lineTo(cx + 2, cy + 2);
        ctx.lineTo(cx + 2, cy + 10);
        ctx.stroke();

        // 迷你鐵軌
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 6, cy + 10);
        ctx.lineTo(cx + 12, cy + 12.5);
        ctx.moveTo(cx - 2, cy + 9);
        ctx.lineTo(cx + 15, cy + 11.2);
        ctx.stroke();

        // 滿載閃亮金塊的木礦車
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.moveTo(cx + 5, cy + 5.5);
        ctx.lineTo(cx + 8.5, cy + 1);
        ctx.lineTo(cx + 12, cy + 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#f59e0b";
        ctx.beginPath();
        ctx.moveTo(cx + 9, cy + 5.5);
        ctx.lineTo(cx + 12.5, cy + 2);
        ctx.lineTo(cx + 15, cy + 5.5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#78350f";
        ctx.beginPath();
        ctx.moveTo(cx + 4.5, cy + 5.5);
        ctx.lineTo(cx + 15.5, cy + 5.5);
        ctx.lineTo(cx + 14.2, cy + 10);
        ctx.lineTo(cx + 5.8, cy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.arc(cx + 7.2, cy + 10.6, 1.5, 0, Math.PI * 2);
        ctx.arc(cx + 12.8, cy + 10.6, 1.5, 0, Math.PI * 2);
        ctx.fill();

        drawSparkleStar(cx + 9, cy + 1, 2.2);
        break;
      }

      case "barracks": {
        // 地面接觸陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.2)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 10.5, 19, 6.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // 條紋戰地主帳（白帆布與王國色相間）
        // 左側向陽白底
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 14);
        ctx.lineTo(cx - 17, cy + 9);
        ctx.lineTo(cx - 2, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 右側背光微暗白底
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 14);
        ctx.lineTo(cx + 13, cy + 9);
        ctx.lineTo(cx - 2, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 王國色條紋（左亮 / 右暗）
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 14);
        ctx.lineTo(cx - 11.5, cy + 9);
        ctx.lineTo(cx - 5.5, cy + 9);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = colDark;
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 14);
        ctx.lineTo(cx + 1.5, cy + 9);
        ctx.lineTo(cx + 7.5, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 帳篷屋簷壓條
        ctx.strokeStyle = colLight;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx - 17, cy + 9);
        ctx.lineTo(cx - 2, cy - 14);
        ctx.lineTo(cx + 13, cy + 9);
        ctx.stroke();

        // 深色帳門入口
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 2);
        ctx.lineTo(cx - 6, cy + 9);
        ctx.lineTo(cx + 2, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 帳頂旗桿與飄揚三角旗（無 Emoji）
        const bwave = Math.sin(now * 0.0055) * 1.8;
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 14);
        ctx.lineTo(cx - 2, cy - 23);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 23);
        ctx.lineTo(cx + 8, cy - 20.5 + bwave);
        ctx.lineTo(cx - 2, cy - 18);
        ctx.closePath();
        ctx.fill();

        // 帳外右側交叉銀矛與盾牌架
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.4;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx + 12, cy + 9.5);
        ctx.lineTo(cx + 18, cy - 3);
        ctx.moveTo(cx + 18, cy + 9.5);
        ctx.lineTo(cx + 12, cy - 3);
        ctx.stroke();

        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx + 15, cy + 1.5);
        ctx.lineTo(cx + 18.2, cy + 3);
        ctx.lineTo(cx + 17.5, cy + 7.2);
        ctx.lineTo(cx + 15, cy + 9.2);
        ctx.lineTo(cx + 12.5, cy + 7.2);
        ctx.lineTo(cx + 11.8, cy + 3);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = 0.9;
        ctx.stroke();
        break;
      }

      default: {
        // 簡潔低多邊形石碑回退
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(cx - 6, cy - 8, 12, 16);
        ctx.fillStyle = col;
        ctx.fillRect(cx - 6, cy - 10, 12, 3);
        break;
      }
    }

    // 精巧等級星徽膠囊（建築正下方）
    const stars = "★".repeat(Math.min(3, lv));
    const pillW = 10 + Math.min(3, lv) * 7.5;
    const pillY = cy + 13.5;
    drawRoundedRect(cx - pillW * 0.5, pillY, pillW, 11.5, 5.75);
    ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(253, 224, 71, 0.35)";
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.font = "bold 8.5px sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stars, cx, pillY + 6.2);

    ctx.restore();
  }

  /* -------------------- 攻城血條與斷垣殘壁 -------------------- */
  function drawBrokenTile(cx, cy, cfg) {
    drawCastShadow(cx, cy + 5, 13, 5.5, cfg);
    ctx.save();
    ctx.translate(cx, cy);
    if (cfg && cfg.tiltY !== 1) {
      ctx.scale(1, 1 / cfg.tiltY);
    }

    ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
    ctx.beginPath();
    ctx.ellipse(0, 7.5, 15, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 廢墟碎石堆
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(-12, 7);
    ctx.lineTo(-6, -3);
    ctx.lineTo(2, 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.beginPath();
    ctx.moveTo(1, 7);
    ctx.lineTo(8, -1);
    ctx.lineTo(14, 7);
    ctx.closePath();
    ctx.fill();

    // 向量佔領紅旗
    ctx.strokeStyle = "#475569";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-1, 5);
    ctx.lineTo(-1, -14);
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(-1, -14);
    ctx.lineTo(10, -10.5);
    ctx.lineTo(-1, -7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawHpBar(cx, cy, hp, maxHp, isShielded = false, cfg = null) {
    ctx.save();
    ctx.translate(cx, cy);
    if (cfg && cfg.tiltY !== 1) {
      ctx.scale(1, 1 / cfg.tiltY);
    }
    const w = 38;
    const h = 6;
    const x = -w * 0.5;
    const y = -28;
    const ratio = Math.max(0, Math.min(1, maxHp > 0 ? hp / maxHp : 0));

    ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
    drawRoundedRect(x - 1, y - 1, w + 2, h + 2, 3);
    ctx.fill();

    ctx.fillStyle = isShielded
      ? "#06b6d4"
      : (ratio > 0.55 ? "#22c55e" : ratio > 0.25 ? "#f59e0b" : "#ef4444");
    if (ratio > 0) {
      drawRoundedRect(x, y, Math.max(3, w * ratio), h, 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /* -------------------- 精緻低多邊形士兵小隊繪製 -------------------- */
  const SQUAD_FORMATIONS = {
    3: [
      { x: 0, y: -5 },
      { x: -9.5, y: 4 },
      { x: 9.5, y: 4 }
    ],
    4: [
      { x: -6.5, y: -5 },
      { x: 6.5, y: -5 },
      { x: -9.5, y: 5 },
      { x: 9.5, y: 5 }
    ],
    5: [
      { x: 0, y: -7 },
      { x: -10.5, y: -1 },
      { x: 10.5, y: -1 },
      { x: -6.5, y: 7 },
      { x: 6.5, y: 7 }
    ]
  };

  function drawSoldierSquad(cx, cy, count, bannerColor, isEnemy, state, now, cfg) {
    if (!count || count <= 0) return;

    const squadSize = count >= 26 ? 5 : count >= 11 ? 4 : 3;
    const formation = SQUAD_FORMATIONS[squadSize];
    const dir = isEnemy ? -1 : 1;
    const isCombat = state === "clashing" || state === "sieging";
    const colDark = shadeHex(bannerColor || "#2563eb", 0.72);
    const invTilt = (cfg && cfg.tiltY) ? (1 / cfg.tiltY) : 1;

    ctx.save();
    for (let i = 0; i < formation.length; i++) {
      const off = formation[i];
      let dx = 0;
      let dy = 0;
      if (state === "marching") {
        dy = -Math.abs(Math.sin(now * 0.012 + i)) * 4;
      } else if (isCombat) {
        dx = Math.sin(now * 0.018 + i) * 4 * dir;
      }

      const gx = cx + off.x + dx;
      const gy = cy + off.y;

      // 傾斜地表接觸陰影
      if (cfg && cfg.castShadow) {
        drawCastShadow(gx, gy + 4, 4.4, 2.2, cfg);
      }

      ctx.save();
      ctx.translate(gx, gy);
      if (invTilt !== 1) ctx.scale(1, invTilt);

      const wx = 0;
      const wy = dy;
      const groundY = 5.2;

      // 地面接觸陰影
      ctx.fillStyle = "rgba(15, 23, 42, 0.3)";
      ctx.beginPath();
      ctx.ellipse(wx, groundY, 4.5, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // 斜舉銀色長矛 + 矛尖
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(wx + 2.2 * dir, wy + 3.2);
      ctx.lineTo(wx + 6.8 * dir, wy - 11.2);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(wx + 7.5 * dir, wy - 13);
      ctx.lineTo(wx + 5.5 * dir, wy - 9.8);
      ctx.lineTo(wx + 7.8 * dir, wy - 9.2);
      ctx.closePath();
      ctx.fill();

      // 騎士披風與雙色戰袍
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 5.4);
      ctx.lineTo(wx - 4.5, wy + 4.4);
      ctx.lineTo(wx, wy + 4.4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = colDark;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 5.4);
      ctx.lineTo(wx + 4.5, wy + 4.4);
      ctx.lineTo(wx, wy + 4.4);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "rgba(15, 23, 42, 0.65)";
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 5.4);
      ctx.lineTo(wx - 4.5, wy + 4.4);
      ctx.lineTo(wx + 4.5, wy + 4.4);
      ctx.closePath();
      ctx.stroke();

      // 鳶形騎士盾（銀框 + 王國色盾徽）
      const sx = wx - 3.6 * dir;
      const sy = wy + 0.6;
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 3.4);
      ctx.lineTo(sx + 2.6, sy - 2.2);
      ctx.lineTo(sx + 2.1, sy + 1.6);
      ctx.lineTo(sx, sy + 3.6);
      ctx.lineTo(sx - 2.1, sy + 1.6);
      ctx.lineTo(sx - 2.6, sy - 2.2);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#f1f5f9";
      ctx.lineWidth = 0.95;
      ctx.stroke();

      // 頭部與金屬圓盔
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(wx, wy - 7.1, 2.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isEnemy ? "#64748b" : "#e2e8f0";
      ctx.beginPath();
      ctx.arc(wx, wy - 7.5, 3.1, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      // 頭盔高光點
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(wx - 1.0, wy - 8.8, 0.9, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(15, 23, 42, 0.65)";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(wx, wy - 7.5, 3.1, Math.PI, 0);
      ctx.stroke();

      ctx.restore();
    }

    // 精巧兵力數字膠囊（⚔ 15 / 🛡 15，直立不壓扁）
    ctx.save();
    ctx.translate(cx, cy);
    if (invTilt !== 1) ctx.scale(1, invTilt);

    const label = (isEnemy ? "🛡 " : "⚔ ") + count;
    ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
    const tw = ctx.measureText(label).width;
    const pw = Math.max(32, tw + 10);
    const ph = 15;
    const badgeY = -23;

    drawRoundedRect(-pw * 0.5, badgeY - ph * 0.5, pw, ph, 7.5);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.fill();
    ctx.strokeStyle = bannerColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, badgeY + 0.5);
    ctx.restore();

    ctx.restore();
  }

  /* -------------------- 特效系統 (requestAnimationFrame) -------------------- */
  function spawnSiegeEffect(type, fromQ, fromR, toQ, toR, text) {
    const from = hexToPixel(fromQ, fromR);
    const to = hexToPixel(toQ, toR);
    const durations = {
      arrow: 420,
      strike: 620,
      float: 1150,
      reinforce: 850,
      clash: 500
    };
    effects.push({
      type,
      from,
      to,
      text: text || "",
      start: performance.now(),
      duration: durations[type] || 700
    });
    ensureAnimLoop();
  }

  function drawEffects(now, cfg) {
    if (effects.length === 0) return;
    const alive = [];
    const invTilt = (cfg && cfg.tiltY) ? (1 / cfg.tiltY) : 1;

    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      const t = (now - ef.start) / ef.duration;
      if (t >= 1) continue;
      alive.push(ef);

      ctx.save();
      if (ef.type === "arrow") {
        const px = ef.from.x + (ef.to.x - ef.from.x) * t;
        const arc = Math.sin(t * Math.PI) * 34 * invTilt;
        const py = ef.from.y + (ef.to.y - ef.from.y) * t - arc;
        const prevT = Math.max(0, t - 0.12);
        const bx = ef.from.x + (ef.to.x - ef.from.x) * prevT;
        const by = ef.from.y + (ef.to.y - ef.from.y) * prevT - Math.sin(prevT * Math.PI) * 34 * invTilt;

        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (ef.type === "strike") {
        // 答題天降重擊閃電 + 衝擊波
        if (t < 0.45) {
          const alpha = 1 - t / 0.45;
          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          ctx.lineWidth = 6 * (1 - t);
          ctx.beginPath();
          ctx.moveTo(ef.to.x - 10, ef.to.y - 160 * invTilt);
          ctx.lineTo(ef.to.x + 8, ef.to.y - 95 * invTilt);
          ctx.lineTo(ef.to.x - 6, ef.to.y - 45 * invTilt);
          ctx.lineTo(ef.to.x, ef.to.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        // 擴散光環（平貼地面）
        const ringR = 10 + t * 48;
        ctx.strokeStyle = `rgba(249, 115, 22, ${1 - t})`;
        ctx.lineWidth = 4 * (1 - t);
        ctx.beginPath();
        ctx.arc(ef.to.x, ef.to.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.type === "reinforce") {
        // 增援光柱（直立）
        ctx.translate(ef.to.x, ef.to.y);
        if (invTilt !== 1) ctx.scale(1, invTilt);

        const alpha = Math.sin(t * Math.PI);
        const grad = ctx.createLinearGradient(0, -90, 0, 10);
        grad.addColorStop(0, "rgba(56, 189, 248, 0)");
        grad.addColorStop(1, `rgba(16, 185, 129, ${alpha * 0.7})`);
        ctx.fillStyle = grad;
        ctx.fillRect(-14, -90, 28, 100);

        if (ef.text) {
          ctx.globalAlpha = Math.min(1, (1 - t) * 1.5);
          ctx.font = "bold 15px sans-serif";
          ctx.textAlign = "center";
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
          ctx.strokeText(ef.text, 0, -14 - t * 34);
          ctx.fillStyle = "#6ee7b7";
          ctx.fillText(ef.text, 0, -14 - t * 34);
        }
      } else if (ef.type === "clash") {
        // 軍隊交鋒金白火花與快閃衝擊環（直立、零 shadowBlur）
        const mx = (ef.from.x + ef.to.x) * 0.5;
        const my = (ef.from.y + ef.to.y) * 0.5;
        ctx.translate(mx, my);
        if (invTilt !== 1) ctx.scale(1, invTilt);
        const fade = 1 - t;

        const ringR = 5 + t * 24;
        ctx.strokeStyle = `rgba(254, 240, 138, ${fade * 0.9})`;
        ctx.lineWidth = 2.8 * fade;
        ctx.beginPath();
        ctx.arc(0, 0, ringR, 0, Math.PI * 2);
        ctx.stroke();

        if (t < 0.55) {
          const cf = 1 - t / 0.55;
          const len = 7 + t * 12;
          ctx.lineCap = "round";
          ctx.strokeStyle = `rgba(255, 255, 255, ${cf})`;
          ctx.lineWidth = 2.4 * cf;
          ctx.beginPath();
          ctx.moveTo(-len, -len);
          ctx.lineTo(len, len);
          ctx.moveTo(len, -len);
          ctx.lineTo(-len, len);
          ctx.stroke();
        }

        const rInner = 4 + t * 12;
        const rOuter = 11 + t * 26;
        ctx.lineCap = "round";
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI) / 3 + 0.35;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const x0 = ca * rInner;
          const y0 = sa * rInner;
          const x1 = ca * rOuter;
          const y1 = sa * rOuter;

          ctx.strokeStyle = `rgba(250, 204, 21, ${fade})`;
          ctx.lineWidth = 2.8 * fade;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${fade})`;
          ctx.lineWidth = 1.3 * fade;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(ca * (rInner + (rOuter - rInner) * 0.65), sa * (rInner + (rOuter - rInner) * 0.65));
          ctx.stroke();
        }
      } else if (ef.type === "float") {
        ctx.translate(ef.to.x, ef.to.y);
        if (invTilt !== 1) ctx.scale(1, invTilt);
        const yOff = -16 - t * 42;
        ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
        ctx.font = "bold 16px sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
        ctx.strokeText(ef.text, 0, yOff);
        ctx.fillStyle = ef.text.startsWith("-") ? "#fca5a5" : "#fde047";
        ctx.fillText(ef.text, 0, yOff);
      }
      ctx.restore();
    }

    effects = alive;
  }

  function ensureAnimLoop() {
    if (animLoopRunning) return;
    animLoopRunning = true;
    const tick = (now) => {
      rafId = 0;
      const modalOpen = !!(App.$("#modal") && App.$("#modal").classList.contains("show"));
      const siegePaused = !!(App.state.siege && App.state.siege.pausedForQuiz);
      const needsAnim = effects.length > 0 || (App.state.siege && !siegePaused && !modalOpen);
      if (!needsAnim) {
        animLoopRunning = false;
        return;
      }

      // 節流至 ~15fps（每 66ms 一幀），攻城動畫流暢且 CPU 負擔極低
      if (now - lastAnimDraw >= 66) {
        lastAnimDraw = now;
        renderMap();
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  /* -------------------- 主渲染迴圈 -------------------- */
  function renderMap() {
    if (!ctx || !canvas) return;
    const now = performance.now();
    const { w, h, dpr, x: camX, y: camY, zoom } = App.view;
    const cfg = getModeCfg();
    const invTilt = 1 / cfg.tiltY;
    const s = App.CONFIG.HEX_SIZE;
    const R = App.CONFIG.WORLD_RADIUS;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 轉換至世界座標（依 2D / 2.5D / 3D 模式套用傾角投影）
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(zoom, zoom * cfg.tiltY);
    ctx.translate(-camX, -camY);

    // 計算可見世界邊界（視錐剔除，Y 軸考量 tiltY 與岩壁高度避免提早裁切）
    const pad = s * 2.5;
    const padY = s * 3.0 + cfg.extrudeY;
    const minX = camX - (w * 0.5) / zoom - pad;
    const maxX = camX + (w * 0.5) / zoom + pad;
    const minY = camY - (h * 0.5) / (zoom * cfg.tiltY) - padY;
    const maxY = camY + (h * 0.5) / (zoom * cfg.tiltY) + padY;

    drawOceanBackground(minX, maxX, minY, maxY, now, cfg);

    const rMin = Math.max(-R - 2, Math.floor(minY / (s * 1.5)) - 1);
    const rMax = Math.min(R + 2, Math.ceil(maxY / (s * 1.5)) + 1);

    const myId = App.state.playerId;
    const siege = App.state.siege;
    const siegeTargetOwner = siege ? (siege.defenderId || siege.targetAccountId || siege.targetId) : null;
    const tileOwner = App.tileOwnerIndex;
    const kingdoms = App.worldKingdoms;

    // 建立可擴張邊界集合（非攻城模式下）
    let expandableSet = null;
    if (!siege && myId && kingdoms[myId] && kingdoms[myId].tiles) {
      expandableSet = new Set();
      const myTiles = kingdoms[myId].tiles;
      for (const tk in myTiles) {
        if (!Object.prototype.hasOwnProperty.call(myTiles, tk)) continue;
        const { q, r } = App.parseTileKey(tk);
        for (let d = 0; d < 6; d++) {
          const nq = q + App.EDGE_DIRS[d][0];
          const nr = r + App.EDGE_DIRS[d][1];
          const nk = App.tileKey(nq, nr);
          if (!tileOwner[nk] && getCachedTerrain(nq, nr) !== "water") {
            expandableSet.add(nk);
          }
        }
      }
    }

    // 暫存需要最後繪製的頂層標記（首都標籤、施工倒數、攻城血條）
    const capitalLabels = [];
    const busyLabels = [];
    const siegeOverlays = [];
    let selectedTowerPos = null;

    // 1. 由後往前逐列繪製 3D 六角格與建築
    for (let r = rMin; r <= rMax; r++) {
      const qCenterLeft = minX / (s * SQRT3) - r * 0.5;
      const qCenterRight = maxX / (s * SQRT3) - r * 0.5;
      const qMin = Math.max(-R - 2, Math.floor(qCenterLeft) - 1);
      const qMax = Math.min(R + 2, Math.ceil(qCenterRight) + 1);

      for (let q = qMin; q <= qMax; q++) {
        if (App.hexDistance(q, r, 0, 0) > R + 2) continue;

        const pos = hexToPixel(q, r);
        const key = App.tileKey(q, r);
        const terrain = getCachedTerrain(q, r);
        const h32 = App.hash32(q, r);

        if (terrain === "water") {
          drawWaterTile(pos.x, pos.y, s, h32, getWaterCoastMask(q, r), now, cfg);
          continue;
        }

        const ownerId = tileOwner[key] || null;
        const ownerKingdom = ownerId ? kingdoms[ownerId] : null;
        const tileData = (ownerKingdom && ownerKingdom.tiles) ? ownerKingdom.tiles[key] : null;
        const hasFacility = !!(tileData && tileData.type);

        // 繪製 3D 陸地稜柱
        drawLandPrism(pos.x, pos.y, s, terrain, h32, hasFacility, now, cfg);

        // 王國領地染色與外框邊界
        if (ownerId && ownerKingdom) {
          const bannerCol = ownerKingdom.banner_color || "#2563eb";
          const isMine = ownerId === myId;
          const isSiegeTarget = siege && ownerId === siegeTargetOwner;

          traceHex(pos.x, pos.y, s - 1);
          ctx.fillStyle = hexToRgba(bannerCol, isMine ? 0.18 : 0.15);
          ctx.fill();

          // 若正在攻城，非目標王國略為壓暗
          if (siege && !isSiegeTarget) {
            ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
            ctx.fill();
          }

          // 繪製與其他格不共享的王國邊界線（無 shadowBlur，改用雙層極速描邊）
          const br = s - 1.5;
          ctx.lineCap = "round";
          for (let d = 0; d < 6; d++) {
            const nq = q + App.EDGE_DIRS[d][0];
            const nr = r + App.EDGE_DIRS[d][1];
            const nOwner = tileOwner[App.tileKey(nq, nr)];
            if (nOwner !== ownerId) {
              const v1 = HEX_CORNERS[d];
              const v2 = HEX_CORNERS[(d + 1) % 6];
              ctx.beginPath();
              ctx.moveTo(pos.x + v1.x * br, pos.y + v1.y * br);
              ctx.lineTo(pos.x + v2.x * br, pos.y + v2.y * br);
              if (isMine) {
                ctx.strokeStyle = "rgba(16, 185, 129, 0.32)";
                ctx.lineWidth = 7.2;
                ctx.stroke();
              }
              ctx.strokeStyle = bannerCol;
              ctx.lineWidth = isMine ? 3.8 : 3.0;
              ctx.stroke();
            }
          }

          // 建築或廢墟繪製
          if (hasFacility) {
            const isBroken = !!(
              isSiegeTarget &&
              ((siege.brokenTiles && siege.brokenTiles[key]) ||
                (siege.tileHp && typeof siege.tileHp[key] === "number" && siege.tileHp[key] <= 0))
            );

            if (isBroken) {
              drawBrokenTile(pos.x, pos.y, cfg);
            } else {
              drawFacility(pos.x, pos.y, tileData, bannerCol, now, cfg);
            }

            if (tileData.type === "capital") {
              capitalLabels.push({
                x: pos.x,
                y: pos.y,
                yOff: -46,
                name: ownerKingdom.kingdom_name || ownerKingdom.name || "未命名王國",
                color: bannerCol,
                isMine,
                isAlly: App.isAlly(ownerId)
              });
            }

            if (
              tileData.type === "tower" &&
              App.state.selected &&
              App.state.selected.q === q &&
              App.state.selected.r === r
            ) {
              selectedTowerPos = { x: pos.x, y: pos.y };
            }

            if (isSiegeTarget && !isBroken) {
              const facMeta = App.FACILITIES[tileData.type];
              const lv = Math.max(1, Number(tileData.lv) || 1);
              const maxHp = (siege.tileMaxHp && siege.tileMaxHp[key]) || (facMeta && facMeta.hp ? facMeta.hp[lv] : 100);
              const curHp = (siege.tileHp && typeof siege.tileHp[key] === "number") ? siege.tileHp[key] : maxHp;
              const isShielded = !!(siege.shieldActive && siege.shieldActive[key]);
              siegeOverlays.push({
                key,
                x: pos.x,
                y: pos.y,
                hp: curHp,
                maxHp,
                isTarget: siege.targetKey === key,
                isShielded
              });
            }
          }

          // 己方施工倒數氣泡
          if (isMine && !siege && tileData && App.getTileBusyRemaining) {
            const remSec = App.getTileBusyRemaining(tileData);
            if (remSec > 0) {
              busyLabels.push({
                x: pos.x,
                y: pos.y,
                yOff: tileData.type === "capital" ? -66 : -28,
                text: `⏱ ${App.formatDuration(remSec)}`
              });
            }
          }
        } else {
          // 中立格在攻城模式下略微壓暗
          if (siege) {
            traceHex(pos.x, pos.y, s - 1);
            ctx.fillStyle = "rgba(15, 23, 42, 0.3)";
            ctx.fill();
          }

          // 可擴張邊界虛線提示
          if (expandableSet && expandableSet.has(key)) {
            ctx.save();
            traceHex(pos.x, pos.y, s - 4);
            ctx.setLineDash([5, 4]);
            ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.strokeStyle = "rgba(16, 185, 129, 0.72)";
            ctx.lineDashOffset = 4.5;
            ctx.stroke();
            ctx.restore();
          }
        }

        // Hover 高亮
        if (App.state.hovered && App.state.hovered.q === q && App.state.hovered.r === r) {
          traceHex(pos.x, pos.y, s - 1.5);
          ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }

        // Selected 高亮
        if (App.state.selected && App.state.selected.q === q && App.state.selected.r === r) {
          traceHex(pos.x, pos.y, s - 1.5);
          ctx.strokeStyle = "#facc15";
          ctx.lineWidth = 3.2;
          ctx.stroke();
        }
      }
    }

    // 2. 選中箭塔時的射程 2 格指示圈
    if (selectedTowerPos) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(selectedTowerPos.x, selectedTowerPos.y, s * SQRT3 * 2.15, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(239, 68, 68, 0.08)";
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // 3. 攻城血條、知識護盾環、脈動目標環、行軍路線與雙方實體部隊
    if (siege) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      for (let i = 0; i < siegeOverlays.length; i++) {
        const ov = siegeOverlays[i];
        drawHpBar(ov.x, ov.y, ov.hp, ov.maxHp, ov.isShielded, cfg);

        if (ov.isShielded) {
          traceHex(ov.x, ov.y, s - 3);
          ctx.fillStyle = "rgba(6, 182, 212, 0.14)";
          ctx.fill();
          ctx.strokeStyle = `rgba(6, 182, 212, ${0.32 + pulse * 0.18})`;
          ctx.lineWidth = 7.5;
          ctx.stroke();
          ctx.strokeStyle = `rgba(6, 182, 212, ${0.8 + pulse * 0.2})`;
          ctx.lineWidth = 3.2;
          ctx.stroke();

          // 精巧向量護盾徽記（直立）
          ctx.save();
          ctx.translate(ov.x, ov.y);
          if (invTilt !== 1) ctx.scale(1, invTilt);
          const sy = -38;
          ctx.fillStyle = "#06b6d4";
          ctx.beginPath();
          ctx.moveTo(0, sy - 6);
          ctx.lineTo(5.2, sy - 3.8);
          ctx.lineTo(4.4, sy + 2.2);
          ctx.lineTo(0, sy + 5.8);
          ctx.lineTo(-4.4, sy + 2.2);
          ctx.lineTo(-5.2, sy - 3.8);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = "#ecfeff";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.restore();
        }

        if (ov.isTarget) {
          ctx.save();
          traceHex(ov.x, ov.y, s - 2 + pulse * 3);
          ctx.strokeStyle = ov.isShielded
            ? `rgba(6, 182, 212, ${0.7 + pulse * 0.3})`
            : `rgba(239, 68, 68, ${0.65 + pulse * 0.35})`;
          ctx.lineWidth = 3.5;
          ctx.stroke();
          ctx.restore();
        }
      }

      const myKingdom = myId ? kingdoms[myId] : null;
      const myBannerColor = (myKingdom && myKingdom.banner_color) || "#2563eb";
      const defKingdom = siegeTargetOwner ? kingdoms[siegeTargetOwner] : null;
      const defBannerColor = (defKingdom && defKingdom.banner_color) || "#ef4444";

      const army = siege.army;
      const enemy = siege.enemyArmy;
      const hasEnemy = !!(enemy && enemy.soldiers > 0);

      let ax = 0;
      let ay = 0;
      if (army) {
        const tArmy = Math.min(1, Math.max(0, (now - (army.moveStart || 0)) / 850));
        const aFrom = hexToPixel(
          typeof army.fromQ === "number" ? army.fromQ : army.q,
          typeof army.fromR === "number" ? army.fromR : army.r
        );
        const aTo = hexToPixel(army.q, army.r);
        ax = aFrom.x + (aTo.x - aFrom.x) * tArmy;
        ay = aFrom.y + (aTo.y - aFrom.y) * tArmy;

        // 繪製戰術行軍虛線路徑與終點準星
        if (Array.isArray(army.path) && army.path.length > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ax, ay);
          let lastPos = null;
          for (let p = 0; p < army.path.length; p++) {
            const step = army.path[p];
            lastPos = hexToPixel(step.q, step.r);
            ctx.lineTo(lastPos.x, lastPos.y);
          }

          const dashOff = -((now * 0.025) % 12);
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.setLineDash([7, 5]);
          ctx.lineDashOffset = dashOff;
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
          ctx.lineWidth = 1.6;
          ctx.stroke();

          if (lastPos) {
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(245, 158, 11, 0.95)";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(lastPos.x, lastPos.y, 9, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(lastPos.x, lastPos.y, 2.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(lastPos.x - 13, lastPos.y);
            ctx.lineTo(lastPos.x - 6, lastPos.y);
            ctx.moveTo(lastPos.x + 6, lastPos.y);
            ctx.lineTo(lastPos.x + 13, lastPos.y);
            ctx.moveTo(lastPos.x, lastPos.y - 13);
            ctx.lineTo(lastPos.x, lastPos.y - 6);
            ctx.moveTo(lastPos.x, lastPos.y + 6);
            ctx.lineTo(lastPos.x, lastPos.y + 13);
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      let ex = 0;
      let ey = 0;
      if (hasEnemy) {
        const tEnemy = Math.min(1, Math.max(0, (now - (enemy.moveStart || 0)) / 850));
        const eFrom = hexToPixel(
          typeof enemy.fromQ === "number" ? enemy.fromQ : enemy.q,
          typeof enemy.fromR === "number" ? enemy.fromR : enemy.r
        );
        const eTo = hexToPixel(enemy.q, enemy.r);
        ex = eFrom.x + (eTo.x - eFrom.x) * tEnemy;
        ey = eFrom.y + (eTo.y - eFrom.y) * tEnemy;
      }

      // 若雙方部隊同格或交鋒中，微調左右站位以便清晰並列
      let drawAx = ax;
      let drawEx = ex;
      if (army && hasEnemy) {
        const dx = ax - ex;
        const dy = ay - ey;
        const sharingOrClashing =
          army.state === "clashing" ||
          (army.q === enemy.q && army.r === enemy.r) ||
          dx * dx + dy * dy < 625;
        if (sharingOrClashing) {
          drawAx -= 15;
          drawEx += 15;
        }
      }

      if (army) {
        drawSoldierSquad(
          drawAx,
          ay,
          Math.max(0, Math.round(siege.soldiersLeft || 0)),
          myBannerColor,
          false,
          army.state,
          now,
          cfg
        );
      }

      if (hasEnemy) {
        drawSoldierSquad(
          drawEx,
          ey,
          Math.round(enemy.soldiers),
          defBannerColor,
          true,
          army && army.state === "clashing" ? "clashing" : "marching",
          now,
          cfg
        );
      }
      // 不在 renderMap() 內重複排程，避免任何重入分裂；由 startSiege / spawnSiegeEffect 啟動單一迴圈
    }

    // 3.5 3D 模式漂浮低多邊形雲層與地面雲影（位於建築之上、文字名牌之下）
    if (cfg.clouds) {
      drawDriftingClouds(minX, maxX, minY, maxY, now, cfg);
    }

    // 4. 王國首都極簡毛玻璃名牌（左側陣營色圓點 + 王國名，直立不壓扁）
    if (zoom >= 0.48) {
      ctx.font = "bold 11.5px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      for (let i = 0; i < capitalLabels.length; i++) {
        const lb = capitalLabels[i];
        ctx.save();
        ctx.translate(lb.x, lb.y);
        if (invTilt !== 1) ctx.scale(1, invTilt);

        const tw = ctx.measureText(lb.name).width;
        const pw = tw + 24;
        const ph = 19;
        const px = -pw * 0.5;
        const py = lb.yOff - ph * 0.5;

        drawRoundedRect(px, py, pw, ph, 9.5);
        ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
        ctx.fill();
        ctx.strokeStyle = lb.isMine
          ? "rgba(250, 204, 21, 0.78)"
          : lb.isAlly
            ? "rgba(56, 189, 248, 0.72)"
            : "rgba(255, 255, 255, 0.2)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // 左側陣營色圓點
        ctx.fillStyle = lb.color;
        ctx.beginPath();
        ctx.arc(px + 9.5, lb.yOff, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.fillStyle = "#f8fafc";
        ctx.textAlign = "left";
        ctx.fillText(lb.name, px + 16.5, lb.yOff + 0.5);
        ctx.restore();
      }
    }

    // 4.5 己方施工倒數精巧琥珀膠囊（直立不壓扁）
    if (zoom >= 0.45 && busyLabels.length > 0) {
      ctx.font = "bold 10.5px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      for (let i = 0; i < busyLabels.length; i++) {
        const bl = busyLabels[i];
        ctx.save();
        ctx.translate(bl.x, bl.y);
        if (invTilt !== 1) ctx.scale(1, invTilt);

        const tw = ctx.measureText(bl.text).width;
        const pw = tw + 14;
        const ph = 18;
        const px = -pw * 0.5;
        const py = bl.yOff - ph * 0.5;

        drawRoundedRect(px, py, pw, ph, 9);
        ctx.fillStyle = "rgba(217, 119, 6, 0.94)";
        ctx.fill();
        ctx.strokeStyle = "rgba(254, 243, 199, 0.95)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.fillText(bl.text, 0, bl.yOff + 0.5);
        ctx.restore();
      }
    }

    // 5. 攻城動畫特效
    drawEffects(now, cfg);

    ctx.restore();
  }

  /* -------------------- 精簡懸停提示框（1–2 短行） -------------------- */
  function updateTooltip(clientX, clientY, q, r) {
    const tip = App.$("#tileTooltip");
    if (!tip) return;
    if (q === null || r === null || App.hexDistance(q, r, 0, 0) > App.CONFIG.WORLD_RADIUS) {
      tip.style.display = "none";
      return;
    }

    const key = App.tileKey(q, r);
    const terrain = getCachedTerrain(q, r);
    const tMeta = App.TERRAINS[terrain] || { name: terrain, icon: "⬡" };
    const ownerId = App.tileOwnerIndex[key];
    const ownerKingdom = ownerId ? App.worldKingdoms[ownerId] : null;
    const tileData = (ownerKingdom && ownerKingdom.tiles) ? ownerKingdom.tiles[key] : null;

    const hasFac = !!(tileData && tileData.type && App.FACILITIES[tileData.type]);
    const facMeta = hasFac ? App.FACILITIES[tileData.type] : null;

    let line1 = hasFac
      ? `<b>${App.esc(facMeta.name)} Lv.${tileData.lv || 1}</b> <small>${App.esc(tMeta.name)}</small>`
      : `<b>${tMeta.icon} ${App.esc(tMeta.name)}</b> <small>(${q},${r})</small>`;

    let line2 = "";
    if (ownerId && ownerKingdom) {
      const kName = App.esc(ownerKingdom.kingdom_name || ownerKingdom.name || "王國");
      const tag = ownerId === App.state.playerId ? "⭐" : App.isAlly(ownerId) ? "🤝" : "🏰";
      line2 = `<div>${tag} ${kName}</div>`;
    } else if (terrain !== "water") {
      const myKingdom = App.state.playerId ? App.worldKingdoms[App.state.playerId] : null;
      let canExpand = false;
      if (myKingdom && myKingdom.tiles) {
        for (let d = 0; d < 6; d++) {
          const nk = App.tileKey(q + App.EDGE_DIRS[d][0], r + App.EDGE_DIRS[d][1]);
          if (myKingdom.tiles[nk]) {
            canExpand = true;
            break;
          }
        }
      }
      if (canExpand) {
        line2 = `<div style="color:#059669;font-weight:700">🚩 可擴張領地</div>`;
      }
    }

    tip.innerHTML = `<div>${line1}</div>${line2}`;
    tip.style.display = "block";
    const pad = 14;
    let left = clientX + pad;
    let top = clientY + pad;
    const rect = tip.getBoundingClientRect();
    if (left + rect.width > window.innerWidth - 8) left = clientX - rect.width - pad;
    if (top + rect.height > window.innerHeight - 8) top = clientY - rect.height - pad;
    tip.style.left = Math.max(8, left) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }

  /* -------------------- 互動事件綁定 -------------------- */
  function bindMapInteractions() {
    if (!canvas) return;

    let dragging = false;
    let moved = false;
    let downX = 0;
    let downY = 0;
    let startCamX = 0;
    let startCamY = 0;

    // 觸控雙指縮放狀態
    let pinchDist = 0;
    let pinchZoom = 1;

    function handleHexClick(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(clientX - rect.left, clientY - rect.top);
      const { q, r } = pixelToHex(world.x, world.y);
      if (App.hexDistance(q, r, 0, 0) > App.CONFIG.WORLD_RADIUS) return;

      if (App.state.siege) {
        if (typeof App.selectSiegeTarget === "function") {
          App.selectSiegeTarget(q, r);
        }
      } else {
        App.state.selected = { q, r };
        if (typeof App.openTileCard === "function") {
          App.openTileCard(q, r);
        }
      }
      renderMap();
    }

    canvas.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      downX = e.clientX;
      downY = e.clientY;
      startCamX = App.view.x;
      startCamY = App.view.y;
    });

    window.addEventListener("mousemove", (e) => {
      if (dragging) {
        const dx = e.clientX - downX;
        const dy = e.clientY - downY;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        const cfg = getModeCfg();
        App.view.x = startCamX - dx / App.view.zoom;
        App.view.y = startCamY - dy / (App.view.zoom * cfg.tiltY);
        const tip = App.$("#tileTooltip");
        if (tip) tip.style.display = "none";
        renderMap();
        return;
      }

      if (e.target !== canvas) return;
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      const { q, r } = pixelToHex(world.x, world.y);
      const prev = App.state.hovered;
      if (!prev || prev.q !== q || prev.r !== r) {
        App.state.hovered = { q, r };
        renderMap();
      }
      updateTooltip(e.clientX, e.clientY, q, r);
    });

    window.addEventListener("mouseup", (e) => {
      if (!dragging) return;
      dragging = false;
      if (!moved && e.target === canvas) {
        handleHexClick(e.clientX, e.clientY);
      }
    });

    canvas.addEventListener("mouseleave", () => {
      App.state.hovered = null;
      const tip = App.$("#tileTooltip");
      if (tip) tip.style.display = "none";
      renderMap();
    });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const before = screenToWorld(mx, my);

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      App.view.zoom = Math.max(
        App.CONFIG.ZOOM_MIN,
        Math.min(App.CONFIG.ZOOM_MAX, App.view.zoom * factor)
      );

      const after = screenToWorld(mx, my);
      App.view.x += before.x - after.x;
      App.view.y += before.y - after.y;
      renderMap();
    }, { passive: false });

    // 觸控拖曳與雙指縮放
    canvas.addEventListener("touchstart", (e) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        dragging = true;
        moved = false;
        downX = t.clientX;
        downY = t.clientY;
        startCamX = App.view.x;
        startCamY = App.view.y;
      } else if (e.touches.length === 2) {
        dragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist = Math.hypot(dx, dy);
        pinchZoom = App.view.zoom;
      }
    }, { passive: true });

    canvas.addEventListener("touchmove", (e) => {
      if (e.touches.length === 1 && dragging) {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - downX;
        const dy = t.clientY - downY;
        if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
        const cfg = getModeCfg();
        App.view.x = startCamX - dx / App.view.zoom;
        App.view.y = startCamY - dy / (App.view.zoom * cfg.tiltY);
        renderMap();
      } else if (e.touches.length === 2 && pinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        App.view.zoom = Math.max(
          App.CONFIG.ZOOM_MIN,
          Math.min(App.CONFIG.ZOOM_MAX, pinchZoom * (dist / pinchDist))
        );
        renderMap();
      }
    }, { passive: false });

    canvas.addEventListener("touchend", (e) => {
      if (dragging && !moved && e.changedTouches.length === 1) {
        const t = e.changedTouches[0];
        handleHexClick(t.clientX, t.clientY);
      }
      if (e.touches.length === 0) {
        dragging = false;
        pinchDist = 0;
      }
    });

    window.addEventListener("resize", resizeMap);
  }

  /* -------------------- 匯出至 App -------------------- */
  App.hexToPixel = hexToPixel;
  App.pixelToHex = pixelToHex;
  App.initMapCanvas = initMapCanvas;
  App.resizeMap = resizeMap;
  App.bindMapInteractions = bindMapInteractions;
  App.renderMap = renderMap;
  App.centerOnTile = centerOnTile;
  App.centerOnHome = centerOnHome;
  App.centerOnKingdom = centerOnKingdom;
  App.spawnSiegeEffect = spawnSiegeEffect;
  App.startSiegeAnim = ensureAnimLoop;
  App.getRenderMode = getRenderMode;
  App.setRenderMode = setRenderMode;
})(window.HexRealm);

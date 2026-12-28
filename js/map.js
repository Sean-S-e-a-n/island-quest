"use strict";

/* ============================================================
   js/map.js — True 2.5D Isometric 3D + Offscreen Sprite Cache Engine
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SQRT3 = Math.sqrt(3);
  const ISO_X = 0.8660254037844386; // cos(30°)
  const ISO_Y = 0.5;                // sin(30°)

  const RENDER_MODE_KEY = "hex_realm_render_mode";
  const TILT_STORAGE_KEY = "hex_realm_tilt_y";
  const MODE_CFG = {
    "2d": {
      tiltY: 1.0,
      extrudeY: 0,
      extrudeX: 0
    },
    "2.5d": {
      tiltY: 0.72,
      extrudeY: 20,
      extrudeX: 2.5
    }
  };

  function loadCustomTilt() {
    try {
      const v = Number(localStorage.getItem(TILT_STORAGE_KEY));
      if (Number.isFinite(v) && v >= 0.5 && v <= 1.0) return v;
    } catch (_) {}
    return 0.72;
  }

  let customTiltY = loadCustomTilt();
  MODE_CFG["2.5d"].tiltY = customTiltY;

  function getTiltY() {
    return renderMode === "2d" ? 1.0 : customTiltY;
  }

  function setTiltY(val) {
    const clamped = Math.max(0.5, Math.min(1.0, Number(val) || 0.72));
    customTiltY = Math.round(clamped * 100) / 100;
    MODE_CFG["2.5d"].tiltY = customTiltY;
    try { localStorage.setItem(TILT_STORAGE_KEY, String(customTiltY)); } catch (_) {}
    if (customTiltY >= 0.99) {
      if (renderMode !== "2d") {
        renderMode = "2d";
        terrainSpriteCache.clear();
        buildingSpriteCache.clear();
        brokenSpriteCache.clear();
        try { localStorage.setItem(RENDER_MODE_KEY, "2d"); } catch (_) {}
      }
    } else if (renderMode !== "2.5d") {
      renderMode = "2.5d";
      terrainSpriteCache.clear();
      buildingSpriteCache.clear();
      brokenSpriteCache.clear();
      try { localStorage.setItem(RENDER_MODE_KEY, "2.5d"); } catch (_) {}
    }
    requestRender();
    return customTiltY;
  }

  function loadRenderMode() {
    try {
      const saved = localStorage.getItem(RENDER_MODE_KEY);
      if (saved === "2d") return "2d";
      if (saved === "2.5d" || saved === "3d") {
        if (saved === "3d") {
          try { localStorage.setItem(RENDER_MODE_KEY, "2.5d"); } catch (_) {}
        }
        return "2.5d";
      }
    } catch (_) {}
    return "2.5d";
  }

  let renderMode = loadRenderMode();

  function getRenderMode() {
    return renderMode;
  }

  function getModeCfg() {
    return MODE_CFG[renderMode] || MODE_CFG["2.5d"];
  }

  function setRenderMode(mode) {
    const normalized = mode === "3d" ? "2.5d" : mode;
    if (!Object.prototype.hasOwnProperty.call(MODE_CFG, normalized)) return renderMode;
    if (renderMode !== normalized) {
      renderMode = normalized;
      terrainSpriteCache.clear();
      buildingSpriteCache.clear();
      brokenSpriteCache.clear();
    }
    try {
      localStorage.setItem(RENDER_MODE_KEY, renderMode);
    } catch (_) {}
    requestRender();
    return renderMode;
  }

  // Pointy-top 六角形單位頂點（角度 -30°, 30°, 90°, 150°, 210°, 270°）
  // 邊 i (v[i] -> v[(i+1)%6]) 精準對應 App.EDGE_DIRS[i]
  const HEX_CORNERS = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    HEX_CORNERS.push({ x: Math.cos(ang), y: Math.sin(ang) });
  }

  // 日光低多邊形色板
  const TERRAIN_PALETTE = {
    grass: {
      top: "#7ae582",
      topAlt: "#6bd975",
      lipLeft: "#48c774",
      lipRight: "#22a559",
      lipDeep: "#15803d",
      rockLeft: "#94a3b8",
      rockRight: "#64748b",
      rockDeep: "#475569",
      stroke: "rgba(21, 128, 61, 0.18)"
    },
    forest: {
      top: "#34c77b",
      topAlt: "#2cb870",
      lipLeft: "#1fa873",
      lipRight: "#0c855d",
      lipDeep: "#065f46",
      rockLeft: "#78889b",
      rockRight: "#526377",
      rockDeep: "#3b4a5c",
      stroke: "rgba(6, 95, 70, 0.20)"
    },
    wheat: {
      top: "#fde047",
      topAlt: "#facc15",
      lipLeft: "#eab308",
      lipRight: "#ca8a04",
      lipDeep: "#a16207",
      rockLeft: "#d97706",
      rockRight: "#b45309",
      rockDeep: "#92400e",
      stroke: "rgba(161, 98, 7, 0.20)"
    },
    gold_vein: {
      top: "#cbd5e1",
      topAlt: "#d8e1eb",
      lipLeft: "#94a3b8",
      lipRight: "#64748b",
      lipDeep: "#475569",
      rockLeft: "#7c8ca1",
      rockRight: "#526175",
      rockDeep: "#334155",
      stroke: "rgba(51, 65, 85, 0.22)"
    },
    water: {
      top: "#38bdf8",
      topAlt: "#2cb3f0",
      shallow: "#67e8f9",
      stroke: "rgba(2, 132, 199, 0.16)"
    }
  };

  // 離屏 Sprite 尺寸設定（2× 超採樣銳利解析度）
  const SPRITE_SCALE = 2;
  const TERRAIN_W = 128;
  const TERRAIN_H = 172;
  const TERRAIN_AX = 64;
  const TERRAIN_AY = 72;

  const BLD_W = 128;
  const BLD_H = 180;
  const BLD_AX = 64;
  const BLD_AY = 122;

  let canvas = null;
  let ctx = null;
  let renderRafId = 0;
  let dirty = false;
  let animRafId = 0;
  let animLoopRunning = false;
  let lastAnimDraw = 0;
  let effects = [];

  const terrainCache = new Map();
  const coastMaskCache = new Map();
  const rgbaCache = new Map();
  const shadeCache = new Map();
  const terrainSpriteCache = new Map();
  const buildingSpriteCache = new Map();
  const brokenSpriteCache = new Map();

  App.view = {
    x: 0,
    y: 0,
    zoom: 1.0,
    w: 800,
    h: 600,
    dpr: 1
  };

  /* -------------------- RAF 合併渲染排程 -------------------- */
  function requestRender() {
    dirty = true;
    if (renderRafId) return;
    renderRafId = requestAnimationFrame(() => {
      renderRafId = 0;
      if (dirty) {
        dirty = false;
        renderMap();
      }
    });
  }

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

  function getPerspK() {
    const cfg = getModeCfg();
    const persp = Math.max(0, (1.0 - cfg.tiltY) * 0.44);
    return persp / Math.max(200, App.view.h * 0.5);
  }

  function worldToScreen(wx, wy) {
    const { w, h, x: camX, y: camY, zoom } = App.view;
    const tiltY = getModeCfg().tiltY;
    const dx = (wx - camX) * zoom;
    const dy = (wy - camY) * zoom * tiltY;
    const k = getPerspK();
    const denom = Math.max(0.45, 1.0 - k * dy);
    const pScale = 1.0 / denom;
    return {
      x: w * 0.5 + dx * pScale,
      y: h * 0.5 + dy * pScale,
      scale: zoom * pScale,
      scaleY: zoom * tiltY * pScale,
      pScale
    };
  }

  function screenToWorld(sx, sy) {
    const { w, h, x: camX, y: camY, zoom } = App.view;
    const tiltY = getModeCfg().tiltY;
    const ux = sx - w * 0.5;
    const uy = sy - h * 0.5;
    const k = getPerspK();
    const dy = uy / Math.max(0.45, 1.0 + k * uy);
    const pScale = 1.0 / Math.max(0.45, 1.0 - k * dy);
    const dx = ux / pScale;
    return {
      x: camX + dx / zoom,
      y: camY + dy / (zoom * tiltY)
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
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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
    requestRender();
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

  /* -------------------- 幾何與通用繪製輔助 -------------------- */
  function createOffscreen(w, h) {
    const c = document.createElement("canvas");
    c.width = w * SPRITE_SCALE;
    c.height = h * SPRITE_SCALE;
    const g = c.getContext("2d");
    g.scale(SPRITE_SCALE, SPRITE_SCALE);
    return { c, g };
  }

  function traceHexOn(g, cx, cy, radius) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const vx = cx + HEX_CORNERS[i].x * radius;
      const vy = cy + HEX_CORNERS[i].y * radius;
      if (i === 0) g.moveTo(vx, vy);
      else g.lineTo(vx, vy);
    }
    g.closePath();
  }

  function traceHex(cx, cy, radius) {
    traceHexOn(ctx, cx, cy, radius);
  }

  function traceHexScreen(wx, wy, radius) {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const p = worldToScreen(wx + HEX_CORNERS[i].x * radius, wy + HEX_CORNERS[i].y * radius);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
  }

  function drawRoundedRectOn(g, x, y, w, h, r) {
    const rr = Math.min(r, w * 0.5, h * 0.5);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr);
    g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rr);
    g.lineTo(x, y + rr);
    g.quadraticCurveTo(x, y, x + rr, y);
    g.closePath();
  }

  function drawRoundedRect(x, y, w, h, r) {
    drawRoundedRectOn(ctx, x, y, w, h, r);
  }

  function drawSparkleStarOn(g, x, y, size) {
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.moveTo(x, y - size);
    g.lineTo(x + size * 0.28, y - size * 0.28);
    g.lineTo(x + size, y);
    g.lineTo(x + size * 0.28, y + size * 0.28);
    g.lineTo(x, y + size);
    g.lineTo(x - size * 0.28, y + size * 0.28);
    g.lineTo(x - size, y);
    g.lineTo(x - size * 0.28, y - size * 0.28);
    g.closePath();
    g.fill();
  }

  /* ============================================================
     True 2.5D Isometric 3D Primitives (用於烘焙離屏建築模型)
     ix = (x - y) * 0.866, iy = (x + y) * 0.5 - z
  ============================================================ */
  function isoPt(cx, cy, x, y, z) {
    return {
      x: cx + (x - y) * ISO_X,
      y: cy + (x + y) * ISO_Y - z
    };
  }

  function fillPoly(g, pts, fill, stroke, lineWidth) {
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.closePath();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = lineWidth || 0.8;
      g.lineJoin = "round";
      g.stroke();
    }
  }

  function isoBox(g, cx, cy, wx, wy, h, colTop, colLeft, colRight, baseZ) {
    const bz = baseZ || 0;
    const tz = bz + h;
    const hx = wx * 0.5;
    const hy = wy * 0.5;

    const nTop = isoPt(cx, cy, -hx, -hy, tz);
    const eTop = isoPt(cx, cy,  hx, -hy, tz);
    const sTop = isoPt(cx, cy,  hx,  hy, tz);
    const wTop = isoPt(cx, cy, -hx,  hy, tz);

    const eBot = isoPt(cx, cy,  hx, -hy, bz);
    const sBot = isoPt(cx, cy,  hx,  hy, bz);
    const wBot = isoPt(cx, cy, -hx,  hy, bz);

    // 左向陽面 (W -> S)
    fillPoly(g, [wTop, sTop, sBot, wBot], colLeft, "rgba(15, 23, 42, 0.14)", 0.75);
    // 右背光面 (S -> E)
    fillPoly(g, [sTop, eTop, eBot, sBot], colRight, "rgba(15, 23, 42, 0.18)", 0.75);
    // 頂部菱形面
    fillPoly(g, [nTop, eTop, sTop, wTop], colTop, "rgba(255, 255, 255, 0.35)", 0.8);

    // 銳利前稜高光
    g.strokeStyle = "rgba(255, 255, 255, 0.32)";
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(wTop.x, wTop.y);
    g.lineTo(sTop.x, sTop.y);
    g.lineTo(eTop.x, eTop.y);
    g.moveTo(sTop.x, sTop.y);
    g.lineTo(sBot.x, sBot.y);
    g.stroke();
  }

  function isoPyramid(g, cx, cy, wx, wy, baseZ, h, colLeft, colRight) {
    const hx = wx * 0.5;
    const hy = wy * 0.5;
    const apex = isoPt(cx, cy, 0, 0, baseZ + h);
    const e = isoPt(cx, cy,  hx, -hy, baseZ);
    const s = isoPt(cx, cy,  hx,  hy, baseZ);
    const w = isoPt(cx, cy, -hx,  hy, baseZ);

    // 左向陽斜面
    fillPoly(g, [apex, w, s], colLeft, "rgba(15, 23, 42, 0.15)", 0.75);
    // 右背光斜面
    fillPoly(g, [apex, s, e], colRight, "rgba(15, 23, 42, 0.20)", 0.75);

    // 中脊高光
    g.strokeStyle = "rgba(255, 255, 255, 0.38)";
    g.lineWidth = 0.85;
    g.beginPath();
    g.moveTo(apex.x, apex.y);
    g.lineTo(s.x, s.y);
    g.stroke();
  }

  function isoGableRoof(g, cx, cy, wx, wy, baseZ, h, colFront, colSlope) {
    const hx = wx * 0.5;
    const hy = wy * 0.5;
    const rBack = isoPt(cx, cy, -hx, 0, baseZ + h);
    const rFront = isoPt(cx, cy, hx, 0, baseZ + h);
    const e = isoPt(cx, cy,  hx, -hy, baseZ);
    const s = isoPt(cx, cy,  hx,  hy, baseZ);
    const w = isoPt(cx, cy, -hx,  hy, baseZ);

    // 左前向陽坡面
    fillPoly(g, [rBack, rFront, s, w], colSlope, "rgba(15, 23, 42, 0.16)", 0.8);
    // 右前山牆三角面
    fillPoly(g, [rFront, e, s], colFront, "rgba(15, 23, 42, 0.18)", 0.8);

    // 屋脊與簷口高光
    g.strokeStyle = "rgba(255, 255, 255, 0.4)";
    g.lineWidth = 0.9;
    g.beginPath();
    g.moveTo(rBack.x, rBack.y);
    g.lineTo(rFront.x, rFront.y);
    g.stroke();
  }

  function drawIsoShadow(g, cx, cy, rx, ry) {
    g.save();
    g.translate(cx + 3, cy + 2);
    g.fillStyle = "rgba(15, 23, 42, 0.22)";
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /* ============================================================
     1. 離屏地形 Sprite 烘焙與快取（3 variants × 5 terrains = 15 張）
  ============================================================ */
  function drawPineTreeSprite(g, x, y, sc, invTilt) {
    g.save();
    g.translate(x, y);
    g.scale(1, invTilt);

    // 柔和地面陰影
    g.fillStyle = "rgba(6, 78, 59, 0.26)";
    g.beginPath();
    g.ellipse(1.5 * sc, 4.2 * sc, 7.2 * sc, 2.8 * sc, 0, 0, Math.PI * 2);
    g.fill();

    // 樹幹
    g.fillStyle = "#92400e";
    g.fillRect(-1.7 * sc, 0.2 * sc, 1.7 * sc, 4.4 * sc);
    g.fillStyle = "#5c2608";
    g.fillRect(0, 0.2 * sc, 1.7 * sc, 4.4 * sc);

    // 三層 3D 等距松樹冠（左亮右暗）
    const tiers = [
      { topY: -6.5, baseY: 1.6, halfW: 8.2, left: "#10b981", right: "#047857" },
      { topY: -12.0, baseY: -3.2, halfW: 6.5, left: "#16c784", right: "#059669" },
      { topY: -17.2, baseY: -8.2, halfW: 4.8, left: "#34d399", right: "#0d9466" }
    ];
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      g.fillStyle = t.left;
      g.beginPath();
      g.moveTo(0, t.topY * sc);
      g.lineTo(-t.halfW * sc, t.baseY * sc);
      g.lineTo(0, (t.baseY + 1.1) * sc);
      g.closePath();
      g.fill();

      g.fillStyle = t.right;
      g.beginPath();
      g.moveTo(0, t.topY * sc);
      g.lineTo(t.halfW * sc, t.baseY * sc);
      g.lineTo(0, (t.baseY + 1.1) * sc);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  function drawWheatSheavesSprite(g, cx, cy, variant, invTilt) {
    // 整齊田畦犁溝
    g.strokeStyle = "rgba(180, 83, 9, 0.24)";
    g.lineWidth = 1.6;
    g.lineCap = "round";
    for (let row = -8; row <= 8; row += 5.5) {
      const len = 14 - Math.abs(row) * 0.55;
      g.beginPath();
      g.moveTo(cx - len, cy + row - 2);
      g.lineTo(cx + len, cy + row + 3);
      g.stroke();
    }

    // 金黃麥束
    const offsets = [
      [[-11, -3], [0, -7], [10, -3], [-8, 6], [4, 5]],
      [[-10, -5], [2, -6], [11, -1], [-5, 5], [7, 7]],
      [[-12, -1], [-1, -8], [9, -5], [-7, 7], [5, 4]]
    ][variant % 3];

    for (let i = 0; i < offsets.length; i++) {
      const ox = cx + offsets[i][0];
      const oy = cy + offsets[i][1];
      g.save();
      g.translate(ox, oy + 3);
      g.scale(1, invTilt);

      // 三株成束金黃麥稈
      g.strokeStyle = "#b45309";
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(-2.5, -7.5);
      g.moveTo(0, 0); g.lineTo(0.2, -9.2);
      g.moveTo(0, 0); g.lineTo(2.6, -7.2);
      g.stroke();

      g.fillStyle = "#f59e0b";
      g.beginPath();
      g.ellipse(-2.6, -8.2, 1.3, 2.3, -0.25, 0, Math.PI * 2);
      g.ellipse(0.2, -9.8, 1.4, 2.5, 0, 0, Math.PI * 2);
      g.ellipse(2.7, -7.8, 1.3, 2.3, 0.25, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = "#fef08a";
      g.beginPath();
      g.arc(0, -10.2, 0.9, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  function drawGoldCrystalSprite(g, cx, cy, variant, invTilt) {
    const flip = variant === 1 ? -1 : 1;
    g.save();
    g.translate(cx, cy + 2);
    g.scale(flip, invTilt);

    // 陰影
    g.fillStyle = "rgba(30, 41, 59, 0.24)";
    g.beginPath();
    g.ellipse(1, 7, 15.5, 5.8, 0, 0, Math.PI * 2);
    g.fill();

    // 3D 刻面岩石底座
    isoPyramid(g, 0, 5, 24, 18, 0, 10, "#94a3b8", "#475569");

    // 左側小金晶
    fillPoly(g, [{ x: -11, y: -5 }, { x: -14, y: 5 }, { x: -9, y: 6.5 }], "#fef08a");
    fillPoly(g, [{ x: -11, y: -5 }, { x: -6, y: 4.5 }, { x: -9, y: 6.5 }], "#f59e0b");

    // 中央主 3D 金晶柱
    fillPoly(g, [{ x: 0, y: -15 }, { x: -6.5, y: 2.5 }, { x: -1, y: 7.5 }], "#fef08a");
    fillPoly(g, [{ x: 0, y: -15 }, { x: -1, y: 7.5 }, { x: 4.5, y: 6.5 }], "#fbbf24");
    fillPoly(g, [{ x: 0, y: -15 }, { x: 7.5, y: 2.5 }, { x: 4.5, y: 6.5 }], "#d97706");

    // 右側小金晶
    fillPoly(g, [{ x: 11, y: -4.5 }, { x: 7, y: 5.5 }, { x: 11, y: 6.5 }], "#fde047");
    fillPoly(g, [{ x: 11, y: -4.5 }, { x: 15, y: 4.5 }, { x: 11, y: 6.5 }], "#b45309");

    drawSparkleStarOn(g, -2, -14, 3.5);
    drawSparkleStarOn(g, 11, -5.5, 2.3);
    g.restore();
  }

  function drawGrassBiomeSprite(g, cx, cy, variant) {
    const tufts = [
      [[-10, -4], [8, 5]],
      [[-6, 6], [10, -5]],
      [[0, -6], [-11, 4]]
    ][variant % 3];

    g.strokeStyle = "#22a559";
    g.lineWidth = 1.2;
    g.lineCap = "round";
    g.beginPath();
    for (let i = 0; i < tufts.length; i++) {
      const tx = cx + tufts[i][0];
      const ty = cy + tufts[i][1];
      g.moveTo(tx, ty + 2);
      g.lineTo(tx - 2.2, ty - 2);
      g.moveTo(tx, ty + 2);
      g.lineTo(tx + 2.0, ty - 1.6);
    }
    g.stroke();

    // 精緻小野花
    const flowerCols = ["#f9a8d4", "#fef08a", "#ffffff"];
    g.fillStyle = flowerCols[variant % 3];
    g.beginPath();
    g.arc(cx - 8 + variant * 4, cy + 6 - variant * 2, 1.8, 0, Math.PI * 2);
    g.fill();

    if (variant !== 1) {
      g.fillStyle = flowerCols[(variant + 1) % 3];
      g.beginPath();
      g.arc(cx + 9 - variant * 2, cy - 5 + variant * 3, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }

  function bakeTerrainSprite(mode, terrain, variant, bare) {
    const { c, g } = createOffscreen(TERRAIN_W, TERRAIN_H);
    const s = App.CONFIG.HEX_SIZE;
    const cfg = MODE_CFG[mode] || MODE_CFG["2.5d"];
    const invTilt = 1 / cfg.tiltY;
    const cx = TERRAIN_AX;
    const cy = TERRAIN_AY;
    const pal = TERRAIN_PALETTE[terrain] || TERRAIN_PALETTE.grass;

    if (terrain === "water") {
      const r = s - 0.4;
      const wy = cy + (cfg.extrudeY > 0 ? 4 : 0);
      traceHexOn(g, cx, wy, r);
      g.fillStyle = variant === 1 ? pal.topAlt : pal.top;
      g.fill();

      // 光澤海面反光
      if (mode === "2.5d") {
        g.beginPath();
        g.moveTo(cx + HEX_CORNERS[3].x * r, wy + HEX_CORNERS[3].y * r);
        g.lineTo(cx + HEX_CORNERS[4].x * r, wy + HEX_CORNERS[4].y * r);
        g.lineTo(cx + HEX_CORNERS[5].x * r, wy + HEX_CORNERS[5].y * r);
        g.lineTo(cx + HEX_CORNERS[0].x * r, wy + HEX_CORNERS[0].y * r);
        g.closePath();
        g.fillStyle = "rgba(255, 255, 255, 0.08)";
        g.fill();
      }

      traceHexOn(g, cx, wy, r);
      g.strokeStyle = pal.stroke;
      g.lineWidth = 0.9;
      g.stroke();

      if (variant === 0) {
        g.strokeStyle = "rgba(224, 242, 254, 0.52)";
        g.lineWidth = 1.4;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(cx - 10, wy - 1);
        g.quadraticCurveTo(cx - 5, wy - 4.2, cx, wy - 1);
        g.quadraticCurveTo(cx + 5, wy - 4.2, cx + 10, wy - 1);
        g.stroke();
      } else if (variant === 2 && mode === "2.5d") {
        drawSparkleStarOn(g, cx + 6, wy - 5, 2.4);
      }
      return c;
    }

    const r = s - 0.65;
    const ex = cfg.extrudeX;
    const ey = cfg.extrudeY;
    const v = [];
    for (let i = 0; i < 6; i++) {
      v.push({
        x: cx + HEX_CORNERS[i].x * r,
        y: cy + HEX_CORNERS[i].y * r
      });
    }

    // 2.5D 立體 3 側面稜柱（草皮垂邊 + 岩石斜角岩壁）
    if (ey > 0) {
      const lipX = ex * 0.36;
      const lipY = ey * 0.36;

      // 下層岩石斜角岩壁
      fillPoly(g, [
        { x: v[0].x + lipX, y: v[0].y + lipY },
        { x: v[1].x + lipX, y: v[1].y + lipY },
        { x: v[1].x + ex, y: v[1].y + ey },
        { x: v[0].x + ex, y: v[0].y + ey }
      ], pal.rockDeep);

      fillPoly(g, [
        { x: v[1].x + lipX, y: v[1].y + lipY },
        { x: v[2].x + lipX, y: v[2].y + lipY },
        { x: v[2].x + ex, y: v[2].y + ey },
        { x: v[1].x + ex, y: v[1].y + ey }
      ], pal.rockRight);

      fillPoly(g, [
        { x: v[2].x + lipX, y: v[2].y + lipY },
        { x: v[3].x + lipX, y: v[3].y + lipY },
        { x: v[3].x + ex, y: v[3].y + ey },
        { x: v[2].x + ex, y: v[2].y + ey }
      ], pal.rockLeft);

      // 上層草皮垂懸邊緣
      fillPoly(g, [v[0], v[1], { x: v[1].x + lipX, y: v[1].y + lipY }, { x: v[0].x + lipX, y: v[0].y + lipY }], pal.lipDeep);
      fillPoly(g, [v[1], v[2], { x: v[2].x + lipX, y: v[2].y + lipY }, { x: v[1].x + lipX, y: v[1].y + lipY }], pal.lipRight);
      fillPoly(g, [v[2], v[3], { x: v[3].x + lipX, y: v[3].y + lipY }, { x: v[2].x + lipX, y: v[2].y + lipY }], pal.lipLeft);

      // 岩壁垂邊陰影線與底緣 AO
      g.strokeStyle = "rgba(15, 23, 42, 0.22)";
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(v[0].x + lipX, v[0].y + lipY);
      g.lineTo(v[1].x + lipX, v[1].y + lipY);
      g.lineTo(v[2].x + lipX, v[2].y + lipY);
      g.lineTo(v[3].x + lipX, v[3].y + lipY);
      g.stroke();

      g.strokeStyle = "rgba(15, 23, 42, 0.30)";
      g.lineWidth = 1.6;
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(v[0].x + ex, v[0].y + ey);
      g.lineTo(v[1].x + ex, v[1].y + ey);
      g.lineTo(v[2].x + ex, v[2].y + ey);
      g.lineTo(v[3].x + ex, v[3].y + ey);
      g.stroke();
    }

    // 頂面主色
    fillPoly(g, v, variant === 2 ? pal.topAlt : pal.top);

    if (ey > 0) {
      // 左上向陽高光面與銳利頂緣
      fillPoly(g, [v[3], v[4], v[5], v[0]], "rgba(255, 255, 240, 0.09)");
      g.strokeStyle = "rgba(255, 255, 255, 0.50)";
      g.lineWidth = 1.3;
      g.lineJoin = "round";
      g.beginPath();
      g.moveTo(v[3].x, v[3].y);
      g.lineTo(v[4].x, v[4].y);
      g.lineTo(v[5].x, v[5].y);
      g.lineTo(v[0].x, v[0].y);
      g.stroke();
    }

    // 外框
    g.strokeStyle = ey > 0 ? pal.stroke : "rgba(15, 23, 42, 0.14)";
    g.lineWidth = ey > 0 ? 0.9 : 1.05;
    traceHexOn(g, cx, cy, r);
    g.stroke();

    // 地貌裝飾（有建築時省略，保持建築乾淨）
    if (bare) return c;

    if (mode === "2d") {
      // 2D 極簡俯視地貌標記
      if (terrain === "forest") {
        const trees = [[-10, -4, 7.5], [10, -2, 7.0], [0, 7, 8.2]];
        for (let i = 0; i < trees.length; i++) {
          g.fillStyle = "#047857";
          g.beginPath();
          g.arc(cx + trees[i][0] + 1, cy + trees[i][1] + 1, trees[i][2], 0, Math.PI * 2);
          g.fill();
          g.fillStyle = "#10b981";
          g.beginPath();
          g.arc(cx + trees[i][0], cy + trees[i][1], trees[i][2] * 0.86, 0, Math.PI * 2);
          g.fill();
        }
      } else if (terrain === "wheat") {
        g.strokeStyle = "rgba(180, 83, 9, 0.35)";
        g.lineWidth = 2.0;
        g.lineCap = "round";
        for (let row = -9; row <= 9; row += 6) {
          g.beginPath();
          g.moveTo(cx - 13, cy + row);
          g.lineTo(cx + 13, cy + row + 2);
          g.stroke();
        }
      } else if (terrain === "gold_vein") {
        g.fillStyle = "#f59e0b";
        g.beginPath();
        g.moveTo(cx, cy - 11);
        g.lineTo(cx + 9, cy);
        g.lineTo(cx, cy + 11);
        g.lineTo(cx - 9, cy);
        g.closePath();
        g.fill();
        g.fillStyle = "#fef08a";
        g.beginPath();
        g.moveTo(cx, cy - 7);
        g.lineTo(cx + 5, cy);
        g.lineTo(cx, cy + 7);
        g.lineTo(cx - 5, cy);
        g.closePath();
        g.fill();
      } else if (terrain === "grass") {
        drawGrassBiomeSprite(g, cx, cy, variant);
      }
      return c;
    }

    // 2.5D 立體地貌細節
    if (terrain === "forest") {
      if (variant === 0) {
        drawPineTreeSprite(g, cx - 11, cy - 2, 0.86, invTilt);
        drawPineTreeSprite(g, cx + 10, cy - 1, 0.80, invTilt);
        drawPineTreeSprite(g, cx, cy + 7, 1.0, invTilt);
      } else if (variant === 1) {
        drawPineTreeSprite(g, cx - 9, cy - 5, 0.82, invTilt);
        drawPineTreeSprite(g, cx + 11, cy + 1, 0.90, invTilt);
        drawPineTreeSprite(g, cx - 4, cy + 8, 0.94, invTilt);
      } else {
        drawPineTreeSprite(g, cx + 2, cy - 6, 0.88, invTilt);
        drawPineTreeSprite(g, cx - 12, cy + 3, 0.86, invTilt);
        drawPineTreeSprite(g, cx + 10, cy + 6, 0.96, invTilt);
      }
    } else if (terrain === "wheat") {
      drawWheatSheavesSprite(g, cx, cy, variant, invTilt);
    } else if (terrain === "gold_vein") {
      drawGoldCrystalSprite(g, cx, cy, variant, invTilt);
    } else if (terrain === "grass") {
      drawGrassBiomeSprite(g, cx, cy, variant);
    }

    return c;
  }

  function getTerrainSprite(mode, terrain, variant, bare) {
    const v = bare ? 0 : (variant % 3);
    const key = `${mode}_${terrain}_${v}_${bare ? 1 : 0}`;
    let spr = terrainSpriteCache.get(key);
    if (!spr) {
      spr = bakeTerrainSprite(mode, terrain, v, bare);
      terrainSpriteCache.set(key, spr);
    }
    return spr;
  }

  /* ============================================================
     2. 離屏 True 2.5D Isometric 3D 建築 Sprite 烘焙與快取
  ============================================================ */
  function drawLevelPillOn(g, cx, cy, lv) {
    const cleanLv = Math.min(5, Math.max(1, Number(lv) || 1));
    const stars = "★".repeat(cleanLv);
    const pillW = 8 + cleanLv * 7.2;
    const pillY = cy + 16;
    drawRoundedRectOn(g, cx - pillW * 0.5, pillY, pillW, 11.5, 5.75);
    g.fillStyle = cleanLv >= 5 ? "rgba(120, 53, 15, 0.92)" : "rgba(15, 23, 42, 0.80)";
    g.fill();
    g.strokeStyle = cleanLv >= 5 ? "rgba(250, 204, 21, 0.92)" : cleanLv === 4 ? "rgba(192, 132, 252, 0.72)" : "rgba(253, 224, 71, 0.42)";
    g.lineWidth = cleanLv >= 4 ? 1.15 : 0.8;
    g.stroke();

    g.font = "bold 8px sans-serif";
    g.fillStyle = cleanLv >= 5 ? "#fef08a" : "#fde047";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(stars, cx, pillY + 6.1);
  }

  function bake2DBuilding(g, cx, cy, type, col, colDark, colLight, lv) {
    // 2D 清爽戰棋圓形徽章＋經典直覺圖標（預烘焙於離屏快取，零幀率負擔）
    const ICONS_2D = {
      capital: "👑",
      wall: "🧱",
      tower: "🏰",
      house: "🏠",
      farm: "🌾",
      mine: "⛏️",
      barracks: "⚔️"
    };
    const isCap = type === "capital";
    const rad = isCap ? 19 : 16;

    // 柔和底影
    g.fillStyle = "rgba(15, 23, 42, 0.18)";
    g.beginPath();
    g.arc(cx, cy + 2.5, rad, 0, Math.PI * 2);
    g.fill();

    // 潔白徽章底盤 + 王國色外框
    g.fillStyle = isCap ? "#fefce8" : "#ffffff";
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = isCap ? "#f59e0b" : col;
    g.lineWidth = isCap ? 3.2 : 2.5;
    g.stroke();

    // 中央清晰圖標
    const icon = ICONS_2D[type] || (App.FACILITIES?.[type]?.icon) || "⬡";
    g.font = `${isCap ? 21 : 18}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(icon, cx, cy + 1);

    drawLevelPillOn(g, cx, cy + (isCap ? 5 : 3), lv);
  }

  function bake25DBuilding(g, cx, cy, type, col, colDark, colLight, lv) {
    switch (type) {
      case "capital": {
        // 寬大地表陰影（最高最宏偉：總高 ~76px + 皇家燕尾旗）
        drawIsoShadow(g, cx, cy + 5, 33, 16);

        // 1. 寬大白石高台基座 (wx: 42, wy: 42, h: 7)
        isoBox(g, cx, cy, 42, 42, 7, "#f1f5f9", "#cbd5e1", "#94a3b8", 0);

        // 2. 後方角塔 (N: -15, -15, h: 24 + cap 12)
        const tN = isoPt(cx, cy, -15, -15, 7);
        isoBox(g, tN.x, tN.y, 10, 10, 24, "#f8fafc", "#e2e8f0", "#94a3b8", 0);
        isoPyramid(g, tN.x, tN.y, 12, 12, 24, 12, col, colDark);

        // 3. 左角塔 (W: -15, +15) 與 右角塔 (E: +15, -15)
        const tW = isoPt(cx, cy, -15, 15, 7);
        isoBox(g, tW.x, tW.y, 10, 10, 24, "#ffffff", "#e2e8f0", "#94a3b8", 0);
        isoPyramid(g, tW.x, tW.y, 12, 12, 24, 12, col, colDark);

        const tE = isoPt(cx, cy, 15, -15, 7);
        isoBox(g, tE.x, tE.y, 10, 10, 24, "#f8fafc", "#cbd5e1", "#8b9bb0", 0);
        isoPyramid(g, tE.x, tE.y, 12, 12, 24, 12, col, colDark);

        // 4. 巍峨高聳中央白石主堡 (wx: 24, wy: 24, h: 38, baseZ: 7 -> top 45)
        isoBox(g, cx, cy, 24, 24, 38, "#ffffff", "#f1f5f9", "#cbd5e1", 7);

        // 主堡正面（左前向陽面）宏偉拱形城門
        const gateL = isoPt(cx, cy, -4.2, 12.1, 7);
        const gateR = isoPt(cx, cy,  4.2, 12.1, 7);
        const gateTL = isoPt(cx, cy, -4.2, 12.1, 17);
        const gateTR = isoPt(cx, cy,  4.2, 12.1, 17);
        const gateApex = isoPt(cx, cy, 0, 12.1, 20.5);
        fillPoly(g, [gateL, gateTL, gateApex, gateTR, gateR], "#3b1d0a", "#94a3b8", 1.1);

        // 主堡雙層皇家箭孔窗（左右前牆）
        const wL1 = isoPt(cx, cy, -4, 12.1, 31);
        const wL2 = isoPt(cx, cy,  4, 12.1, 31);
        const wR1 = isoPt(cx, cy, 12.1, -3, 21);
        const wR2 = isoPt(cx, cy, 12.1,  3, 21);
        const wR3 = isoPt(cx, cy, 12.1, -3, 33);
        const wR4 = isoPt(cx, cy, 12.1,  3, 33);
        g.fillStyle = "#1e293b";
        g.fillRect(wL1.x - 1.2, wL1.y - 3.5, 2.4, 6.5);
        g.fillRect(wL2.x - 1.2, wL2.y - 3.5, 2.4, 6.5);
        g.fillRect(wR1.x - 1.1, wR1.y - 3, 2.2, 5.5);
        g.fillRect(wR2.x - 1.1, wR2.y - 3, 2.2, 5.5);
        g.fillRect(wR3.x - 1.1, wR3.y - 3, 2.2, 5.5);
        g.fillRect(wR4.x - 1.1, wR4.y - 3, 2.2, 5.5);

        // 5. 前角衛塔 (S: +15, +15，略低不遮主堡大門)
        const tS = isoPt(cx, cy, 15, 15, 7);
        isoBox(g, tS.x, tS.y, 9.5, 9.5, 18, "#ffffff", "#e2e8f0", "#94a3b8", 0);
        isoPyramid(g, tS.x, tS.y, 11.5, 11.5, 18, 10, col, colDark);

        // 6. 外挑冠冕雉堞平台 (wx: 28, wy: 28, h: 6, baseZ: 45 -> top 51)
        isoBox(g, cx, cy, 28, 28, 6, "#ffffff", "#e2e8f0", "#94a3b8", 45);

        // 7. 王國色高聳皇家尖塔屋頂 (baseZ: 51, h: 22 -> apex 73)
        isoPyramid(g, cx, cy, 27, 27, 51, 22, col, colDark);

        // 8. 金色尖飾球與迎風皇家燕尾旗（總高 ~76px+）
        const spireTop = isoPt(cx, cy, 0, 0, 73);
        g.strokeStyle = "#475569";
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(spireTop.x, spireTop.y);
        g.lineTo(spireTop.x, spireTop.y - 14);
        g.stroke();

        g.fillStyle = "#facc15";
        g.beginPath();
        g.arc(spireTop.x, spireTop.y - 1.5, 2.8, 0, Math.PI * 2);
        g.fill();

        g.fillStyle = col;
        g.beginPath();
        g.moveTo(spireTop.x, spireTop.y - 14);
        g.lineTo(spireTop.x + 14, spireTop.y - 11.2);
        g.lineTo(spireTop.x + 9.5, spireTop.y - 8.5);
        g.lineTo(spireTop.x + 14, spireTop.y - 5.8);
        g.lineTo(spireTop.x, spireTop.y - 6.2);
        g.closePath();
        g.fill();
        g.strokeStyle = "#fde047";
        g.lineWidth = 0.9;
        g.stroke();
        break;
      }

      case "wall": {
        // 中央 3D 石砌棱堡墩台（連續城牆橫樑改由螢幕空間即時投射，任何傾斜角度皆 100% 無縫銜接）
        drawIsoShadow(g, cx, cy + 4, 18, 9);
        isoBox(g, cx, cy, 18, 18, 17, "#f8fafc", "#e2e8f0", "#94a3b8", 0);
        const hubMerlons = [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5]];
        for (let i = 0; i < hubMerlons.length; i++) {
          const hp = isoPt(cx, cy, hubMerlons[i][0], hubMerlons[i][1], 17);
          isoBox(g, hp.x, hp.y, 4.6, 4.6, 4.2, "#ffffff", "#e2e8f0", "#94a3b8", 0);
        }
        break;
      }

      case "tower": {
        // 修長高聳箭塔堡壘（明顯高出城牆，總高 ~60px）
        drawIsoShadow(g, cx, cy + 4, 17, 8.5);

        // 狹長石造基座 (wx: 18, wy: 18, h: 4)
        isoBox(g, cx, cy, 18, 18, 4, "#e2e8f0", "#cbd5e1", "#94a3b8", 0);

        // 高聳修長白石塔身 (wx: 14, wy: 14, h: 34, baseZ: 4 -> top 38)
        isoBox(g, cx, cy, 14, 14, 34, "#f8fafc", "#f1f5f9", "#cbd5e1", 4);

        // 雙層深色射擊箭孔
        const sL1 = isoPt(cx, cy, 0, 7.2, 16);
        const sR1 = isoPt(cx, cy, 7.2, 0, 16);
        const sL2 = isoPt(cx, cy, 0, 7.2, 28);
        const sR2 = isoPt(cx, cy, 7.2, 0, 28);
        g.fillStyle = "#0f172a";
        g.fillRect(sL1.x - 1.2, sL1.y - 3.5, 2.4, 7);
        g.fillRect(sR1.x - 1.2, sR1.y - 3.5, 2.4, 7);
        g.fillRect(sL2.x - 1.2, sL2.y - 3.5, 2.4, 7);
        g.fillRect(sR2.x - 1.2, sR2.y - 3.5, 2.4, 7);

        // 外挑寬大 3D 雉堞平台 (wx: 19, wy: 19, h: 7, baseZ: 38 -> top 45)
        isoBox(g, cx, cy, 19, 19, 7, "#ffffff", "#e2e8f0", "#94a3b8", 38);

        // 高聳王國色錐形尖頂 (baseZ: 45, h: 16 -> apex 61)
        isoPyramid(g, cx, cy, 21, 21, 45, 16, col, colDark);

        // 塔頂王國戰旗
        const top = isoPt(cx, cy, 0, 0, 61);
        g.strokeStyle = "#475569";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(top.x, top.y);
        g.lineTo(top.x, top.y - 9);
        g.stroke();
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(top.x, top.y - 9);
        g.lineTo(top.x + 8.5, top.y - 6.5);
        g.lineTo(top.x, top.y - 4);
        g.closePath();
        g.fill();
        break;
      }

      case "house": {
        // 溫馨低矮民宅（~17px，襯托主堡與箭塔的雄偉高度差）
        drawIsoShadow(g, cx, cy + 4, 22, 11);

        const drawIsoCottage = (ox, oy, wx, wy, h, roofH, roofFront, roofSlope, withChimney) => {
          const base = isoPt(cx, cy, ox, oy, 0);
          // 暖白灰泥牆身
          isoBox(g, base.x, base.y, wx, wy, h, "#fef9ee", "#fef3dc", "#dfd1b8", 0);

          // 3D 磚砌煙囪
          if (withChimney) {
            const ch = isoPt(base.x, base.y, -wx * 0.2, -wy * 0.15, h + roofH * 0.45);
            isoBox(g, ch.x, ch.y, 3.2, 3.2, 6, "#b91c1c", "#9a3412", "#7c2d12", 0);
          }

          // 3D 雙坡陶瓦斜屋頂
          isoGableRoof(g, base.x, base.y, wx + 2.2, wy + 2.2, h, roofH, roofFront, roofSlope);

          // 暖黃發光小窗（左前向陽牆）
          const win = isoPt(base.x, base.y, -wx * 0.12, wy * 0.51, h * 0.52);
          g.fillStyle = "#fde047";
          g.fillRect(win.x - 1.8, win.y - 1.8, 3.2, 3.2);
          g.strokeStyle = "#92400e";
          g.lineWidth = 0.7;
          g.strokeRect(win.x - 1.8, win.y - 1.8, 3.2, 3.2);

          // 深木小門（右前山牆下）
          const door = isoPt(base.x, base.y, wx * 0.51, 0, 0);
          g.fillStyle = "#78350f";
          g.fillRect(door.x - 1.6, door.y - 4.4, 3.0, 4.4);
        };

        // 兩棟錯落溫馨低矮 3D 鄉村小屋（h: 8~9 + 屋頂 6.5~7 -> 總高 ~17px）
        drawIsoCottage(-7.5, -6.5, 13, 11, 8, 6.5, "#c2410c", "#fb923c", false);
        drawIsoCottage(6.5, 5.5, 14.5, 12, 9, 7, "#b91c1c", "#f97316", true);
        break;
      }

      case "farm": {
        // 中等高度農田與風車塔（~36px）
        drawIsoShadow(g, cx, cy + 4, 25, 12);

        // 1. 金黃等距梯田農地底座
        const fBase = isoPt(cx, cy, -5, 5, 0);
        isoBox(g, fBase.x, fBase.y, 24, 20, 2.6, "#fde047", "#eab308", "#ca8a04", 0);

        // 農田整齊犁溝線
        g.strokeStyle = "rgba(180, 83, 9, 0.35)";
        g.lineWidth = 1.2;
        for (let k = -7; k <= 7; k += 4.5) {
          const p1 = isoPt(fBase.x, fBase.y, -10, k, 2.7);
          const p2 = isoPt(fBase.x, fBase.y,  10, k, 2.7);
          g.beginPath();
          g.moveTo(p1.x, p1.y);
          g.lineTo(p2.x, p2.y);
          g.stroke();
        }

        // 2. 金黃立體乾草垛方塊（前左側）
        const h1 = isoPt(cx, cy, -10, 12, 2.6);
        const h2 = isoPt(cx, cy, -3, 14, 2.6);
        isoBox(g, h1.x, h1.y, 6, 5, 4.5, "#fef08a", "#facc15", "#ca8a04", 0);
        isoBox(g, h2.x, h2.y, 5.5, 4.5, 4, "#fef08a", "#eab308", "#a16207", 0);

        // 3. 右後方 3D 白牆紅頂風車塔 (h: 24 + roof 10 -> 總高 ~36px)
        const wm = isoPt(cx, cy, 9, -7, 0);
        isoBox(g, wm.x, wm.y, 13, 13, 24, "#ffffff", "#f1f5f9", "#cbd5e1", 0);
        isoPyramid(g, wm.x, wm.y, 15, 15, 24, 10, "#ef4444", "#b91c1c");

        // 風車木門
        const wDoor = isoPt(wm.x, wm.y, 0, 6.6, 0);
        g.fillStyle = "#78350f";
        g.fillRect(wDoor.x - 1.8, wDoor.y - 5, 3.6, 5);

        // 4 片木格風車帆葉
        const hub = isoPt(wm.x, wm.y, 0, 7.2, 19);
        g.save();
        g.translate(hub.x, hub.y);
        g.rotate(0.38);
        for (let b = 0; b < 4; b++) {
          g.rotate(Math.PI * 0.5);
          g.fillStyle = "rgba(254, 249, 195, 0.94)";
          g.fillRect(1.5, 0.5, 11.5, 3.4);
          g.strokeStyle = "#78350f";
          g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(13, 0);
          g.stroke();
          g.strokeStyle = "rgba(120, 53, 15, 0.55)";
          g.lineWidth = 0.7;
          g.strokeRect(1.8, 0.5, 11.2, 3.4);
        }
        g.fillStyle = "#78350f";
        g.beginPath();
        g.arc(0, 0, 2.0, 0, Math.PI * 2);
        g.fill();
        g.restore();
        break;
      }

      case "mine": {
        // 中等高度岩山金礦（~32px）
        drawIsoShadow(g, cx, cy + 4, 25, 12);

        // 1. 多層階梯狀 3D 岩山（總高 ~32px）
        const peakB = isoPt(cx, cy, -5, -7, 0);
        isoBox(g, peakB.x, peakB.y, 20, 18, 15, "#94a3b8", "#7c8ca1", "#475569", 0);
        isoPyramid(g, peakB.x, peakB.y, 21, 19, 15, 15, "#cbd5e1", "#64748b");

        const ledgeR = isoPt(cx, cy, 9, -4, 0);
        isoBox(g, ledgeR.x, ledgeR.y, 13, 13, 10, "#cbd5e1", "#94a3b8", "#475569", 0);
        isoPyramid(g, ledgeR.x, ledgeR.y, 13, 13, 10, 10, "#94a3b8", "#334155");

        // 2. 深色木構坑道入口（嵌於主岩壁左前面）
        const pBL = isoPt(peakB.x, peakB.y, -4.5, 9.2, 0);
        const pBR = isoPt(peakB.x, peakB.y,  4.5, 9.2, 0);
        const pTL = isoPt(peakB.x, peakB.y, -4.5, 9.2, 10);
        const pTR = isoPt(peakB.x, peakB.y,  4.5, 9.2, 10);
        fillPoly(g, [pBL, pTL, pTR, pBR], "#0f172a");
        g.strokeStyle = "#92400e";
        g.lineWidth = 2.2;
        g.lineJoin = "round";
        g.beginPath();
        g.moveTo(pBL.x, pBL.y);
        g.lineTo(pTL.x, pTL.y);
        g.lineTo(pTR.x, pTR.y);
        g.lineTo(pBR.x, pBR.y);
        g.stroke();

        // 3. 岩壁鑲嵌閃耀 3D 金晶簇
        const cr = isoPt(cx, cy, 8, 2, 8);
        isoPyramid(g, cr.x, cr.y, 7, 7, 0, 10, "#fef08a", "#d97706");
        isoPyramid(g, cr.x + 5, cr.y + 2, 5, 5, 0, 7, "#fde047", "#b45309");
        drawSparkleStarOn(g, cr.x, cr.y - 10, 2.8);

        // 4. 前方 3D 滿載金礦的木礦車
        const cart = isoPt(cx, cy, 4, 12, 0);
        isoBox(g, cart.x, cart.y, 10, 7, 5, "#92400e", "#78350f", "#451a03", 1.5);
        isoPyramid(g, cart.x, cart.y, 8, 5.5, 6.5, 5, "#fef08a", "#f59e0b");
        g.fillStyle = "#1e293b";
        g.beginPath();
        g.arc(cart.x - 3.2, cart.y + 2.2, 1.5, 0, Math.PI * 2);
        g.arc(cart.x + 2.8, cart.y + 4.4, 1.5, 0, Math.PI * 2);
        g.fill();
        break;
      }

      case "barracks": {
        // 中低高度條紋戰帳兵營（h: 14 + 帳頂 12 -> 總高 ~26px）
        drawIsoShadow(g, cx, cy + 4, 24, 12);

        // 1. 3D 條紋戰地主帳基底 (h: 14)
        isoBox(g, cx - 2, cy, 24, 20, 14, "#ffffff", "#f8fafc", "#cbd5e1", 0);

        // 左前牆王國色直條紋
        const st1 = isoPt(cx - 2, cy, -9, 10.1, 0);
        const st2 = isoPt(cx - 2, cy, -5, 10.1, 0);
        const st3 = isoPt(cx - 2, cy, -5, 10.1, 14);
        const st4 = isoPt(cx - 2, cy, -9, 10.1, 14);
        fillPoly(g, [st1, st2, st3, st4], col);

        const st5 = isoPt(cx - 2, cy, 5, 10.1, 0);
        const st6 = isoPt(cx - 2, cy, 9, 10.1, 0);
        const st7 = isoPt(cx - 2, cy, 9, 10.1, 14);
        const st8 = isoPt(cx - 2, cy, 5, 10.1, 14);
        fillPoly(g, [st5, st6, st7, st8], col);

        // 深色三角帳門入口
        const dL = isoPt(cx - 2, cy, -3.5, 10.2, 0);
        const dR = isoPt(cx - 2, cy,  3.5, 10.2, 0);
        const dT = isoPt(cx - 2, cy,  0,   10.2, 11);
        fillPoly(g, [dL, dT, dR], "#1e293b");

        // 2. 王國色 3D 尖頂帳篷屋頂 (baseZ: 14, h: 12 -> apex 26)
        isoPyramid(g, cx - 2, cy, 27, 23, 14, 12, col, colDark);

        // 帳頂白條紋裝飾
        const apex = isoPt(cx - 2, cy, 0, 0, 26);
        const mL1 = isoPt(cx - 2, cy, -5, 11.5, 14);
        const mL2 = isoPt(cx - 2, cy,  1, 11.5, 14);
        fillPoly(g, [apex, mL1, mL2], "rgba(255, 255, 255, 0.78)");

        // 帳頂戰旗
        g.strokeStyle = "#78350f";
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(apex.x, apex.y);
        g.lineTo(apex.x, apex.y - 8);
        g.stroke();
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(apex.x, apex.y - 8);
        g.lineTo(apex.x + 8.5, apex.y - 5.8);
        g.lineTo(apex.x, apex.y - 3.5);
        g.closePath();
        g.fill();

        // 3. 帳外右側長矛與盾牌武器架
        const rack = isoPt(cx, cy, 14, 7, 0);
        g.strokeStyle = "#cbd5e1";
        g.lineWidth = 1.4;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(rack.x - 3, rack.y + 1);
        g.lineTo(rack.x + 3, rack.y - 12);
        g.moveTo(rack.x + 3, rack.y + 1);
        g.lineTo(rack.x - 3, rack.y - 12);
        g.stroke();

        g.fillStyle = col;
        g.beginPath();
        g.moveTo(rack.x, rack.y - 7);
        g.lineTo(rack.x + 3.4, rack.y - 5.4);
        g.lineTo(rack.x + 2.8, rack.y - 1.2);
        g.lineTo(rack.x, rack.y + 1);
        g.lineTo(rack.x - 2.8, rack.y - 1.2);
        g.lineTo(rack.x - 3.4, rack.y - 5.4);
        g.closePath();
        g.fill();
        g.strokeStyle = "#f8fafc";
        g.lineWidth = 0.9;
        g.stroke();
        break;
      }

      default: {
        isoBox(g, cx, cy, 14, 14, 16, "#f1f5f9", "#cbd5e1", "#94a3b8", 0);
        isoPyramid(g, cx, cy, 16, 16, 16, 8, col, colDark);
        break;
      }
    }

    drawLevelPillOn(g, cx, cy, lv);
  }

  function getBuildingSprite(mode, type, bannerColor, lv) {
    const cleanLv = Math.max(1, Math.min(5, Number(lv) || 1));
    const col = bannerColor || "#2563eb";
    const key = `${mode}_${type}_${col}_${cleanLv}`;
    let spr = buildingSpriteCache.get(key);
    if (!spr) {
      const { c, g } = createOffscreen(BLD_W, BLD_H);
      const colDark = shadeHex(col, 0.72);
      const colLight = shadeHex(col, 1.15);
      if (mode === "2d") {
        bake2DBuilding(g, BLD_AX, BLD_AY, type, col, colDark, colLight, cleanLv);
      } else {
        bake25DBuilding(g, BLD_AX, BLD_AY, type, col, colDark, colLight, cleanLv);
      }
      buildingSpriteCache.set(key, c);
      spr = c;
    }
    return spr;
  }

  /* -------------------- 螢幕空間連續城牆橫樑（鎖定六角投影中心） -------------------- */
  function drawConnectedWallBeam(spA, spB, mode) {
    const dx = spB.x - spA.x;
    const dy = spB.y - spA.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;

    const avgScale = (spA.scale + spB.scale) * 0.5;

    if (mode === "2d") {
      ctx.save();
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(spA.x, spA.y);
      ctx.lineTo(spB.x, spB.y);
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 13 * avgScale;
      ctx.stroke();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 10 * avgScale;
      ctx.stroke();
      ctx.restore();
      return;
    }

    const wallH = 16 * avgScale;
    const halfW = 4.6 * avgScale;
    const nx = (-dy / len) * halfW;
    const ny = (dx / len) * halfW;
    const strokeW = Math.max(0.7, 0.85 * avgScale);

    const bAL = { x: spA.x + nx, y: spA.y + ny };
    const bAR = { x: spA.x - nx, y: spA.y - ny };
    const bBL = { x: spB.x + nx, y: spB.y + ny };
    const bBR = { x: spB.x - nx, y: spB.y - ny };

    const tAL = { x: bAL.x, y: bAL.y - wallH };
    const tAR = { x: bAR.x, y: bAR.y - wallH };
    const tBL = { x: bBL.x, y: bBL.y - wallH };
    const tBR = { x: bBR.x, y: bBR.y - wallH };

    // 選擇朝向螢幕下方（面對觀察者）的垂直石牆立面
    let fB0, fB1, fT1, fT0, faceNx;
    if (ny >= 0) {
      fB0 = bAL; fB1 = bBL; fT1 = tBL; fT0 = tAL;
      faceNx = nx;
    } else {
      fB0 = bAR; fB1 = bBR; fT1 = tBR; fT0 = tAR;
      faceNx = -nx;
    }
    const sideCol = faceNx > 0.35 * avgScale ? "#94a3b8" : "#cbd5e1";

    // 1. 垂直陰影石牆立面 + 灰漿邊框與中線磚縫
    fillPoly(ctx, [fT0, fT1, fB1, fB0], sideCol, "#64748b", strokeW);
    ctx.strokeStyle = "rgba(100, 116, 139, 0.55)";
    ctx.lineWidth = Math.max(0.6, 0.75 * avgScale);
    ctx.beginPath();
    ctx.moveTo(fB0.x, fB0.y - wallH * 0.5);
    ctx.lineTo(fB1.x, fB1.y - wallH * 0.5);
    ctx.stroke();

    // 2. 向陽頂部石砌走道面
    fillPoly(ctx, [tAL, tBL, tBR, tAR], "#f8fafc", "#94a3b8", strokeW);

    // 3. 沿走道中段繪製 2 座潔白立體垛口齒
    const ux = dx / len;
    const uy = dy / len;
    const ml = 2.8 * avgScale;
    const mw = 3.1 * avgScale;
    const mh = 4.2 * avgScale;
    const pnx = (-dy / len) * mw;
    const pny = (dx / len) * mw;
    const merlonStroke = Math.max(0.6, 0.7 * avgScale);
    const mFracs = [0.38, 0.62];

    for (let i = 0; i < mFracs.length; i++) {
      const f = mFracs[i];
      const mx = spA.x + dx * f;
      const my = spA.y + dy * f - wallH;
      const mb1 = { x: mx - ux * ml + pnx, y: my - uy * ml + pny };
      const mb2 = { x: mx + ux * ml + pnx, y: my + uy * ml + pny };
      const mb3 = { x: mx + ux * ml - pnx, y: my + uy * ml - pny };
      const mb4 = { x: mx - ux * ml - pnx, y: my - uy * ml - pny };
      const mt1 = { x: mb1.x, y: mb1.y - mh };
      const mt2 = { x: mb2.x, y: mb2.y - mh };
      const mt3 = { x: mb3.x, y: mb3.y - mh };
      const mt4 = { x: mb4.x, y: mb4.y - mh };

      if (ny >= 0) {
        fillPoly(ctx, [mt1, mt2, mb2, mb1], sideCol, "#64748b", merlonStroke);
      } else {
        fillPoly(ctx, [mt4, mt3, mb3, mb4], sideCol, "#64748b", merlonStroke);
      }
      fillPoly(ctx, [mt1, mt2, mt3, mt4], "#ffffff", "#94a3b8", merlonStroke);
    }
  }

  function getBrokenSprite(mode) {
    let spr = brokenSpriteCache.get(mode);
    if (!spr) {
      const { c, g } = createOffscreen(BLD_W, BLD_H);
      const cx = BLD_AX;
      const cy = BLD_AY;
      drawIsoShadow(g, cx, cy + 3, 17, 7);

      // 3D 廢墟碎石堆
      isoBox(g, cx - 5, cy + 2, 10, 8, 5, "#cbd5e1", "#94a3b8", "#64748b", 0);
      isoPyramid(g, cx + 6, cy + 3, 11, 9, 0, 8, "#94a3b8", "#475569");

      // 佔領紅旗
      g.strokeStyle = "#475569";
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(cx - 1, cy + 1);
      g.lineTo(cx - 1, cy - 18);
      g.stroke();
      g.fillStyle = "#ef4444";
      g.beginPath();
      g.moveTo(cx - 1, cy - 18);
      g.lineTo(cx + 11, cy - 14.5);
      g.lineTo(cx - 1, cy - 11);
      g.closePath();
      g.fill();

      brokenSpriteCache.set(mode, c);
      spr = c;
    }
    return spr;
  }

  /* -------------------- 海洋背景與海岸白沫 -------------------- */
  function drawOceanBackground(w, h, camX, camY) {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#4ec5f7");
    grad.addColorStop(0.4, "#6dd2fa");
    grad.addColorStop(0.78, "#93dffb");
    grad.addColorStop(1, "#bae6fd");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 透視海面波紋（遠密近疏）
    const spacingWorld = 110;
    const topW = screenToWorld(w * 0.5, 0);
    const botW = screenToWorld(w * 0.5, h);
    const yStart = Math.floor(Math.min(topW.y, botW.y) / spacingWorld) * spacingWorld;
    const yEnd = Math.ceil(Math.max(topW.y, botW.y) / spacingWorld) * spacingWorld;
    const stepY = Math.max(
      spacingWorld,
      Math.ceil((yEnd - yStart) / 18 / spacingWorld) * spacingWorld
    );

    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    const segWorld = 180;
    for (let wy = yStart; wy <= yEnd; wy += stepY) {
      const sp = worldToScreen(camX, wy);
      if (sp.y < -12 || sp.y > h + 12) continue;
      const leftW = screenToWorld(0, sp.y);
      const rightW = screenToWorld(w, sp.y);
      const xMinW = Math.min(leftW.x, rightW.x);
      const xMaxW = Math.max(leftW.x, rightW.x);
      const segStep = Math.max(
        segWorld,
        Math.ceil((xMaxW - xMinW) / 10 / segWorld) * segWorld
      );
      const rowShift = (Math.round(wy / spacingWorld) & 1) ? segStep * 0.5 : 0;
      const xStart = Math.floor(xMinW / segStep) * segStep + rowShift;
      ctx.lineWidth = Math.max(1, 1.6 * sp.scale);
      ctx.beginPath();
      for (let wx = xStart; wx <= xMaxW + segStep; wx += segStep) {
        const p1 = worldToScreen(wx - 22, wy);
        const p2 = worldToScreen(wx + 22, wy);
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCoastFoam(wx, wy, s, coastMask, cfg, sp) {
    const rRim = s - 1.6;
    const yOff = cfg.extrudeY > 0 ? 4 : 0;
    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.78)";
    ctx.lineWidth = 2.4 * sp.scale;
    ctx.beginPath();
    for (let d = 0; d < 6; d++) {
      if (!(coastMask & (1 << d))) continue;
      const c1 = HEX_CORNERS[d];
      const c2 = HEX_CORNERS[(d + 1) % 6];
      const p1 = worldToScreen(wx + c1.x * rRim, wy + yOff + c1.y * rRim);
      const p2 = worldToScreen(wx + c2.x * rRim, wy + yOff + c2.y * rRim);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    }
    ctx.stroke();
  }

  /* -------------------- 攻城血條與低多邊形士兵小隊 -------------------- */
  function drawHpBar(wx, wy, hp, maxHp, isShielded) {
    const sp = worldToScreen(wx, wy);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.scale(sp.scale, sp.scale);
    const w = 38;
    const h = 6;
    const x = -w * 0.5;
    const y = -30;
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

  function drawSoldierSquad(cx, cy, count, bannerColor, isEnemy, state, now) {
    if (!count || count <= 0) return;

    const squadSize = count >= 26 ? 5 : count >= 11 ? 4 : 3;
    const formation = SQUAD_FORMATIONS[squadSize];
    const dir = isEnemy ? -1 : 1;
    const isCombat = state === "clashing" || state === "sieging";
    const colDark = shadeHex(bannerColor || "#2563eb", 0.72);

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
      const sp = worldToScreen(gx, gy);

      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.scale(sp.scale, sp.scale);

      const wy = dy;

      // 地面接觸陰影
      ctx.fillStyle = "rgba(15, 23, 42, 0.30)";
      ctx.beginPath();
      ctx.ellipse(0, 5.2, 4.5, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // 斜舉銀色長矛
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(2.2 * dir, wy + 3.2);
      ctx.lineTo(6.8 * dir, wy - 11.2);
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.moveTo(7.5 * dir, wy - 13);
      ctx.lineTo(5.5 * dir, wy - 9.8);
      ctx.lineTo(7.8 * dir, wy - 9.2);
      ctx.closePath();
      ctx.fill();

      // 雙色戰袍
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.moveTo(0, wy - 5.4);
      ctx.lineTo(-4.5, wy + 4.4);
      ctx.lineTo(0, wy + 4.4);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = colDark;
      ctx.beginPath();
      ctx.moveTo(0, wy - 5.4);
      ctx.lineTo(4.5, wy + 4.4);
      ctx.lineTo(0, wy + 4.4);
      ctx.closePath();
      ctx.fill();

      // 騎士盾
      const sx = -3.6 * dir;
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

      // 頭盔
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(0, wy - 7.1, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = isEnemy ? "#64748b" : "#e2e8f0";
      ctx.beginPath();
      ctx.arc(0, wy - 7.5, 3.1, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }

    // 兵力數字膠囊
    const spBadge = worldToScreen(cx, cy);
    ctx.save();
    ctx.translate(spBadge.x, spBadge.y);
    ctx.scale(spBadge.scale, spBadge.scale);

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

  /* -------------------- 特效系統 -------------------- */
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

  function drawEffects(now) {
    if (effects.length === 0) return;
    const alive = [];

    for (let i = 0; i < effects.length; i++) {
      const ef = effects[i];
      const t = (now - ef.start) / ef.duration;
      if (t >= 1) continue;
      alive.push(ef);

      ctx.save();
      if (ef.type === "arrow") {
        const wx = ef.from.x + (ef.to.x - ef.from.x) * t;
        const wy = ef.from.y + (ef.to.y - ef.from.y) * t;
        const sp = worldToScreen(wx, wy);
        const px = sp.x;
        const py = sp.y - Math.sin(t * Math.PI) * 34 * sp.scale;

        const prevT = Math.max(0, t - 0.12);
        const bwx = ef.from.x + (ef.to.x - ef.from.x) * prevT;
        const bwy = ef.from.y + (ef.to.y - ef.from.y) * prevT;
        const spPrev = worldToScreen(bwx, bwy);
        const bx = spPrev.x;
        const by = spPrev.y - Math.sin(prevT * Math.PI) * 34 * spPrev.scale;

        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 3 * sp.scale;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, 3 * sp.scale, 0, Math.PI * 2);
        ctx.fill();
      } else if (ef.type === "strike") {
        const sp = worldToScreen(ef.to.x, ef.to.y);
        if (t < 0.45) {
          const alpha = 1 - t / 0.45;
          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.scale(sp.scale, sp.scale);
          ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
          ctx.lineWidth = 6 * (1 - t);
          ctx.beginPath();
          ctx.moveTo(-10, -160);
          ctx.lineTo(8, -95);
          ctx.lineTo(-6, -45);
          ctx.lineTo(0, 0);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.lineWidth = 2.5;
          ctx.stroke();
          ctx.restore();
        }
        const ringR = 10 + t * 48;
        ctx.strokeStyle = `rgba(249, 115, 22, ${1 - t})`;
        ctx.lineWidth = 4 * (1 - t) * sp.scale;
        ctx.beginPath();
        ctx.ellipse(sp.x, sp.y, ringR * sp.scale, ringR * sp.scaleY, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.type === "reinforce") {
        const sp = worldToScreen(ef.to.x, ef.to.y);
        ctx.translate(sp.x, sp.y);
        ctx.scale(sp.scale, sp.scale);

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
        const mx = (ef.from.x + ef.to.x) * 0.5;
        const my = (ef.from.y + ef.to.y) * 0.5;
        const sp = worldToScreen(mx, my);
        ctx.translate(sp.x, sp.y);
        ctx.scale(sp.scale, sp.scale);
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
        }
      } else if (ef.type === "float") {
        const sp = worldToScreen(ef.to.x, ef.to.y);
        ctx.translate(sp.x, sp.y);
        ctx.scale(sp.scale, sp.scale);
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
      animRafId = 0;
      const modalOpen = !!(App.$("#modal") && App.$("#modal").classList.contains("show"));
      const siegePaused = !!(App.state.siege && App.state.siege.pausedForQuiz);
      const needsAnim = effects.length > 0 || (App.state.siege && !siegePaused && !modalOpen);
      if (!needsAnim) {
        animLoopRunning = false;
        return;
      }

      // 節流至 ~20fps（每 50ms 一幀）
      if (now - lastAnimDraw >= 50) {
        lastAnimDraw = now;
        renderMap();
      }
      animRafId = requestAnimationFrame(tick);
    };
    animRafId = requestAnimationFrame(tick);
  }

  /* ============================================================
     3. 主渲染迴圈（螢幕空間真透視投影 + 全離屏 Sprite 單次 drawImage）
  ============================================================ */
  function renderMap() {
    if (!ctx || !canvas) return;
    dirty = false;
    const now = performance.now();
    const { w, h, dpr, x: camX, y: camY, zoom } = App.view;
    const mode = renderMode;
    const cfg = getModeCfg();
    const s = App.CONFIG.HEX_SIZE;
    const R = App.CONFIG.WORLD_RADIUS;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 螢幕空間背景（天空至海洋漸層 + 透視波紋）
    drawOceanBackground(w, h, camX, camY);

    // 以 4 個螢幕角落反推精準透視梯形世界邊界（保證遠端兩角零裁切）
    const screenPad = Math.max(90, s * 2.5 * zoom);
    const tl = screenToWorld(-screenPad, -screenPad);
    const tr = screenToWorld(w + screenPad, -screenPad);
    const bl = screenToWorld(-screenPad, h + screenPad);
    const brCorner = screenToWorld(w + screenPad, h + screenPad);
    const minX = Math.min(tl.x, bl.x) - s * 2;
    const maxX = Math.max(tr.x, brCorner.x) + s * 2;
    const minY = Math.min(tl.y, tr.y) - s * 3;
    const maxY = Math.max(bl.y, brCorner.y) + s * 3;

    const rMin = Math.max(-R - 2, Math.floor(minY / (s * 1.5)) - 1);
    const rMax = Math.min(R + 2, Math.ceil(maxY / (s * 1.5)) + 1);

    const myId = App.state.playerId;
    const siege = App.state.siege;
    const siegeTargetOwner = siege ? (siege.defenderId || siege.targetAccountId || siege.targetId) : null;
    const tileOwner = App.tileOwnerIndex;
    const kingdoms = App.worldKingdoms;

    // 可擴張邊界集合（非攻城模式下）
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

    const capitalLabels = [];
    const busyLabels = [];
    const siegeOverlays = [];
    const wallBeams = [];
    const buildingDraws = [];
    let selectedTowerPos = null;

    const br = s - 1.5;

    // 1. 由後往前逐列繪製（近大遠小透視投影 + 每格地形/建築單次 drawImage）
    for (let r = rMin; r <= rMax; r++) {
      const qCenterLeft = minX / (s * SQRT3) - r * 0.5;
      const qCenterRight = maxX / (s * SQRT3) - r * 0.5;
      const qMin = Math.max(-R - 2, Math.floor(qCenterLeft) - 1);
      const qMax = Math.min(R + 2, Math.ceil(qCenterRight) + 1);

      for (let q = qMin; q <= qMax; q++) {
        if (App.hexDistance(q, r, 0, 0) > R + 2) continue;

        const pos = hexToPixel(q, r);
        const sp = worldToScreen(pos.x, pos.y);
        if (
          sp.x < -120 * sp.scale ||
          sp.x > w + 120 * sp.scale ||
          sp.y < -140 * sp.scale ||
          sp.y > h + 140 * sp.scale
        ) {
          continue;
        }

        const key = App.tileKey(q, r);
        const terrain = getCachedTerrain(q, r);
        const h32 = App.hash32(q, r);
        const variant = h32 % 3;

        if (terrain === "water") {
          const wSpr = getTerrainSprite(mode, "water", variant, false);
          ctx.drawImage(
            wSpr,
            sp.x - TERRAIN_AX * sp.scale,
            sp.y - TERRAIN_AY * sp.scaleY,
            TERRAIN_W * sp.scale,
            TERRAIN_H * sp.scaleY
          );
          const mask = getWaterCoastMask(q, r);
          if (mask) drawCoastFoam(pos.x, pos.y, s, mask, cfg, sp);
          continue;
        }

        const ownerId = tileOwner[key] || null;
        const ownerKingdom = ownerId ? kingdoms[ownerId] : null;
        const tileData = (ownerKingdom && ownerKingdom.tiles) ? ownerKingdom.tiles[key] : null;
        const hasFacility = !!(tileData && tileData.type);

        // 單次 drawImage 繪製 2.5D/2D 地形精靈（透視縮放）
        const tSpr = getTerrainSprite(mode, terrain, variant, hasFacility);
        ctx.drawImage(
          tSpr,
          sp.x - TERRAIN_AX * sp.scale,
          sp.y - TERRAIN_AY * sp.scaleY,
          TERRAIN_W * sp.scale,
          TERRAIN_H * sp.scaleY
        );

        // 王國領地染色與外框邊界（6 頂點透視投影，相鄰邊界 100% 無縫銜接）
        if (ownerId && ownerKingdom) {
          const bannerCol = ownerKingdom.banner_color || "#2563eb";
          const isMine = ownerId === myId;
          const isSiegeTarget = siege && ownerId === siegeTargetOwner;

          traceHexScreen(pos.x, pos.y, s - 1);
          ctx.fillStyle = hexToRgba(bannerCol, isMine ? 0.18 : 0.15);
          ctx.fill();

          if (siege && !isSiegeTarget) {
            ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
            ctx.fill();
          }

          // 批次繪製該格對外邊界（一次 path）
          let hasEdge = false;
          ctx.beginPath();
          for (let d = 0; d < 6; d++) {
            const nq = q + App.EDGE_DIRS[d][0];
            const nr = r + App.EDGE_DIRS[d][1];
            if (tileOwner[App.tileKey(nq, nr)] !== ownerId) {
              const v1 = HEX_CORNERS[d];
              const v2 = HEX_CORNERS[(d + 1) % 6];
              const p1 = worldToScreen(pos.x + v1.x * br, pos.y + v1.y * br);
              const p2 = worldToScreen(pos.x + v2.x * br, pos.y + v2.y * br);
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              hasEdge = true;
            }
          }
          if (hasEdge) {
            ctx.lineCap = "round";
            if (isMine) {
              ctx.strokeStyle = "rgba(16, 185, 129, 0.30)";
              ctx.lineWidth = 7.0 * sp.scale;
              ctx.stroke();
            }
            ctx.strokeStyle = bannerCol;
            ctx.lineWidth = (isMine ? 3.8 : 3.0) * sp.scale;
            ctx.stroke();
          }

          // 收集直立 2.5D/2D 建築精靈與螢幕空間連續城牆橫樑（於地面層之後依深度排序繪製）
          if (hasFacility) {
            const isBroken = !!(
              isSiegeTarget &&
              ((siege.brokenTiles && siege.brokenTiles[key]) ||
                (siege.tileHp && typeof siege.tileHp[key] === "number" && siege.tileHp[key] <= 0))
            );

            if (!isBroken && tileData.type === "wall") {
              for (let d = 0; d < 6; d++) {
                const nq = q + App.EDGE_DIRS[d][0];
                const nr = r + App.EDGE_DIRS[d][1];
                const nk = App.tileKey(nq, nr);
                const nt = ownerKingdom.tiles[nk];
                if (!nt || !nt.type) continue;
                const isWallNeighbor = nt.type === "wall";
                if (isWallNeighbor && d >= 3) continue;
                if (!isWallNeighbor && nt.type !== "tower" && nt.type !== "capital") continue;

                const nIsBroken = !!(
                  isSiegeTarget &&
                  ((siege.brokenTiles && siege.brokenTiles[nk]) ||
                    (siege.tileHp && typeof siege.tileHp[nk] === "number" && siege.tileHp[nk] <= 0))
                );
                if (nIsBroken) continue;

                const posB = hexToPixel(nq, nr);
                const spB = worldToScreen(posB.x, posB.y);
                wallBeams.push({
                  kind: 0,
                  spA: sp,
                  spB,
                  sortY: Math.max(sp.y, spB.y)
                });
              }
            }

            const bSpr = isBroken
              ? getBrokenSprite(mode)
              : getBuildingSprite(mode, tileData.type, bannerCol, tileData.lv);
            buildingDraws.push({
              kind: 1,
              spr: bSpr,
              sp,
              sortY: sp.y
            });

            if (tileData.type === "capital") {
              const rawName = ownerKingdom.kingdom_name || ownerKingdom.name || "未命名王國";
              const rk = App.getKingdomRankTier ? App.getKingdomRankTier(ownerId) : null;
              const tierStr = rk && rk.tier ? `${rk.tier.icon} ${rk.tier.name}` : "";
              const isAllyFlag = App.isAlly(ownerId);
              const prefix = isMine ? "⭐ " : isAllyFlag ? "🤝 " : "";
              const displayName = tierStr ? `${prefix}${tierStr} · ${rawName}` : `${prefix}${rawName}`;
              capitalLabels.push({
                x: pos.x,
                y: pos.y,
                yOff: mode === "2d" ? -34 : -84,
                name: displayName,
                color: bannerCol,
                isMine,
                isAlly: isAllyFlag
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
                yOff: tileData.type === "capital" ? (mode === "2d" ? -48 : -102) : -32,
                text: `⏱ ${App.formatDuration(remSec)}`
              });
            }
          }
        } else {
          if (siege) {
            traceHexScreen(pos.x, pos.y, s - 1);
            ctx.fillStyle = "rgba(15, 23, 42, 0.30)";
            ctx.fill();
          }

          if (expandableSet && expandableSet.has(key)) {
            ctx.save();
            traceHexScreen(pos.x, pos.y, s - 4);
            ctx.setLineDash([5 * sp.scale, 4 * sp.scale]);
            ctx.strokeStyle = "rgba(255, 255, 255, 0.88)";
            ctx.lineWidth = 2 * sp.scale;
            ctx.stroke();
            ctx.strokeStyle = "rgba(16, 185, 129, 0.72)";
            ctx.lineDashOffset = 4.5 * sp.scale;
            ctx.stroke();
            ctx.restore();
          }
        }

        // Hover 高亮
        if (App.state.hovered && App.state.hovered.q === q && App.state.hovered.r === r) {
          traceHexScreen(pos.x, pos.y, s - 1.5);
          ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.2 * sp.scale;
          ctx.stroke();
        }

        // Selected 高亮（若選中兵營／箭塔，連帶標出其覆蓋範圍）
        if (App.state.selected) {
          const sel = App.state.selected;
          if (sel.q === q && sel.r === r) {
            traceHexScreen(pos.x, pos.y, s - 1.5);
            ctx.strokeStyle = "#facc15";
            ctx.lineWidth = 3.2 * sp.scale;
            ctx.stroke();
          } else {
            const selKey = App.tileKey(sel.q, sel.r);
            const selOwner = ownerIndex[selKey];
            const selK = selOwner ? kingdoms[selOwner] : null;
            const selTile = selK && selK.tiles ? selK.tiles[selKey] : null;
            if (selTile && selTile.type === "barracks") {
              const bRange = App.getBarracksRange ? App.getBarracksRange(selTile.lv || 1) : 2;
              if (App.hexDistance(q, r, sel.q, sel.r) <= bRange) {
                traceHexScreen(pos.x, pos.y, s - 1.5);
                ctx.fillStyle = "rgba(14, 165, 233, 0.22)";
                ctx.fill();
                ctx.strokeStyle = "rgba(56, 189, 248, 0.72)";
                ctx.lineWidth = 1.6 * sp.scale;
                ctx.stroke();
              }
            } else if (selTile && selTile.type === "tower" && App.hexDistance(q, r, sel.q, sel.r) <= 2) {
              traceHexScreen(pos.x, pos.y, s - 1.5);
              ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
              ctx.fill();
              ctx.strokeStyle = "rgba(248, 113, 113, 0.65)";
              ctx.lineWidth = 1.5 * sp.scale;
              ctx.stroke();
            }
          }
        }
      }
    }

    // 1.5 繪製連續城牆橫樑與直立建築精靈（100% 鎖定即時投影中心，任何傾斜角皆無縫銜接）
    if (mode === "2d") {
      if (wallBeams.length > 0) {
        wallBeams.sort((a, b) => a.sortY - b.sortY);
        for (let i = 0; i < wallBeams.length; i++) {
          drawConnectedWallBeam(wallBeams[i].spA, wallBeams[i].spB, mode);
        }
      }
      for (let i = 0; i < buildingDraws.length; i++) {
        const bd = buildingDraws[i];
        ctx.drawImage(
          bd.spr,
          bd.sp.x - BLD_AX * bd.sp.scale,
          bd.sp.y - BLD_AY * bd.sp.scale,
          BLD_W * bd.sp.scale,
          BLD_H * bd.sp.scale
        );
      }
    } else if (wallBeams.length === 0) {
      for (let i = 0; i < buildingDraws.length; i++) {
        const bd = buildingDraws[i];
        ctx.drawImage(
          bd.spr,
          bd.sp.x - BLD_AX * bd.sp.scale,
          bd.sp.y - BLD_AY * bd.sp.scale,
          BLD_W * bd.sp.scale,
          BLD_H * bd.sp.scale
        );
      }
    } else {
      const renderItems = wallBeams.concat(buildingDraws);
      renderItems.sort((a, b) => (a.sortY - b.sortY) || (a.kind - b.kind));
      for (let i = 0; i < renderItems.length; i++) {
        const item = renderItems[i];
        if (item.kind === 0) {
          drawConnectedWallBeam(item.spA, item.spB, mode);
        } else {
          ctx.drawImage(
            item.spr,
            item.sp.x - BLD_AX * item.sp.scale,
            item.sp.y - BLD_AY * item.sp.scale,
            BLD_W * item.sp.scale,
            BLD_H * item.sp.scale
          );
        }
      }
    }

    // 2. 選中箭塔時的射程 2 格指示圈（貼地透視投影）
    if (selectedTowerPos) {
      const rangeR = s * SQRT3 * 2.15;
      const spCenter = worldToScreen(selectedTowerPos.x, selectedTowerPos.y);
      ctx.save();
      ctx.beginPath();
      const segs = 48;
      for (let i = 0; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const p = worldToScreen(
          selectedTowerPos.x + Math.cos(ang) * rangeR,
          selectedTowerPos.y + Math.sin(ang) * rangeR
        );
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.fillStyle = "rgba(239, 68, 68, 0.08)";
      ctx.fill();
      ctx.setLineDash([8 * spCenter.scale, 6 * spCenter.scale]);
      ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
      ctx.lineWidth = 2.2 * spCenter.scale;
      ctx.stroke();
      ctx.restore();
    }

    // 3. 攻城血條、知識護盾環、脈動目標環、行軍路線與雙方實體部隊
    if (siege) {
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      for (let i = 0; i < siegeOverlays.length; i++) {
        const ov = siegeOverlays[i];
        const sp = worldToScreen(ov.x, ov.y);
        drawHpBar(ov.x, ov.y, ov.hp, ov.maxHp, ov.isShielded);

        if (ov.isShielded) {
          traceHexScreen(ov.x, ov.y, s - 3);
          ctx.fillStyle = "rgba(6, 182, 212, 0.14)";
          ctx.fill();
          ctx.strokeStyle = `rgba(6, 182, 212, ${0.32 + pulse * 0.18})`;
          ctx.lineWidth = 7.5 * sp.scale;
          ctx.stroke();
          ctx.strokeStyle = `rgba(6, 182, 212, ${0.8 + pulse * 0.2})`;
          ctx.lineWidth = 3.2 * sp.scale;
          ctx.stroke();

          ctx.save();
          ctx.translate(sp.x, sp.y);
          ctx.scale(sp.scale, sp.scale);
          const sy = -40;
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
          traceHexScreen(ov.x, ov.y, s - 2 + pulse * 3);
          ctx.strokeStyle = ov.isShielded
            ? `rgba(6, 182, 212, ${0.7 + pulse * 0.3})`
            : `rgba(239, 68, 68, ${0.65 + pulse * 0.35})`;
          ctx.lineWidth = 3.5 * sp.scale;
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
      const hasEnemy = !!(enemy && enemy.deployed && enemy.soldiers > 0);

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

        if (Array.isArray(army.path) && army.path.length > 0) {
          const spStart = worldToScreen(ax, ay);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(spStart.x, spStart.y);
          let lastSp = null;
          for (let p = 0; p < army.path.length; p++) {
            const step = army.path[p];
            const stepPos = hexToPixel(step.q, step.r);
            lastSp = worldToScreen(stepPos.x, stepPos.y);
            ctx.lineTo(lastSp.x, lastSp.y);
          }

          const pathScale = lastSp ? (spStart.scale + lastSp.scale) * 0.5 : spStart.scale;
          const dashOff = -((now * 0.025) % 12) * pathScale;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.setLineDash([7 * pathScale, 5 * pathScale]);
          ctx.lineDashOffset = dashOff;
          ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
          ctx.lineWidth = 4 * pathScale;
          ctx.stroke();

          ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
          ctx.lineWidth = 1.6 * pathScale;
          ctx.stroke();

          if (lastSp) {
            const ls = lastSp.scale;
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(245, 158, 11, 0.95)";
            ctx.lineWidth = 2 * ls;
            ctx.beginPath();
            ctx.ellipse(lastSp.x, lastSp.y, 9 * ls, 9 * lastSp.scaleY, 0, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc(lastSp.x, lastSp.y, 2.5 * ls, 0, Math.PI * 2);
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(lastSp.x - 13 * ls, lastSp.y);
            ctx.lineTo(lastSp.x - 6 * ls, lastSp.y);
            ctx.moveTo(lastSp.x + 6 * ls, lastSp.y);
            ctx.lineTo(lastSp.x + 13 * ls, lastSp.y);
            ctx.moveTo(lastSp.x, lastSp.y - 13 * lastSp.scaleY);
            ctx.lineTo(lastSp.x, lastSp.y - 6 * lastSp.scaleY);
            ctx.moveTo(lastSp.x, lastSp.y + 6 * lastSp.scaleY);
            ctx.lineTo(lastSp.x, lastSp.y + 13 * lastSp.scaleY);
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
          now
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
          now
        );
      }
    }

    // 4. 王國首都浮動名牌（深色圓角膠囊 + 左側陣營色圓點）
    if (zoom >= 0.48) {
      ctx.font = "bold 11.5px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      for (let i = 0; i < capitalLabels.length; i++) {
        const lb = capitalLabels[i];
        const sp = worldToScreen(lb.x, lb.y);
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.scale(sp.scale, sp.scale);

        const tw = ctx.measureText(lb.name).width;
        const pw = tw + 24;
        const ph = 19;
        const px = -pw * 0.5;
        const py = lb.yOff - ph * 0.5;

        drawRoundedRect(px, py, pw, ph, 9.5);
        ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
        ctx.fill();
        ctx.strokeStyle = lb.isMine
          ? "rgba(250, 204, 21, 0.78)"
          : lb.isAlly
            ? "rgba(56, 189, 248, 0.72)"
            : "rgba(255, 255, 255, 0.22)";
        ctx.lineWidth = 1.25;
        ctx.stroke();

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

    // 4.5 己方施工倒數膠囊
    if (zoom >= 0.45 && busyLabels.length > 0) {
      ctx.font = "bold 10.5px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      for (let i = 0; i < busyLabels.length; i++) {
        const bl = busyLabels[i];
        const sp = worldToScreen(bl.x, bl.y);
        ctx.save();
        ctx.translate(sp.x, sp.y);
        ctx.scale(sp.scale, sp.scale);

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
    drawEffects(now);

    ctx.restore();
  }

  /* -------------------- 精簡懸停提示框 -------------------- */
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

    const line1 = hasFac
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

  /* -------------------- 互動事件綁定（全面 RAF 合併渲染） -------------------- */
  function bindMapInteractions() {
    if (!canvas) return;

    let dragging = false;
    let moved = false;
    let downX = 0;
    let downY = 0;
    let startCamX = 0;
    let startCamY = 0;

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
      requestRender();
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
        requestRender();
        return;
      }

      if (e.target !== canvas) return;
      const rect = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      const { q, r } = pixelToHex(world.x, world.y);
      const prev = App.state.hovered;
      if (!prev || prev.q !== q || prev.r !== r) {
        App.state.hovered = { q, r };
        requestRender();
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
      requestRender();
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
      requestRender();
    }, { passive: false });

    canvas.addEventListener("touchstart", (e) => {
      if (e.touches.length === 1) {
        const t = e.touches[0];
        dragging = true;
        moved = false;
        pinchDist = 0;
        downX = t.clientX;
        downY = t.clientY;
        startCamX = App.view.x;
        startCamY = App.view.y;
      } else if (e.touches.length >= 2) {
        e.preventDefault();
        dragging = false;
        moved = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist = Math.max(10, Math.hypot(dx, dy));
        pinchZoom = App.view.zoom;
      }
    }, { passive: false });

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
        requestRender();
      } else if (e.touches.length >= 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.max(10, Math.hypot(dx, dy));
        if (pinchDist <= 0) {
          pinchDist = dist;
          pinchZoom = App.view.zoom;
        } else {
          App.view.zoom = Math.max(
            App.CONFIG.ZOOM_MIN,
            Math.min(App.CONFIG.ZOOM_MAX, pinchZoom * (dist / pinchDist))
          );
          requestRender();
        }
      }
    }, { passive: false });

    canvas.addEventListener("touchend", (e) => {
      if (dragging && !moved && e.changedTouches.length === 1 && e.touches.length === 0) {
        const t = e.changedTouches[0];
        handleHexClick(t.clientX, t.clientY);
      }
      if (e.touches.length === 1) {
        pinchDist = 0;
        dragging = true;
        moved = true;
        downX = e.touches[0].clientX;
        downY = e.touches[0].clientY;
        startCamX = App.view.x;
        startCamY = App.view.y;
      } else if (e.touches.length === 0) {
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
  App.getTiltY = getTiltY;
  App.setTiltY = setTiltY;
})(window.HexRealm);

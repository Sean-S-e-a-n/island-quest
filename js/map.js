"use strict";

/* ============================================================
   js/map.js — Polytopia 低多邊形極簡風六角世界畫布引擎
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SQRT3 = Math.sqrt(3);
  const EXTRUDE = 7.5;

  // Pointy-top 六角形單位頂點（角度 -30°, 30°, 90°, 150°, 210°, 270°）
  // 邊 i (v[i] -> v[(i+1)%6]) 精準對應 App.EDGE_DIRS[i]
  const HEX_CORNERS = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    HEX_CORNERS.push({ x: Math.cos(ang), y: Math.sin(ang) });
  }

  // 地形低多邊形色板（明亮日光風格）
  const TERRAIN_PALETTE = {
    grass: {
      top: "#86efac",
      topAlt: "#6ee7b7",
      sideRight: "#22c55e",
      sideLeft: "#4ade80",
      stroke: "rgba(21, 128, 61, 0.16)"
    },
    forest: {
      top: "#34d399",
      topAlt: "#2dd4bf",
      sideRight: "#059669",
      sideLeft: "#10b981",
      stroke: "rgba(6, 95, 70, 0.18)"
    },
    wheat: {
      top: "#fde047",
      topAlt: "#facc15",
      sideRight: "#ca8a04",
      sideLeft: "#eab308",
      stroke: "rgba(161, 98, 7, 0.18)"
    },
    gold_vein: {
      top: "#cbd5e1",
      topAlt: "#e2e8f0",
      sideRight: "#64748b",
      sideLeft: "#94a3b8",
      stroke: "rgba(51, 65, 85, 0.2)"
    },
    water: {
      top: "#38bdf8",
      topAlt: "#0ea5e9",
      stroke: "rgba(2, 132, 199, 0.18)"
    }
  };

  let canvas = null;
  let ctx = null;
  let rafId = 0;
  let animLoopRunning = false;
  let lastAnimDraw = 0;
  let effects = [];
  let terrainCache = new Map();
  let rgbaCache = new Map();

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
    return {
      x: (sx - App.view.w * 0.5) / App.view.zoom + App.view.x,
      y: (sy - App.view.h * 0.5) / App.view.zoom + App.view.y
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

  /* -------------------- 海洋背景與波紋 -------------------- */
  function drawOceanBackground(minX, maxX, minY, maxY, now) {
    ctx.fillStyle = "#bae6fd";
    ctx.fillRect(minX - 60, minY - 60, (maxX - minX) + 120, (maxY - minY) + 120);

    // 幾何波紋線（依世界座標固定，平緩微動）
    const stepX = 110;
    const stepY = 76;
    const startX = Math.floor(minX / stepX) * stepX;
    const startY = Math.floor(minY / stepY) * stepY;
    const drift = Math.sin(now * 0.0012) * 5;

    ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let y = startY; y <= maxY + stepY; y += stepY) {
      const rowOffset = (Math.round(y / stepY) & 1) ? stepX * 0.5 : 0;
      for (let x = startX; x <= maxX + stepX; x += stepX) {
        const wx = x + rowOffset + drift;
        ctx.moveTo(wx - 16, y);
        ctx.lineTo(wx - 6, y - 4);
        ctx.lineTo(wx + 4, y);
        ctx.lineTo(wx + 14, y - 4);
      }
    }
    ctx.stroke();
  }

  /* -------------------- 3D 低多邊形六角格塊 -------------------- */
  function drawWaterTile(cx, cy, s, h) {
    const r = s - 0.6;
    const pal = TERRAIN_PALETTE.water;
    // 水面略低於陸地頂面，凸顯陸地立體厚度
    const wy = cy + 3;
    traceHex(cx, wy, r);
    ctx.fillStyle = (h & 1) ? pal.top : "#29b6f6";
    ctx.fill();
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 幾何亮面波紋
    if ((h % 3) === 0) {
      ctx.strokeStyle = "rgba(224, 242, 254, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx - 10, wy - 2);
      ctx.lineTo(cx - 2, wy - 5);
      ctx.lineTo(cx + 6, wy - 2);
      ctx.stroke();
    }
  }

  function drawLandPrism(cx, cy, s, terrain, h, hasFacility) {
    const r = s - 0.8;
    const pal = TERRAIN_PALETTE[terrain] || TERRAIN_PALETTE.grass;

    // 計算 6 個頂點
    const v = [];
    for (let i = 0; i < 6; i++) {
      v.push({
        x: cx + HEX_CORNERS[i].x * r,
        y: cy + HEX_CORNERS[i].y * r
      });
    }

    // 3D 立體側面：右下邊 (v1->v2) 與左下邊 (v2->v3)
    // 右下暗面
    ctx.beginPath();
    ctx.moveTo(v[1].x, v[1].y);
    ctx.lineTo(v[2].x, v[2].y);
    ctx.lineTo(v[2].x, v[2].y + EXTRUDE);
    ctx.lineTo(v[1].x, v[1].y + EXTRUDE);
    ctx.closePath();
    ctx.fillStyle = pal.sideRight;
    ctx.fill();

    // 左下中明面
    ctx.beginPath();
    ctx.moveTo(v[2].x, v[2].y);
    ctx.lineTo(v[3].x, v[3].y);
    ctx.lineTo(v[3].x, v[3].y + EXTRUDE);
    ctx.lineTo(v[2].x, v[2].y + EXTRUDE);
    ctx.closePath();
    ctx.fillStyle = pal.sideLeft;
    ctx.fill();

    // 頂面
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(v[i].x, v[i].y);
    ctx.closePath();
    ctx.fillStyle = (h % 5 === 0) ? pal.topAlt : pal.top;
    ctx.fill();

    // 左上高光邊緣（日光感）
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(v[3].x, v[3].y);
    ctx.lineTo(v[4].x, v[4].y);
    ctx.lineTo(v[5].x, v[5].y);
    ctx.lineTo(v[0].x, v[0].y);
    ctx.stroke();

    // 細緻外框
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(v[0].x, v[0].y);
    for (let i = 1; i < 6; i++) ctx.lineTo(v[i].x, v[i].y);
    ctx.closePath();
    ctx.stroke();

    // 地貌低多邊形裝飾（無建築時完整呈現，有建築時退至邊緣或省略）
    if (terrain === "forest" && !hasFacility) {
      drawPineTree(cx - 11, cy + 4, 0.9);
      drawPineTree(cx + 10, cy + 7, 0.85);
      drawPineTree(cx + 1, cy - 6, 1.05);
    } else if (terrain === "wheat" && !hasFacility) {
      drawWheatTufts(cx, cy);
    } else if (terrain === "gold_vein" && !hasFacility) {
      drawGoldCrystals(cx, cy);
    } else if (terrain === "grass" && !hasFacility && (h % 3 === 0)) {
      // 微小花草點綴
      ctx.fillStyle = "#16a34a";
      ctx.beginPath();
      ctx.arc(cx - 9, cy + 4, 2, 0, Math.PI * 2);
      ctx.arc(cx + 11, cy - 5, 1.8, 0, Math.PI * 2);
      ctx.fill();
      if (h % 6 === 0) {
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(cx + 8, cy + 8, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawPineTree(x, y, sc) {
    // 樹幹
    ctx.fillStyle = "#78350f";
    ctx.fillRect(x - 1.8 * sc, y + 1 * sc, 3.6 * sc, 5 * sc);
    // 左亮面三角
    ctx.fillStyle = "#10b981";
    ctx.beginPath();
    ctx.moveTo(x, y - 14 * sc);
    ctx.lineTo(x - 8 * sc, y + 2 * sc);
    ctx.lineTo(x, y + 2 * sc);
    ctx.closePath();
    ctx.fill();
    // 右暗面三角
    ctx.fillStyle = "#047857";
    ctx.beginPath();
    ctx.moveTo(x, y - 14 * sc);
    ctx.lineTo(x + 8 * sc, y + 2 * sc);
    ctx.lineTo(x, y + 2 * sc);
    ctx.closePath();
    ctx.fill();
  }

  function drawWheatTufts(cx, cy) {
    ctx.strokeStyle = "#ca8a04";
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    const offsets = [
      [-12, -4], [-4, -8], [6, -6],
      [-10, 6], [0, 3], [10, 5]
    ];
    for (let i = 0; i < offsets.length; i++) {
      const ox = cx + offsets[i][0];
      const oy = cy + offsets[i][1];
      ctx.beginPath();
      ctx.moveTo(ox, oy + 4);
      ctx.lineTo(ox - 2, oy - 3);
      ctx.moveTo(ox, oy + 4);
      ctx.lineTo(ox + 2.5, oy - 2);
      ctx.stroke();
    }
  }

  function drawGoldCrystals(cx, cy) {
    // 主金晶體
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx - 7, cy + 4);
    ctx.lineTo(cx, cy + 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#d97706";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx + 8, cy + 3);
    ctx.lineTo(cx, cy + 8);
    ctx.closePath();
    ctx.fill();

    // 左小晶體
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.moveTo(cx - 11, cy - 4);
    ctx.lineTo(cx - 15, cy + 6);
    ctx.lineTo(cx - 7, cy + 6);
    ctx.closePath();
    ctx.fill();

    // 右小晶體
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath();
    ctx.moveTo(cx + 11, cy - 2);
    ctx.lineTo(cx + 7, cy + 7);
    ctx.lineTo(cx + 15, cy + 6);
    ctx.closePath();
    ctx.fill();
  }

  /* -------------------- 低多邊形王國建築 -------------------- */
  function drawFacility(cx, cy, tileData, bannerColor, now) {
    const type = tileData.type;
    const lv = Math.max(1, Number(tileData.lv) || 1);
    const col = bannerColor || "#2563eb";

    ctx.save();
    switch (type) {
      case "capital": {
        // 陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 12, 20, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        // 主堡白石城座
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(cx - 15, cy - 6, 30, 18);
        // 右側陰影牆面
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx + 2, cy - 6, 13, 18);

        // 左右角塔
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 19, cy - 12, 8, 22);
        ctx.fillStyle = "#e2e8f0";
        ctx.fillRect(cx + 11, cy - 12, 8, 22);

        // 城垛
        ctx.fillStyle = "#ffffff";
        for (let bx = -19; bx <= 15; bx += 6) {
          ctx.fillRect(cx + bx, cy - 15, 4, 3);
        }

        // 尖頂主樓
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 26);
        ctx.lineTo(cx - 11, cy - 10);
        ctx.lineTo(cx + 11, cy - 10);
        ctx.closePath();
        ctx.fill();

        // 拱門
        ctx.fillStyle = "#451a03";
        ctx.beginPath();
        ctx.arc(cx, cy + 12, 5, Math.PI, 0);
        ctx.fill();

        // 飄揚王旗
        const wave = Math.sin(now * 0.005) * 2;
        ctx.strokeStyle = "#475569";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 26);
        ctx.lineTo(cx, cy - 36);
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 36);
        ctx.lineTo(cx + 12, cy - 33 + wave);
        ctx.lineTo(cx, cy - 29);
        ctx.closePath();
        ctx.fill();

        // 皇冠標記
        ctx.font = "13px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("👑", cx, cy - 18);
        break;
      }

      case "wall": {
        // 白石城牆防線
        ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
        ctx.fillRect(cx - 19, cy + 7, 38, 6);

        ctx.fillStyle = "#f1f5f9";
        ctx.fillRect(cx - 18, cy - 6, 36, 15);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(cx + 4, cy - 6, 14, 15);

        // 城垛
        ctx.fillStyle = "#ffffff";
        for (let i = 0; i < 4; i++) {
          ctx.fillRect(cx - 18 + i * 10, cy - 11, 6, 5);
        }
        // 石磚接縫線
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - 18, cy + 1);
        ctx.lineTo(cx + 18, cy + 1);
        ctx.stroke();
        break;
      }

      case "tower": {
        // 陰影
        ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 11, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        // 高聳白石塔身
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.moveTo(cx - 9, cy + 11);
        ctx.lineTo(cx - 7, cy - 13);
        ctx.lineTo(cx + 7, cy - 13);
        ctx.lineTo(cx + 9, cy + 11);
        ctx.closePath();
        ctx.fill();

        // 右半陰影
        ctx.fillStyle = "#cbd5e1";
        ctx.beginPath();
        ctx.moveTo(cx, cy + 11);
        ctx.lineTo(cx, cy - 13);
        ctx.lineTo(cx + 7, cy - 13);
        ctx.lineTo(cx + 9, cy + 11);
        ctx.closePath();
        ctx.fill();

        // 塔頂平台
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(cx - 10, cy - 17, 20, 5);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 26);
        ctx.lineTo(cx - 9, cy - 17);
        ctx.lineTo(cx + 9, cy - 17);
        ctx.closePath();
        ctx.fill();

        // 射擊孔
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(cx - 1.5, cy - 8, 3, 7);
        break;
      }

      case "house": {
        // 兩棟可愛斜頂民宅
        const drawCottage = (ox, oy, sc) => {
          ctx.fillStyle = "#fef3c7";
          ctx.fillRect(ox - 8 * sc, oy - 3 * sc, 16 * sc, 11 * sc);
          ctx.fillStyle = "#fde68a";
          ctx.fillRect(ox, oy - 3 * sc, 8 * sc, 11 * sc);
          ctx.fillStyle = "#ea580c";
          ctx.beginPath();
          ctx.moveTo(ox, oy - 12 * sc);
          ctx.lineTo(ox - 10 * sc, oy - 2 * sc);
          ctx.lineTo(ox + 10 * sc, oy - 2 * sc);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = "#78350f";
          ctx.fillRect(ox - 2 * sc, oy + 2 * sc, 4 * sc, 6 * sc);
        };
        drawCottage(cx - 7, cy + 2, 0.85);
        drawCottage(cx + 8, cy + 5, 0.95);
        break;
      }

      case "farm": {
        // 金黃田畦
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 2.4;
        for (let row = -6; row <= 8; row += 5) {
          ctx.beginPath();
          ctx.moveTo(cx - 16, cy + row);
          ctx.lineTo(cx + 6, cy + row + 3);
          ctx.stroke();
        }
        // 迷你風車
        const wx = cx + 10;
        const wy = cy - 2;
        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.moveTo(wx - 5, wy + 10);
        ctx.lineTo(wx - 3, wy - 6);
        ctx.lineTo(wx + 3, wy - 6);
        ctx.lineTo(wx + 5, wy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#dc2626";
        ctx.beginPath();
        ctx.arc(wx, wy - 6, 3.5, Math.PI, 0);
        ctx.fill();
        // 風車葉片旋轉
        ctx.save();
        ctx.translate(wx, wy - 5);
        ctx.rotate((now * 0.0018) % (Math.PI * 2));
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.moveTo(0, -8);
        ctx.lineTo(0, 8);
        ctx.stroke();
        ctx.restore();
        break;
      }

      case "mine": {
        // 石山與礦坑拱門
        ctx.fillStyle = "#94a3b8";
        ctx.beginPath();
        ctx.moveTo(cx - 17, cy + 10);
        ctx.lineTo(cx - 4, cy - 11);
        ctx.lineTo(cx + 17, cy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#64748b";
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 11);
        ctx.lineTo(cx + 17, cy + 10);
        ctx.lineTo(cx + 1, cy + 10);
        ctx.closePath();
        ctx.fill();
        // 坑洞
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.arc(cx - 2, cy + 10, 6, Math.PI, 0);
        ctx.fill();
        // 金礦車
        ctx.fillStyle = "#fbbf24";
        ctx.beginPath();
        ctx.arc(cx + 9, cy + 7, 4.5, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = "#78350f";
        ctx.fillRect(cx + 4, cy + 7, 10, 4);
        break;
      }

      case "barracks": {
        // 軍營帳篷
        ctx.fillStyle = "rgba(15, 23, 42, 0.16)";
        ctx.beginPath();
        ctx.ellipse(cx, cy + 10, 17, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#f8fafc";
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx - 16, cy + 9);
        ctx.lineTo(cx + 16, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 帳頂王國色條紋
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx - 8, cy + 9);
        ctx.lineTo(cx + 8, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 入口
        ctx.fillStyle = "#1e293b";
        ctx.beginPath();
        ctx.moveTo(cx, cy - 2);
        ctx.lineTo(cx - 4, cy + 9);
        ctx.lineTo(cx + 4, cy + 9);
        ctx.closePath();
        ctx.fill();

        // 旗幟與劍徽
        ctx.font = "12px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("⚔️", cx, cy - 17);
        break;
      }

      default: {
        const meta = App.FACILITIES[type];
        if (meta) {
          ctx.font = "18px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(meta.icon, cx, cy - 2);
        }
        break;
      }
    }

    // 等級星星膠囊（整齊位於建築下方）
    const stars = "★".repeat(Math.min(3, lv));
    const pillW = 10 + lv * 8;
    const pillY = cy + 13;
    drawRoundedRect(cx - pillW * 0.5, pillY, pillW, 12, 6);
    ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
    ctx.fill();
    ctx.font = "bold 9px sans-serif";
    ctx.fillStyle = "#fde047";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(stars, cx, pillY + 6.5);

    ctx.restore();
  }

  /* -------------------- 攻城血條與斷垣殘壁 -------------------- */
  function drawBrokenTile(cx, cy) {
    // 廢墟碎石
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy + 6);
    ctx.lineTo(cx - 6, cy - 3);
    ctx.lineTo(cx + 2, cy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.beginPath();
    ctx.moveTo(cx + 1, cy + 7);
    ctx.lineTo(cx + 8, cy - 1);
    ctx.lineTo(cx + 14, cy + 7);
    ctx.closePath();
    ctx.fill();
    // 佔領旗
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🚩", cx, cy - 8);
  }

  function drawHpBar(cx, cy, hp, maxHp, isShielded = false) {
    const w = 38;
    const h = 6;
    const x = cx - w * 0.5;
    const y = cy - 28;
    const ratio = Math.max(0, Math.min(1, maxHp > 0 ? hp / maxHp : 0));

    ctx.fillStyle = "rgba(15, 23, 42, 0.8)";
    drawRoundedRect(x - 1, y - 1, w + 2, h + 2, 3);
    ctx.fill();

    ctx.fillStyle = isShielded
      ? "#06b6d4"
      : (ratio > 0.55 ? "#22c55e" : ratio > 0.25 ? "#f59e0b" : "#ef4444");
    if (ratio > 0) {
      drawRoundedRect(x, y, Math.max(3, w * ratio), h, 2);
      ctx.fill();
    }
  }

  /* -------------------- 士兵小隊繪製 (Polytopia 低多邊形風格) -------------------- */
  const SQUAD_FORMATIONS = {
    3: [
      { x: 0, y: -5 },
      { x: -9, y: 4 },
      { x: 9, y: 4 }
    ],
    4: [
      { x: -6, y: -5 },
      { x: 6, y: -5 },
      { x: -9, y: 5 },
      { x: 9, y: 5 }
    ],
    5: [
      { x: 0, y: -7 },
      { x: -10, y: -1 },
      { x: 10, y: -1 },
      { x: -6, y: 7 },
      { x: 6, y: 7 }
    ]
  };

  function drawSoldierSquad(cx, cy, count, bannerColor, isEnemy, state, now) {
    if (!count || count <= 0) return;

    const squadSize = count >= 26 ? 5 : count >= 11 ? 4 : 3;
    const formation = SQUAD_FORMATIONS[squadSize];
    const dir = isEnemy ? -1 : 1;
    const isCombat = state === "clashing" || state === "sieging";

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

      const wx = cx + off.x + dx;
      const wy = cy + off.y + dy;
      const groundY = cy + off.y + 5;

      // 地面陰影橢圓
      ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
      ctx.beginPath();
      ctx.ellipse(wx, groundY, 4.4, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // 銀色長矛
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(wx + 2.5 * dir, wy + 3);
      ctx.lineTo(wx + 6.5 * dir, wy - 10.5);
      ctx.stroke();

      // 矛尖
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.arc(wx + 6.5 * dir, wy - 10.5, 1.3, 0, Math.PI * 2);
      ctx.fill();

      // 戰袍三角形（陣營色）
      ctx.fillStyle = bannerColor;
      ctx.beginPath();
      ctx.moveTo(wx, wy - 5.2);
      ctx.lineTo(wx - 4.4, wy + 4.4);
      ctx.lineTo(wx + 4.4, wy + 4.4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.72)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // 銀色盾牌
      ctx.fillStyle = "#cbd5e1";
      ctx.beginPath();
      ctx.ellipse(wx - 3.3 * dir, wy + 0.6, 2.3, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // 頭部（膚色）
      ctx.fillStyle = "#fde68a";
      ctx.beginPath();
      ctx.arc(wx, wy - 7.2, 3.0, 0, Math.PI * 2);
      ctx.fill();

      // 頭盔上半圓
      ctx.fillStyle = isEnemy ? "#64748b" : "#e2e8f0";
      ctx.beginPath();
      ctx.arc(wx, wy - 7.5, 3.1, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.7)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // 兵力膠囊徽章
    const label = (isEnemy ? "🛡️ " : "⚔️ ") + count;
    ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
    const tw = ctx.measureText(label).width;
    const pw = Math.max(32, tw + 10);
    const ph = 15;
    const badgeY = cy - 23;

    drawRoundedRect(cx - pw * 0.5, badgeY - ph * 0.5, pw, ph, 7.5);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.fill();
    ctx.strokeStyle = bannerColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, cx, badgeY + 0.5);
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
        const px = ef.from.x + (ef.to.x - ef.from.x) * t;
        const arc = Math.sin(t * Math.PI) * 34;
        const py = ef.from.y + (ef.to.y - ef.from.y) * t - arc;
        const prevT = Math.max(0, t - 0.12);
        const bx = ef.from.x + (ef.to.x - ef.from.x) * prevT;
        const by = ef.from.y + (ef.to.y - ef.from.y) * prevT - Math.sin(prevT * Math.PI) * 34;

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
          ctx.moveTo(ef.to.x - 10, ef.to.y - 160);
          ctx.lineTo(ef.to.x + 8, ef.to.y - 95);
          ctx.lineTo(ef.to.x - 6, ef.to.y - 45);
          ctx.lineTo(ef.to.x, ef.to.y);
          ctx.stroke();

          ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        // 擴散光環
        const ringR = 10 + t * 48;
        ctx.strokeStyle = `rgba(249, 115, 22, ${1 - t})`;
        ctx.lineWidth = 4 * (1 - t);
        ctx.beginPath();
        ctx.arc(ef.to.x, ef.to.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
      } else if (ef.type === "reinforce") {
        // 增援光柱
        const alpha = Math.sin(t * Math.PI);
        const grad = ctx.createLinearGradient(ef.to.x, ef.to.y - 90, ef.to.x, ef.to.y + 10);
        grad.addColorStop(0, "rgba(56, 189, 248, 0)");
        grad.addColorStop(1, `rgba(16, 185, 129, ${alpha * 0.7})`);
        ctx.fillStyle = grad;
        ctx.fillRect(ef.to.x - 14, ef.to.y - 90, 28, 100);

        if (ef.text) {
          ctx.globalAlpha = Math.min(1, (1 - t) * 1.5);
          ctx.font = "bold 15px sans-serif";
          ctx.textAlign = "center";
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
          ctx.strokeText(ef.text, ef.to.x, ef.to.y - 14 - t * 34);
          ctx.fillStyle = "#6ee7b7";
          ctx.fillText(ef.text, ef.to.x, ef.to.y - 14 - t * 34);
        }
      } else if (ef.type === "clash") {
        // 軍隊交鋒金白火花與快閃衝擊環（零 shadowBlur）
        const mx = (ef.from.x + ef.to.x) * 0.5;
        const my = (ef.from.y + ef.to.y) * 0.5;
        const fade = 1 - t;

        // 快閃衝擊環
        const ringR = 5 + t * 24;
        ctx.strokeStyle = `rgba(254, 240, 138, ${fade * 0.9})`;
        ctx.lineWidth = 2.8 * fade;
        ctx.beginPath();
        ctx.arc(mx, my, ringR, 0, Math.PI * 2);
        ctx.stroke();

        // 交叉劍光閃爍（前半段）
        if (t < 0.55) {
          const cf = 1 - t / 0.55;
          const len = 7 + t * 12;
          ctx.lineCap = "round";
          ctx.strokeStyle = `rgba(255, 255, 255, ${cf})`;
          ctx.lineWidth = 2.4 * cf;
          ctx.beginPath();
          ctx.moveTo(mx - len, my - len);
          ctx.lineTo(mx + len, my + len);
          ctx.moveTo(mx + len, my - len);
          ctx.lineTo(mx - len, my + len);
          ctx.stroke();
        }

        // 6 道銳利放射火花
        const rInner = 4 + t * 12;
        const rOuter = 11 + t * 26;
        ctx.lineCap = "round";
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI) / 3 + 0.35;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const x0 = mx + ca * rInner;
          const y0 = my + sa * rInner;
          const x1 = mx + ca * rOuter;
          const y1 = my + sa * rOuter;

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
          ctx.lineTo(mx + ca * (rInner + (rOuter - rInner) * 0.65), my + sa * (rInner + (rOuter - rInner) * 0.65));
          ctx.stroke();
        }
      } else if (ef.type === "float") {
        const yOff = -16 - t * 42;
        ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
        ctx.font = "bold 16px sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
        ctx.strokeText(ef.text, ef.to.x, ef.to.y + yOff);
        ctx.fillStyle = ef.text.startsWith("-") ? "#fca5a5" : "#fde047";
        ctx.fillText(ef.text, ef.to.x, ef.to.y + yOff);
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
    const s = App.CONFIG.HEX_SIZE;
    const R = App.CONFIG.WORLD_RADIUS;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 轉換至世界座標
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);

    // 計算可見世界邊界（視錐剔除）
    const pad = s * 2.5;
    const minX = camX - (w * 0.5) / zoom - pad;
    const maxX = camX + (w * 0.5) / zoom + pad;
    const minY = camY - (h * 0.5) / zoom - pad;
    const maxY = camY + (h * 0.5) / zoom + pad;

    drawOceanBackground(minX, maxX, minY, maxY, now);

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

    // 暫存需要最後繪製的頂層標記（首都標籤、攻城血條）
    const capitalLabels = [];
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
          drawWaterTile(pos.x, pos.y, s, h32);
          continue;
        }

        const ownerId = tileOwner[key] || null;
        const ownerKingdom = ownerId ? kingdoms[ownerId] : null;
        const tileData = (ownerKingdom && ownerKingdom.tiles) ? ownerKingdom.tiles[key] : null;
        const hasFacility = !!(tileData && tileData.type);

        // 繪製 3D 陸地稜柱
        drawLandPrism(pos.x, pos.y, s, terrain, h32, hasFacility);

        // 王國領地染色與外框邊界
        if (ownerId && ownerKingdom) {
          const bannerCol = ownerKingdom.banner_color || "#2563eb";
          const isMine = ownerId === myId;
          const isSiegeTarget = siege && ownerId === siegeTargetOwner;

          traceHex(pos.x, pos.y, s - 1);
          ctx.fillStyle = hexToRgba(bannerCol, isMine ? 0.2 : 0.16);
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
                ctx.strokeStyle = "rgba(16, 185, 129, 0.35)";
                ctx.lineWidth = 7.5;
                ctx.stroke();
              }
              ctx.strokeStyle = bannerCol;
              ctx.lineWidth = isMine ? 4.0 : 3.2;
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
              drawBrokenTile(pos.x, pos.y);
            } else {
              drawFacility(pos.x, pos.y, tileData, bannerCol, now);
            }

            if (tileData.type === "capital") {
              capitalLabels.push({
                x: pos.x,
                y: pos.y - 42,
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
            ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.strokeStyle = "rgba(16, 185, 129, 0.7)";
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
        drawHpBar(ov.x, ov.y, ov.hp, ov.maxHp, ov.isShielded);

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

          ctx.font = "15px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("🛡️", ov.x, ov.y - 39);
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
      // 不在 renderMap() 內重複排程，避免任何重入分裂；由 startSiege / spawnSiegeEffect 啟動單一迴圈
    }

    // 4. 王國首都漂浮名牌
    if (zoom >= 0.48) {
      ctx.font = "bold 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let i = 0; i < capitalLabels.length; i++) {
        const lb = capitalLabels[i];
        const prefix = lb.isMine ? "⭐ " : lb.isAlly ? "🤝 " : "";
        const text = prefix + lb.name;
        const tw = ctx.measureText(text).width;
        const pw = tw + 16;
        const ph = 20;

        drawRoundedRect(lb.x - pw * 0.5, lb.y - ph * 0.5, pw, ph, 10);
        ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
        ctx.fill();
        ctx.strokeStyle = lb.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.fillText(text, lb.x, lb.y + 0.5);
      }
    }

    // 5. 攻城動畫特效
    drawEffects(now);

    ctx.restore();
  }

  /* -------------------- 懸停提示框 -------------------- */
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

    let html = `<div><b>${tMeta.icon} ${App.esc(tMeta.name)}</b> <small>(${q}, ${r})</small></div>`;

    if (ownerId && ownerKingdom) {
      const kName = App.esc(ownerKingdom.kingdom_name || ownerKingdom.name || "王國");
      const isMine = ownerId === App.state.playerId;
      const isAlly = App.isAlly(ownerId);
      const badge = isMine ? "⭐ 我的王國" : isAlly ? "🤝 同盟國" : "🏰 他國領地";
      html += `<div>${badge}：<b>${kName}</b></div>`;
      if (tileData && tileData.type && App.FACILITIES[tileData.type]) {
        const f = App.FACILITIES[tileData.type];
        html += `<div>${f.icon} ${App.esc(f.name)} Lv.${tileData.lv || 1}</div>`;
      }
    } else if (terrain !== "water") {
      // 檢查是否鄰接我方王國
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
      html += canExpand
        ? `<div style="color:#059669;font-weight:700">🚩 可擴張荒地（點擊佔領）</div>`
        : `<div style="opacity:0.78">無主荒地</div>`;
    }

    tip.innerHTML = html;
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
        App.view.x = startCamX - dx / App.view.zoom;
        App.view.y = startCamY - dy / App.view.zoom;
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
        App.view.x = startCamX - dx / App.view.zoom;
        App.view.y = startCamY - dy / App.view.zoom;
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
})(window.HexRealm);

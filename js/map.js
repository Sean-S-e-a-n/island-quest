"use strict";

/* ============================================================
   js/map.js — 星域地形決定性生成與 Canvas 科幻深空星圖渲染
============================================================ */
(function (App) {
  const { CONFIG, EDGE_DIRS, NEON_PALETTES, state } = App;

  let canvas = null;
  let ctx = null;
  const view = { x: 0, y: 0, scale: 1 };
  let cells = [];
  let stars = [];

  App.view = view;

  // 生成星團中心
  const ISLAND_CENTERS = [];
  for (let qi = 0; qi < 6; qi++) {
    for (let ri = 0; ri < 6; ri++) {
      ISLAND_CENTERS.push({ q: -37 + qi * 15, r: -37 + ri * 15 });
    }
  }

  function hash32(q, r, seed = CONFIG.WORLD_SEED) {
    let x = (Math.imul(q | 0, 374761393) + Math.imul(r | 0, 668265263) + seed) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return (x ^ (x >>> 16)) >>> 0;
  }

  function pointSegmentDistance(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
    if (!l) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  App.isLand = function (q, r) {
    const half = CONFIG.WORLD_SIZE / 2;
    if (q < -half || q >= half || r < -half || r >= half) return false;
    for (const c of ISLAND_CENTERS) {
      const dq = q - c.q, dr = r - c.r;
      const dist = Math.hypot(dq * 1.05 + dr * 0.18, dr * 0.98);
      const noise = ((hash32(q, r) % 1000) / 1000 - 0.5) * 1.35;
      if (dist < 4.45 + noise) return true;
    }
    for (let qi = 0; qi < 6; qi++) {
      for (let ri = 0; ri < 6; ri++) {
        const c = ISLAND_CENTERS[qi * 6 + ri];
        if (qi < 5) {
          const n = ISLAND_CENTERS[(qi + 1) * 6 + ri];
          if (pointSegmentDistance(q, r, c.q, c.r, n.q, n.r) < 0.78) return true;
        }
        if (ri < 5) {
          const n = ISLAND_CENTERS[qi * 6 + ri + 1];
          if (pointSegmentDistance(q, r, c.q, c.r, n.q, n.r) < 0.78) return true;
        }
      }
    }
    return false;
  };

  App.baseTile = function (q, r) {
    const h = hash32(q, r), terrain = h % 23;
    const type =
      terrain < 3 ? "asteroid"
      : terrain < 6 ? "crystal"
      : terrain === 11 ? "core"
      : "habitable";
    const enemy = h % 31 === 0;
    return {
      q, r, type,
      owner: enemy ? "enemy" : "neutral",
      hp: enemy ? CONFIG.ENEMY_START_HP : 1,
      def: 0,
      flag: false,
      building: null
    };
  };

  App.tileKey = (q, r) => `${q}_${r}`;

  App.getTile = function (q, r) {
    if (!App.isLand(q, r)) return null;
    const base = App.baseTile(q, r);
    const saved = App.remoteTiles[App.tileKey(q, r)];
    if (!saved) return base;
    const merged = { ...base, ...saved, q, r };
    if (!["habitable", "asteroid", "crystal", "core"].includes(merged.type)) {
      merged.type = base.type;
    }
    merged.ownerId = merged.ownerId || (merged.owner === "player" ? merged.updatedBy : null);
    merged.isMine = merged.owner === "player" && merged.ownerId === state.playerId;
    return merged;
  };

  App.getPlayerDisplayName = function (ownerId) {
    if (!ownerId) return "未知指揮官";
    if (ownerId === state.playerId) return state.name || state.username;
    const info = App.remotePlayers[ownerId];
    return info?.name || `指揮官 ${String(ownerId).slice(0, 4)}`;
  };

  App.getPlayerClassName = function (ownerId) {
    if (!ownerId) return "未分班";
    if (ownerId === state.playerId) return state.className || "未分班";
    return App.remotePlayers[ownerId]?.className || "未分班";
  };

  App.getPaletteForTile = function (cell) {
    if (cell.owner === "enemy") {
      return { fill: "#571620", border: "#fb7185", glow: "rgba(251,113,133,0.4)", badge: "#be123c" };
    }
    if (cell.owner === "player") {
      const ownerId = cell.ownerId || cell.updatedBy;
      if (state.viewMode === "class") {
        const cls = App.getPlayerClassName(ownerId);
        if (cls && cls === (state.className || "未分班")) {
          return { fill: "#134e30", border: "#4ade80", glow: "rgba(74,222,128,0.45)", badge: "#15803d" };
        }
        return NEON_PALETTES[App.hashString(`cls:${cls}`) % NEON_PALETTES.length];
      }
      if (ownerId === state.playerId) {
        return { fill: "#124e32", border: "#4ade80", glow: "rgba(74,222,128,0.5)", badge: "#16a34a" };
      }
      return NEON_PALETTES[App.hashString(String(ownerId)) % NEON_PALETTES.length];
    }
    return null;
  };

  function getGroupKey(cell) {
    if (!cell) return null;
    if (cell.owner === "player") {
      const ownerId = cell.ownerId || cell.updatedBy || "";
      if (state.viewMode === "class") return `cls:${App.getPlayerClassName(ownerId)}`;
      return `p:${ownerId}`;
    }
    if (cell.owner === "enemy") return "enemy";
    return "neutral";
  }

  // 計算此星區受「認知干擾塔」保護的額外答題數（己方範圍 1 格內，最多 +2）
  App.getJammerBonusForTile = function (cell) {
    if (!cell || cell.owner !== "player") return 0;
    const ownerId = cell.ownerId || cell.updatedBy;
    let count = 0;
    for (const [dq, dr] of [[0, 0], ...EDGE_DIRS]) {
      const nb = App.getTile(cell.q + dq, cell.r + dr);
      if (nb && nb.owner === "player" && (nb.ownerId || nb.updatedBy) === ownerId && nb.building === "jammer") {
        count++;
      }
    }
    return Math.min(CONFIG.MAX_JAMMER_EXTRA_QUESTIONS, count);
  };

  // 檢查此星區是否位於敵方（非盟友）軌道脈衝砲 2 格射程內
  App.isUnderEnemyTurret = function (cell) {
    if (!cell || cell.owner !== "player") return false;
    const targetOwner = cell.ownerId || cell.updatedBy;
    for (const t of Object.values(App.remoteTiles)) {
      if (!t || t.owner !== "player" || t.building !== "turret") continue;
      const turretOwner = t.ownerId || t.updatedBy;
      if (!turretOwner || turretOwner === targetOwner) continue;
      if (targetOwner === state.playerId && App.isAlly(turretOwner)) continue;
      if (App.hexDistance(cell.q, cell.r, t.q, t.r) <= 2) return true;
    }
    return false;
  };

  App.isAdjacentToMe = function (cell) {
    return EDGE_DIRS.some(([dq, dr]) => {
      const nb = App.getTile(cell.q + dq, cell.r + dr);
      return nb && nb.owner === "player" && (nb.ownerId || nb.updatedBy) === state.playerId;
    });
  };

  App.hexXY = function (q, r) {
    const s = CONFIG.HEX_SIZE;
    return { x: s * Math.sqrt(3) * (q + r / 2), y: s * 1.5 * r };
  };

  function poly(x, y, size) {
    const p = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 180) * (60 * i - 30);
      p.push([x + size * Math.cos(a), y + size * Math.sin(a)]);
    }
    return p;
  }

  function pathPoly(points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function drawLabelPill(x, y, text, bg, border, fg = "#fff") {
    ctx.save();
    ctx.font = "800 10.5px system-ui, 'Noto Sans TC', sans-serif";
    const w = Math.max(34, ctx.measureText(text).width + 13);
    const h = 18;
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 9);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y + 0.5);
    ctx.restore();
  }

  function drawSpaceBackdrop(w, h) {
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    bg.addColorStop(0, "#0b1a38");
    bg.addColorStop(0.55, "#060d20");
    bg.addColorStop(1, "#020510");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 柔和星雲光暈
    const nebulae = [
      [w * 0.22, h * 0.28, 260, "rgba(56, 189, 248, 0.09)"],
      [w * 0.78, h * 0.65, 320, "rgba(139, 92, 246, 0.09)"],
      [w * 0.65, h * 0.2, 220, "rgba(16, 185, 129, 0.06)"]
    ];
    for (const [nx, ny, nr, col] of nebulae) {
      const g = ctx.createRadialGradient(nx, ny, 10, nx, ny, nr);
      g.addColorStop(0, col);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(nx - nr, ny - nr, nr * 2, nr * 2);
    }

    // 極細星圖座標線
    ctx.save();
    ctx.strokeStyle = "rgba(56, 189, 248, 0.045)";
    ctx.lineWidth = 1;
    const step = 90;
    const ox = ((view.x * 0.25) % step + step) % step;
    const oy = ((view.y * 0.25) % step + step) % step;
    ctx.beginPath();
    for (let x = ox; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
    for (let y = oy; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    ctx.restore();

    // 星空微光星點
    if (stars.length === 0) {
      for (let i = 0; i < 160; i++) {
        stars.push({
          rx: ((i * 733 + 19) % 1000) / 1000,
          ry: ((i * 419 + 83) % 1000) / 1000,
          size: (i % 7 === 0) ? 2 : (i % 3 === 0) ? 1.3 : 0.9,
          alpha: 0.25 + (i % 5) * 0.14
        });
      }
    }
    ctx.save();
    for (const st of stars) {
      ctx.fillStyle = `rgba(224, 242, 254, ${st.alpha})`;
      ctx.beginPath();
      ctx.arc(st.rx * w, st.ry * h, st.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawTerrainIcon(cell, x, y) {
    if (cell.type === "crystal") {
      // 發光晶礦棱晶
      ctx.save();
      ctx.translate(x - 12, y + 6);
      ctx.fillStyle = "rgba(56, 189, 248, 0.85)";
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(5, -2); ctx.lineTo(2, 6); ctx.lineTo(-4, 5); ctx.lineTo(-6, -3);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(125, 211, 252, 0.7)";
      ctx.beginPath();
      ctx.moveTo(6, -6); ctx.lineTo(10, 1); ctx.lineTo(7, 7); ctx.lineTo(3, 4);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (cell.type === "asteroid") {
      // 隕石帶岩石多邊形
      ctx.save();
      ctx.translate(x - 13, y + 7);
      ctx.fillStyle = "#64748b";
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-7, -3); ctx.lineTo(-1, -7); ctx.lineTo(6, -4); ctx.lineTo(7, 3); ctx.lineTo(1, 6); ctx.lineTo(-6, 4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#334155";
      ctx.beginPath(); ctx.arc(1, -1, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else if (cell.type === "core") {
      // 恆星能源核發光核心
      ctx.save();
      ctx.translate(x, y + 2);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 15);
      g.addColorStop(0, "rgba(254, 240, 138, 0.95)");
      g.addColorStop(0.5, "rgba(251, 191, 36, 0.45)");
      g.addColorStop(1, "rgba(251, 191, 36, 0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawBuildingIcon(building, x, y) {
    ctx.save();
    ctx.translate(x, y);
    if (building === "extractor") {
      // 💎 晶礦採集站（發光藍綠六角陣列）
      ctx.fillStyle = "rgba(6, 182, 212, 0.25)";
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 2, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#7dd3fc";
      ctx.beginPath();
      ctx.moveTo(0, -10); ctx.lineTo(8, 2); ctx.lineTo(0, 12); ctx.lineTo(-8, 2);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (building === "turret") {
      // ☄️ 軌道脈衝砲（紅橘砲塔）
      ctx.fillStyle = "rgba(244, 63, 94, 0.28)";
      ctx.strokeStyle = "#fb7185";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 2, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fda4af";
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(9, 8); ctx.lineTo(0, 4); ctx.lineTo(-9, 8);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
    } else if (building === "jammer") {
      // 📡 認知干擾塔（紫光波形天線）
      ctx.strokeStyle = "#c4b5fd";
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(0, 2, 13, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(167, 139, 250, 0.65)";
      ctx.beginPath(); ctx.arc(0, 2, 8, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#a78bfa";
      ctx.beginPath(); ctx.arc(0, 2, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawHex(cell) {
    const { x, y } = App.hexXY(cell.q, cell.r);
    const s = CONFIG.HEX_SIZE;
    const p = poly(x, y, s - 1);
    const tk = App.tileKey(cell.q, cell.r);
    const ownerId = cell.ownerId || cell.updatedBy;
    const isMine = cell.owner === "player" && ownerId === state.playerId;
    const isMyHome = isMine && (tk === state.homeTile || cell.isHome === true);
    const isAllyTile = cell.owner === "player" && App.isAlly(ownerId);

    const pal = App.getPaletteForTile(cell);
    let fill, stroke;
    if (pal) {
      fill = pal.fill;
      stroke = pal.border;
    } else if (cell.type === "crystal") {
      fill = "#102a3d"; stroke = "rgba(56, 189, 248, 0.35)";
    } else if (cell.type === "asteroid") {
      fill = "#1e293b"; stroke = "rgba(148, 163, 184, 0.35)";
    } else if (cell.type === "core") {
      fill = "#2d2112"; stroke = "rgba(251, 191, 36, 0.45)";
    } else {
      fill = "#0f1e36"; stroke = "rgba(56, 189, 248, 0.22)";
    }

    // 底部微立體厚度（輕量科幻盤面）
    ctx.save();
    pathPoly(p.map(([a, b]) => [a, b + 6]));
    ctx.fillStyle = "rgba(2, 6, 23, 0.72)";
    ctx.fill();
    ctx.restore();

    // 星區頂面
    pathPoly(p);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = pal ? "rgba(255,255,255,0.12)" : stroke;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 地形圖騰（無建築時明顯繪製；有建築時退為底紋）
    if (!cell.building) {
      drawTerrainIcon(cell, x, y);
    } else {
      drawBuildingIcon(cell.building, x, y);
    }

    // 勢力國界線（不同歸屬相鄰邊發光加粗）
    if (pal) {
      const myGroup = getGroupKey(cell);
      const pInner = poly(x, y, s - 2.5);
      ctx.save();
      ctx.lineCap = "round";
      for (let i = 0; i < 6; i++) {
        const [dq, dr] = EDGE_DIRS[i];
        const nb = App.getTile(cell.q + dq, cell.r + dr);
        if (getGroupKey(nb) !== myGroup) {
          const a = pInner[i], b = pInner[(i + 1) % 6];
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = pal.glow;
          ctx.lineWidth = isMine ? 7 : 5;
          ctx.stroke();

          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = pal.border;
          ctx.lineWidth = isMine ? 2.8 : 2.1;
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 敵方 HP / 己方防禦標記
    if (cell.owner === "enemy") {
      drawLabelPill(x, y + 18, `👾 ♥${cell.hp}`, "#7f1d1dee", "#fda4af", "#fff");
    } else if (cell.owner === "player") {
      if (cell.hp > 1 || cell.def > 0) {
        drawLabelPill(x + 12, y + 19, `♥${cell.hp}`, "rgba(2,6,23,0.82)", pal.border, "#f8fafc");
      }
      if (isAllyTile) {
        drawLabelPill(x - 14, y - 16, "🤝", "#083344ee", "#38bdf8", "#fff");
      }
    }

    // 「★ 母星」或他國／班級識別牌
    if (isMyHome) {
      ctx.save();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.6;
      ctx.setLineDash([5, 4]);
      pathPoly(poly(x, y, s - 6));
      ctx.stroke();
      ctx.restore();
      drawLabelPill(x, y - 16, "★ 母星", "#92400eee", "#fde047", "#fef9c3");
    } else if (cell.owner === "player" && !isMine) {
      const isTheirHome = cell.isHome || App.remotePlayers[ownerId]?.homeTile === tk;
      if (isTheirHome) {
        const tag = state.viewMode === "class"
          ? App.getPlayerClassName(ownerId).slice(0, 6)
          : App.getPlayerDisplayName(ownerId).slice(0, 6);
        drawLabelPill(x, y - 16, tag, "rgba(7,15,34,0.9)", pal.border, "#f8fafc");
      }
    }

    // 選取星區發光範圍圈（顯示軌道砲 2 格紅圈或干擾塔 1 格紫圈）
    const focus = state.selected || state.hovered;
    if (focus && focus.building && (focus.building === "turret" || focus.building === "jammer")) {
      const maxDist = focus.building === "turret" ? 2 : 1;
      const d = App.hexDistance(cell.q, cell.r, focus.q, focus.r);
      if (d > 0 && d <= maxDist) {
        ctx.save();
        pathPoly(poly(x, y, s - 3));
        ctx.fillStyle = focus.building === "turret" ? "rgba(244, 63, 94, 0.16)" : "rgba(167, 139, 250, 0.18)";
        ctx.fill();
        ctx.strokeStyle = focus.building === "turret" ? "rgba(251, 113, 133, 0.65)" : "rgba(196, 181, 253, 0.7)";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hover 外框
    if (state.hovered && state.hovered.q === cell.q && state.hovered.r === cell.r) {
      const actionable = isMine || (!isAllyTile && App.isAdjacentToMe(cell));
      ctx.save();
      ctx.strokeStyle = actionable ? "#f8fafc" : "rgba(251, 113, 133, 0.75)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash(actionable ? [] : [5, 4]);
      pathPoly(poly(x, y, s - 3.5));
      ctx.stroke();
      ctx.restore();
    }

    // Selected 高亮框
    if (state.selected && state.selected.q === cell.q && state.selected.r === cell.r) {
      ctx.save();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3.2;
      pathPoly(poly(x, y, s - 2.5));
      ctx.stroke();
      ctx.restore();
    }
  }

  function buildVisibleCells() {
    cells = [];
    const rect = canvas.getBoundingClientRect();
    const corners = [[0, 0], [rect.width, 0], [0, rect.height], [rect.width, rect.height]]
      .map(([x, y]) => ({ x: (x - view.x) / view.scale, y: (y - view.y) / view.scale }));
    const qs = corners.map((p) => p.x / (Math.sqrt(3) * CONFIG.HEX_SIZE) - p.y / (3 * CONFIG.HEX_SIZE));
    const rs = corners.map((p) => p.y / (1.5 * CONFIG.HEX_SIZE));
    const q0 = Math.max(-45, Math.floor(Math.min(...qs)) - 3);
    const q1 = Math.min(44, Math.ceil(Math.max(...qs)) + 3);
    const r0 = Math.max(-45, Math.floor(Math.min(...rs)) - 3);
    const r1 = Math.min(44, Math.ceil(Math.max(...rs)) + 3);

    for (let q = q0; q <= q1; q++) {
      for (let r = r0; r <= r1; r++) {
        const c = App.getTile(q, r);
        if (!c) continue;
        const p = App.hexXY(q, r);
        const pad = CONFIG.HEX_SIZE * view.scale * 2.5;
        if (
          p.x * view.scale + view.x < -pad || p.x * view.scale + view.x > rect.width + pad ||
          p.y * view.scale + view.y < -pad || p.y * view.scale + view.y > rect.height + pad
        ) continue;
        cells.push(c);
      }
    }
  }

  App.getHomeCoords = function () {
    if (state.homeTile && /^-?\d+_-?\d+$/.test(state.homeTile)) {
      const [q, r] = state.homeTile.split("_").map(Number);
      return { q, r };
    }
    for (const [tk, t] of Object.entries(App.remoteTiles)) {
      if (t && t.owner === "player" && (t.ownerId || t.updatedBy) === state.playerId) {
        const [q, r] = tk.split("_").map(Number);
        state.homeTile = tk;
        return { q, r };
      }
    }
    return { q: -7, r: -7 };
  };

  App.centerOnHome = function () {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const home = App.getHomeCoords();
    const p = App.hexXY(home.q, home.r);
    view.scale = 1.05;
    view.x = rect.width * 0.5 - p.x * view.scale;
    view.y = rect.height * 0.48 - p.y * view.scale;
    App.renderMap();
  };

  App.renderMap = function () {
    if (!canvas || !ctx) return;
    const r = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, r.width, r.height);
    drawSpaceBackdrop(r.width, r.height);
    buildVisibleCells();
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.scale(view.scale, view.scale);
    cells.sort((a, b) => App.hexXY(a.q, a.r).y - App.hexXY(b.q, b.r).y).forEach(drawHex);
    ctx.restore();
  };

  App.resizeMap = function () {
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!view.x && !view.y) App.centerOnHome();
    else App.renderMap();
  };

  App.cellAt = function (sx, sy) {
    const mx = (sx - view.x) / view.scale;
    const my = (sy - view.y) / view.scale;
    let best = null, dist = Infinity;
    for (const c of cells) {
      const p = App.hexXY(c.q, c.r);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d < CONFIG.HEX_SIZE * 0.9 && d < dist) { best = c; dist = d; }
    }
    return best;
  };

  App.initMapCanvas = function () {
    canvas = App.$("#mapCanvas");
    ctx = canvas.getContext("2d");
  };
})(window.StarSector);

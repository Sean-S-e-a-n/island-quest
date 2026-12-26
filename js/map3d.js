"use strict";

/* ============================================================
   js/map3d.js — True Three.js WebGL 3D Engine + 2D Crisp Overlay
   《六角王國｜HEX REALM》
   Loads AFTER js/map.js and wraps App rendering/camera hooks.
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SQRT3 = Math.sqrt(3);
  const HEX_R = 1.0;
  const HEX_HEIGHT = 0.45;
  const GROUND_Y = HEX_HEIGHT * 0.5; // +0.225
  const WINDOW_RADIUS = 22;
  const REBUILD_SHIFT_THRESHOLD = 3;

  const RENDER_MODE_KEY = "hex_realm_render_mode";
  const RENDER_MODE_PREF_KEY = "hex_realm_render_mode_pref";
  const TILT_STORAGE_KEY = "hex_realm_tilt_y";
  const TIME_OF_DAY_KEY = "hex_realm_3d_time";
  const TIME_OF_DAY_ORDER = ["day", "sunset", "night"];
  const TIME_OF_DAY_PRESETS = {
    day: {
      sky: "#a5d8ff",
      fog: "#bae6fd",
      hemiSky: 0xf0f9ff,
      hemiGround: 0x3b82f6,
      hemiIntensity: 0.78,
      dirColor: 0xfffbeb,
      dirIntensity: 1.05,
      sunOffset: { x: 18, y: 26, z: 14 },
      ocean: 0x38bdf8,
      starsVisible: false,
      winEmissive: 0xfacc15,
      winIntensity: 0.05
    },
    sunset: {
      sky: "#fb923c",
      fog: "#fed7aa",
      hemiSky: 0xffedd5,
      hemiGround: 0x7c2d12,
      hemiIntensity: 0.65,
      dirColor: 0xffb74d,
      dirIntensity: 1.25,
      sunOffset: { x: 28, y: 12, z: 18 },
      ocean: 0x0284c7,
      starsVisible: false,
      winEmissive: 0xfacc15,
      winIntensity: 0.45
    },
    night: {
      sky: "#0b1120",
      fog: "#1e293b",
      hemiSky: 0x64748b,
      hemiGround: 0x0f172a,
      hemiIntensity: 0.42,
      dirColor: 0x93c5fd,
      dirIntensity: 0.62,
      sunOffset: { x: -16, y: 24, z: 14 },
      ocean: 0x0c2442,
      starsVisible: true,
      winEmissive: 0xfde047,
      winIntensity: 1.8
    }
  };

  const DIST_MIN = 10;
  const DIST_MAX = 42;
  const DIST_DEFAULT = 22;

  // 保存 map.js 原始函式
  const origInitMapCanvas = App.initMapCanvas;
  const origResizeMap = App.resizeMap;
  const origBindMapInteractions = App.bindMapInteractions;
  const origRenderMap = App.renderMap;
  const origCenterOnTile = App.centerOnTile;
  const origCenterOnHome = App.centerOnHome;
  const origCenterOnKingdom = App.centerOnKingdom;
  const origSpawnSiegeEffect = App.spawnSiegeEffect;
  const origStartSiegeAnim = App.startSiegeAnim;
  const origGetRenderMode = App.getRenderMode;
  const origSetRenderMode = App.setRenderMode;
  const origGetTiltY = App.getTiltY;
  const origSetTiltY = App.setTiltY;

  // 地形色彩（Polytopia 日光低多邊形色板）
  const TERRAIN_HEX_COLORS = {
    grass: 0x6ee787,
    grassAlt: 0x60dc7b,
    forest: 0x2ec474,
    forestAlt: 0x26b569,
    wheat: 0xfacc15,
    wheatAlt: 0xf5c00c,
    gold_vein: 0xcbd5e1,
    gold_veinAlt: 0xbecad8
  };

  // Pointy-top 六角單位頂點（與 EDGE_DIRS 精準對應）
  // 邊 d (corner[d] -> corner[(d+1)%6]) 面對 EDGE_DIRS[d]
  const HEX_CORNERS_3D = [];
  for (let i = 0; i < 6; i++) {
    const ang = (Math.PI / 180) * (60 * i - 30);
    HEX_CORNERS_3D.push({ x: Math.cos(ang), z: Math.sin(ang) });
  }

  /* -------------------- 3D 座標轉換 -------------------- */
  function hexTo3D(q, r) {
    return {
      x: HEX_R * SQRT3 * (q + r * 0.5),
      z: HEX_R * 1.5 * r
    };
  }

  function pixelToHex3D(x, z) {
    const qf = ((SQRT3 / 3) * x - (1 / 3) * z) / HEX_R;
    const rf = ((2 / 3) * z) / HEX_R;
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

  function zoomToDist(zoom) {
    const z = Math.max(0.35, Math.min(2.2, Number(zoom) || 1.0));
    return Math.max(DIST_MIN, Math.min(DIST_MAX, DIST_DEFAULT / z));
  }

  function distToZoom(dist) {
    const d = Math.max(DIST_MIN, Math.min(DIST_MAX, Number(dist) || DIST_DEFAULT));
    const zMin = (App.CONFIG && App.CONFIG.ZOOM_MIN) || 0.38;
    const zMax = (App.CONFIG && App.CONFIG.ZOOM_MAX) || 1.9;
    return Math.max(zMin, Math.min(zMax, DIST_DEFAULT / d));
  }

  function tiltToPitchRad(tiltY) {
    const clamped = Math.max(0.5, Math.min(0.98, Number(tiltY) || 0.72));
    const t = (clamped - 0.5) / 0.48; // 0 -> 8° (~0.14 rad), 1 -> 76° (~1.33 rad)
    return ((8 + t * 68) * Math.PI) / 180;
  }

  /* -------------------- 引擎狀態 -------------------- */
  let webglSupported = true;
  let initialized3D = false;
  let interactionsBound3D = false;
  let rafId = 0;
  let loopRunning = false;

  let hostEl = null;
  let overlayCanvas = null;
  let overlayCtx = null;

  let renderer = null;
  let scene = null;
  let camera = null;
  let hemiLight = null;
  let dirLight = null;
  let oceanMesh = null;
  let nightStars = null;
  let nightMoon = null;
  let windowGlowMat = null;
  let dirLightOffset = { x: 18, y: 26, z: 14 };
  let raycaster = null;
  let groundPlane = null;

  // 動態場景群組
  let terrainGroup = null;
  let buildingsGroup = null;
  let bordersGroup = null;
  let highlightsGroup = null;
  let siegeGroup = null;
  let effectsGroup = null;

  // 動態 InstancedMesh 與物件追蹤
  let hexInstancedMesh = null;
  let pineTrunkInst = null;
  let pineCone1Inst = null;
  let pineCone2Inst = null;
  let crystalInst = null;
  let wheatTuftInst = null;
  let borderBarInst = null;
  let expandRingInst = null;

  let hoverRingMesh = null;
  let selectedRingMesh = null;
  let towerRangeMesh = null;

  // 建築動畫清單（風車葉片與旗幟）
  let animatedWindmills = [];
  let animatedFlags = [];

  // 3D 攻城實體與特效
  let attackerSquadGroup = null;
  let attackerSquadMeta = { size: 0, color: "" };
  let defenderSquadGroup = null;
  let defenderSquadMeta = { size: 0, color: "" };
  let marchPathLine = null;
  let marchTargetRing = null;
  let shieldDomesMap = new Map();
  let targetHexRing = null;
  let effects3D = [];

  // 模型快取與外部註冊擴充 (.glb 等)
  const customModels = Object.create(null);
  const buildingTemplateCache = new Map();
  let brokenTemplate = null;
  const sharedGeos = {};
  const sharedMats = {};

  // 地形視窗快取狀態
  let builtCenterQ = 999999;
  let builtCenterR = 999999;
  let lastWorldSig = "";
  let worldCheckNeeded = true;
  const terrainCache3D = new Map();

  // 相機狀態（平滑插值）
  const cam = {
    x: 0,
    z: 0,
    tx: 0,
    tz: 0,
    yaw: 0,
    tyaw: 0,
    pitch: tiltToPitchRad(0.72),
    tpitch: tiltToPitchRad(0.72),
    dist: DIST_DEFAULT,
    tdist: DIST_DEFAULT,
    lastSyncedZoom: 1.0
  };

  // 渲染模式與傾斜狀態
  function loadTilt3D() {
    try {
      const v = Number(localStorage.getItem(TILT_STORAGE_KEY));
      if (Number.isFinite(v) && v >= 0.5 && v <= 1.0) return v;
    } catch (_) {}
    return origGetTiltY ? origGetTiltY() : 0.72;
  }

  let currentTiltY = loadTilt3D();
  cam.pitch = tiltToPitchRad(currentTiltY);
  cam.tpitch = cam.pitch;

  function resolveInitialMode() {
    try {
      const saved = localStorage.getItem(RENDER_MODE_KEY);
      const pref = localStorage.getItem(RENDER_MODE_PREF_KEY);
      if (saved === "2d" || pref === "2d") return "2d";
      if (pref === "2.5d") return "2.5d";
      return "3d";
    } catch (_) {
      return "3d";
    }
  }

  let activeMode = resolveInitialMode();
  let lastNon2DMode = activeMode === "2.5d" ? "2.5d" : "3d";

  function loadTimeOfDay() {
    try {
      const saved = localStorage.getItem(TIME_OF_DAY_KEY);
      if (saved === "day" || saved === "sunset" || saved === "night") return saved;
    } catch (_) {}
    return "day";
  }

  let currentTimeOfDay = loadTimeOfDay();

  function persistMode(mode) {
    try {
      localStorage.setItem(RENDER_MODE_KEY, mode);
      localStorage.setItem(RENDER_MODE_PREF_KEY, mode);
    } catch (_) {}
  }

  function getCachedTerrain3D(q, r) {
    const key = App.tileKey(q, r);
    let t = terrainCache3D.get(key);
    if (!t) {
      t = App.getTerrain(q, r);
      terrainCache3D.set(key, t);
    }
    return t;
  }

  /* -------------------- 共用幾何與材質 -------------------- */
  function ensureSharedResources() {
    const THREE = window.THREE;
    if (sharedGeos.ready) return;
    sharedGeos.ready = true;

    // 陸地六角柱（rotation.y = 0 即精準對應 pointy-top）
    sharedGeos.hexPrism = new THREE.CylinderGeometry(0.96, 0.99, HEX_HEIGHT, 6);
    // 松樹
    sharedGeos.pineTrunk = new THREE.CylinderGeometry(0.055, 0.08, 0.28, 5);
    sharedGeos.pineCone1 = new THREE.ConeGeometry(0.24, 0.44, 6);
    sharedGeos.pineCone2 = new THREE.ConeGeometry(0.18, 0.34, 6);
    // 金礦脈水晶
    sharedGeos.crystal = new THREE.OctahedronGeometry(0.16, 0);
    // 麥田金穗塊
    sharedGeos.wheatTuft = new THREE.BoxGeometry(0.28, 0.09, 0.09);
    // 國界光條
    sharedGeos.borderBar = new THREE.BoxGeometry(0.92, 0.055, 0.095);
    // 六角外框環（用於可擴張、Hover、Selected）
    sharedGeos.hexOutline = buildHexRingGeometry(0.90, 0.96);

    sharedMats.hexBase = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.04,
      flatShading: true
    });
    sharedMats.trunk = new THREE.MeshStandardMaterial({
      color: 0x7c4a28,
      roughness: 0.95,
      flatShading: true
    });
    sharedMats.pine1 = new THREE.MeshStandardMaterial({
      color: 0x15803d,
      roughness: 0.85,
      flatShading: true
    });
    sharedMats.pine2 = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      roughness: 0.82,
      flatShading: true
    });
    sharedMats.crystal = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xca8a04,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.65,
      flatShading: true
    });
    sharedMats.wheatTuft = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.9,
      flatShading: true
    });
    sharedMats.borderBar = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x222222,
      emissiveIntensity: 0.35,
      roughness: 0.4,
      metalness: 0.1
    });
    sharedMats.expandRing = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide
    });
    sharedMats.stoneLight = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.78,
      metalness: 0.05,
      flatShading: true
    });
    sharedMats.stoneMid = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.82,
      metalness: 0.06,
      flatShading: true
    });
    sharedMats.stoneDark = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.86,
      metalness: 0.08,
      flatShading: true
    });
    sharedMats.slateCrag = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.88,
      metalness: 0.12,
      flatShading: true
    });
    sharedMats.wood = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      roughness: 0.9,
      flatShading: true
    });
    sharedMats.woodLight = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.85,
      flatShading: true
    });
    sharedMats.cream = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      roughness: 0.82,
      flatShading: true
    });
    sharedMats.terracotta = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      roughness: 0.75,
      flatShading: true
    });
    sharedMats.gold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xb45309,
      emissiveIntensity: 0.28,
      roughness: 0.25,
      metalness: 0.72,
      flatShading: true
    });
    sharedMats.windowGlow = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.05,
      roughness: 0.3
    });
    windowGlowMat = sharedMats.windowGlow;
    sharedMats.darkGate = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.95
    });
    sharedMats.whiteCanvas = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.85,
      flatShading: true
    });
    sharedMats.silver = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.3,
      metalness: 0.75,
      flatShading: true
    });
  }

  function buildHexRingGeometry(innerR, outerR) {
    const THREE = window.THREE;
    const positions = [];
    const indices = [];
    for (let i = 0; i < 6; i++) {
      const c = HEX_CORNERS_3D[i];
      positions.push(c.x * innerR, 0, c.z * innerR);
      positions.push(c.x * outerR, 0, c.z * outerR);
    }
    for (let i = 0; i < 6; i++) {
      const n = (i + 1) % 6;
      const i0 = i * 2;
      const i1 = i * 2 + 1;
      const n0 = n * 2;
      const n1 = n * 2 + 1;
      indices.push(i0, i1, n1, i0, n1, n0);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  const bannerMatCache = new Map();
  function getBannerMaterial(hexColor, roughness = 0.65) {
    const key = `${hexColor}_${roughness}`;
    let m = bannerMatCache.get(key);
    if (!m) {
      m = new window.THREE.MeshStandardMaterial({
        color: new window.THREE.Color(hexColor || "#2563eb"),
        roughness,
        metalness: 0.08,
        flatShading: true
      });
      bannerMatCache.set(key, m);
    }
    return m;
  }

  function enableShadows(obj) {
    obj.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    return obj;
  }

  /* -------------------- 7 種真實 3D 低多邊形程序化建築模型 -------------------- */
  function buildCapitalModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.6);
    const scaleBoost = lv >= 3 ? 1.12 : lv === 2 ? 1.05 : 1.0;

    // 寬石底座
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.24, 6), sharedMats.stoneMid);
    plinth.position.y = 0.12;
    g.add(plinth);

    // 主堡高塔白石本體
    const keepH = 1.28 * scaleBoost;
    const keep = new THREE.Mesh(new THREE.BoxGeometry(0.72, keepH, 0.72), sharedMats.stoneLight);
    keep.position.y = 0.24 + keepH * 0.5;
    g.add(keep);

    // 頂部城垛環
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.14, 0.82), sharedMats.stoneMid);
    crown.position.y = 0.24 + keepH + 0.04;
    g.add(crown);

    // 城門暗色拱門 + 門旁暖光燈籠與主堡高窗
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.12), sharedMats.darkGate);
    gate.position.set(0, 0.41, 0.35);
    g.add(gate);

    const lanternGeo = new THREE.BoxGeometry(0.065, 0.09, 0.065);
    const lanternL = new THREE.Mesh(lanternGeo, sharedMats.windowGlow);
    lanternL.position.set(-0.18, 0.48, 0.39);
    g.add(lanternL);
    const lanternR = new THREE.Mesh(lanternGeo, sharedMats.windowGlow);
    lanternR.position.set(0.18, 0.48, 0.39);
    g.add(lanternR);

    const keepWinGeo = new THREE.BoxGeometry(0.11, 0.17, 0.04);
    const keepWinF1 = new THREE.Mesh(keepWinGeo, sharedMats.windowGlow);
    keepWinF1.position.set(-0.16, 0.24 + keepH * 0.68, 0.365);
    g.add(keepWinF1);
    const keepWinF2 = new THREE.Mesh(keepWinGeo, sharedMats.windowGlow);
    keepWinF2.position.set(0.16, 0.24 + keepH * 0.68, 0.365);
    g.add(keepWinF2);
    const keepWinB = new THREE.Mesh(keepWinGeo, sharedMats.windowGlow);
    keepWinB.position.set(0, 0.24 + keepH * 0.68, -0.365);
    g.add(keepWinB);
    const keepWinSideGeo = new THREE.BoxGeometry(0.04, 0.17, 0.11);
    const keepWinL = new THREE.Mesh(keepWinSideGeo, sharedMats.windowGlow);
    keepWinL.position.set(-0.365, 0.24 + keepH * 0.68, 0);
    g.add(keepWinL);
    const keepWinR = new THREE.Mesh(keepWinSideGeo, sharedMats.windowGlow);
    keepWinR.position.set(0.365, 0.24 + keepH * 0.68, 0);
    g.add(keepWinR);

    // 4 角圓柱角塔 + 陣營色圓錐尖頂
    const turretOffsets = [
      [-0.46, -0.46],
      [0.46, -0.46],
      [-0.46, 0.46],
      [0.46, 0.46]
    ];
    const tH = 0.82 * scaleBoost;
    const turretGeo = new THREE.CylinderGeometry(0.14, 0.16, tH, 6);
    const turretRoofGeo = new THREE.ConeGeometry(0.19, 0.38, 6);
    for (let i = 0; i < 4; i++) {
      const [tx, tz] = turretOffsets[i];
      const tMesh = new THREE.Mesh(turretGeo, sharedMats.stoneLight);
      tMesh.position.set(tx, 0.24 + tH * 0.5, tz);
      g.add(tMesh);

      const tRoof = new THREE.Mesh(turretRoofGeo, bannerMat);
      tRoof.position.set(tx, 0.24 + tH + 0.19, tz);
      g.add(tRoof);
    }

    // 中央高聳陣營色尖塔屋頂
    const spireH = 0.76 * scaleBoost;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.54, spireH, 4), bannerMat);
    spire.rotation.y = Math.PI / 4;
    spire.position.y = 0.24 + keepH + 0.10 + spireH * 0.5;
    g.add(spire);

    // 金色塔頂寶珠 + 旗桿
    const topY = 0.24 + keepH + 0.10 + spireH;
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), sharedMats.gold);
    finial.position.y = topY + 0.05;
    g.add(finial);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 5), sharedMats.gold);
    pole.position.y = topY + 0.24;
    g.add(pole);

    // 飄動 3D 錦旗（標記為 flag 動畫）
    const flagPivot = new THREE.Group();
    flagPivot.position.set(0, topY + 0.36, 0);
    flagPivot.userData.anim = "flag";
    const flagMesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.025), bannerMat);
    flagMesh.position.set(0.17, 0, 0);
    flagPivot.add(flagMesh);
    g.add(flagPivot);

    return enableShadows(g);
  }

  function buildTowerModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.62);
    const scaleBoost = lv >= 3 ? 1.12 : lv === 2 ? 1.05 : 1.0;

    // 底座
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.46, 0.22, 6), sharedMats.stoneMid);
    base.position.y = 0.11;
    g.add(base);

    // 纖細石塔身
    const shaftH = 1.02 * scaleBoost;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.31, shaftH, 6), sharedMats.stoneLight);
    shaft.position.y = 0.22 + shaftH * 0.5;
    g.add(shaft);

    // 懸挑寬大胸牆平台
    const parapetY = 0.22 + shaftH;
    const parapet = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.33, 0.22, 6), sharedMats.stoneMid);
    parapet.position.y = parapetY + 0.11;
    g.add(parapet);

    // 陣營色尖錐屋頂 + 箭塔烽火燈窗
    const beaconGeo = new THREE.BoxGeometry(0.075, 0.12, 0.075);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const bWin = new THREE.Mesh(beaconGeo, sharedMats.windowGlow);
      bWin.position.set(Math.cos(ang) * 0.27, parapetY - 0.14, Math.sin(ang) * 0.27);
      bWin.rotation.y = -ang;
      g.add(bWin);
    }

    const roofH = 0.52 * scaleBoost;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.41, roofH, 6), bannerMat);
    roof.position.y = parapetY + 0.22 + roofH * 0.5;
    g.add(roof);

    // 塔頂發光烽火寶珠
    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), sharedMats.windowGlow);
    tip.position.y = parapetY + 0.22 + roofH + 0.04;
    g.add(tip);

    return enableShadows(g);
  }

  function buildWallHubModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const h = lv >= 3 ? 0.80 : lv === 2 ? 0.72 : 0.66;

    // 中央厚實六角稜堡
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, h, 6), sharedMats.stoneLight);
    hub.position.y = h * 0.5;
    g.add(hub);

    // 頂部石緣與垛口
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.41, 0.39, 0.10, 6), sharedMats.stoneMid);
    rim.position.y = h + 0.03;
    g.add(rim);

    const merlonGeo = new THREE.BoxGeometry(0.13, 0.12, 0.13);
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      const m = new THREE.Mesh(merlonGeo, sharedMats.stoneLight);
      m.position.set(Math.cos(ang) * 0.30, h + 0.12, Math.sin(ang) * 0.30);
      m.rotation.y = -ang;
      g.add(m);
    }

    // 頂部小型陣營色徽記
    const crest = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.04, 6),
      getBannerMaterial(bannerColor, 0.65)
    );
    crest.position.y = h + 0.09;
    g.add(crest);

    return enableShadows(g);
  }

  function createWallBeamSegment(x1, z1, x2, z2) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);

    g.position.set((x1 + x2) * 0.5, GROUND_Y, (z1 + z2) * 0.5);
    g.rotation.y = angle;

    // 主城牆石身
    const wallBody = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.54, len), sharedMats.stoneLight);
    wallBody.position.y = 0.27;
    wallBody.castShadow = true;
    wallBody.receiveShadow = true;
    g.add(wallBody);

    // 頂部走道石板
    const walk = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, len), sharedMats.stoneMid);
    walk.position.y = 0.55;
    walk.castShadow = true;
    walk.receiveShadow = true;
    g.add(walk);

    // 雙排城垛齒牙
    const steps = 4;
    const mGeo = new THREE.BoxGeometry(0.08, 0.11, 0.15);
    for (let i = 0; i < steps; i++) {
      const zOff = -len * 0.34 + (i / (steps - 1)) * (len * 0.68);
      const mL = new THREE.Mesh(mGeo, sharedMats.stoneLight);
      mL.position.set(-0.14, 0.62, zOff);
      g.add(mL);
      const mR = new THREE.Mesh(mGeo, sharedMats.stoneLight);
      mR.position.set(0.14, 0.62, zOff);
      g.add(mR);
    }

    return g;
  }

  function buildHouseModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const roofMat = sharedMats.terracotta;
    const accentMat = getBannerMaterial(bannerColor, 0.7);

    function makeCottage(w, h, d, roofColorMat) {
      const c = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), sharedMats.cream);
      body.position.y = h * 0.5;
      c.add(body);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, h * 0.85, 4), roofColorMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = h + h * 0.42;
      c.add(roof);

      // 暖金色小窗
      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.24, h * 0.28, 0.04), sharedMats.windowGlow);
      win.position.set(0, h * 0.52, d * 0.5 + 0.01);
      c.add(win);

      // 小煙囪
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.18, 0.07), sharedMats.stoneDark);
      chim.position.set(w * 0.25, h + h * 0.38, -d * 0.15);
      c.add(chim);

      return c;
    }

    const c1 = makeCottage(0.36, 0.28, 0.32, roofMat);
    c1.position.set(-0.20, 0, -0.14);
    c1.rotation.y = 0.25;
    g.add(c1);

    const c2 = makeCottage(0.32, 0.24, 0.30, roofMat);
    c2.position.set(0.24, 0, 0.16);
    c2.rotation.y = -0.45;
    g.add(c2);

    if (lv >= 2) {
      const c3 = makeCottage(0.28, 0.22, 0.26, accentMat);
      c3.position.set(-0.18, 0, 0.28);
      c3.rotation.y = 0.6;
      g.add(c3);
    }

    return enableShadows(g);
  }

  function buildFarmModel(bannerColor) {
    const THREE = window.THREE;
    const g = new THREE.Group();

    // 金色農田壟溝
    const furrowGeo = new THREE.BoxGeometry(0.68, 0.06, 0.11);
    for (let i = 0; i < 4; i++) {
      const row = new THREE.Mesh(furrowGeo, sharedMats.wheatTuft);
      row.position.set(-0.14, 0.03, -0.34 + i * 0.19);
      row.rotation.y = 0.15;
      g.add(row);
    }

    // 3D 白牆陶瓦風車塔
    const millX = 0.26;
    const millZ = -0.18;
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 0.78, 7), sharedMats.whiteCanvas);
    tower.position.set(millX, 0.39, millZ);
    g.add(tower);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.28, 7), sharedMats.terracotta);
    cap.position.set(millX, 0.78 + 0.14, millZ);
    g.add(cap);

    // 旋轉風車轉軸 + 4 片 3D 帆布木葉片
    const rotor = new THREE.Group();
    rotor.position.set(millX, 0.66, millZ + 0.19);
    rotor.userData.anim = "windmill";

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.10, 6), sharedMats.wood);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    const bannerMat = getBannerMaterial(bannerColor, 0.72);
    const sparGeo = new THREE.BoxGeometry(0.035, 0.44, 0.025);
    const sailGeo = new THREE.BoxGeometry(0.11, 0.34, 0.015);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Group();
      blade.rotation.z = (i * Math.PI) / 2;

      const spar = new THREE.Mesh(sparGeo, sharedMats.wood);
      spar.position.y = 0.22;
      blade.add(spar);

      const sail = new THREE.Mesh(sailGeo, i % 2 === 0 ? sharedMats.cream : bannerMat);
      sail.position.set(0.06, 0.24, 0.01);
      blade.add(sail);

      rotor.add(blade);
    }
    g.add(rotor);

    return enableShadows(g);
  }

  function buildMineModel() {
    const THREE = window.THREE;
    const g = new THREE.Group();

    // 低多邊形岩山主體
    const crag1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 0), sharedMats.slateCrag);
    crag1.scale.set(1.15, 0.98, 0.95);
    crag1.position.set(-0.08, 0.42, -0.10);
    crag1.rotation.set(0.2, 0.5, 0.1);
    g.add(crag1);

    const crag2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), sharedMats.stoneDark);
    crag2.position.set(0.32, 0.26, -0.18);
    crag2.rotation.set(0.4, 0.9, 0.2);
    g.add(crag2);

    // 暗色坑道與木架門框
    const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.24), sharedMats.darkGate);
    tunnel.position.set(0.05, 0.15, 0.32);
    g.add(tunnel);

    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.06), sharedMats.wood);
    postL.position.set(-0.12, 0.18, 0.43);
    g.add(postL);

    const postR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.06), sharedMats.wood);
    postR.position.set(0.22, 0.18, 0.43);
    g.add(postR);

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.08), sharedMats.wood);
    lintel.position.set(0.05, 0.37, 0.43);
    g.add(lintel);

    // 閃耀 3D 金礦水晶簇
    const cGeo = new THREE.OctahedronGeometry(0.14, 0);
    const crystalPos = [
      [-0.36, 0.46, 0.16, 0.4, 0.2],
      [0.34, 0.38, 0.14, -0.3, 0.5],
      [-0.14, 0.86, -0.06, 0.15, 0.8],
      [0.44, 0.14, 0.28, -0.4, -0.2]
    ];
    for (let i = 0; i < crystalPos.length; i++) {
      const [cx, cy, cz, rx, rz] = crystalPos[i];
      const cr = new THREE.Mesh(cGeo, sharedMats.gold);
      cr.scale.set(0.75, 1.55, 0.75);
      cr.position.set(cx, cy, cz);
      cr.rotation.set(rx, i * 0.7, rz);
      g.add(cr);
    }

    return enableShadows(g);
  }

  function buildBarracksModel(bannerColor) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.65);

    // 條紋戰帳底座
    const tentBase = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.28, 0.62), sharedMats.whiteCanvas);
    tentBase.position.y = 0.14;
    g.add(tentBase);

    // 陣營色與白色交錯屋頂條紋
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.42, 4), bannerMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.05, 1.0, 0.85);
    roof.position.y = 0.28 + 0.21;
    g.add(roof);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.43, 0.64), sharedMats.whiteCanvas);
    stripe.position.y = 0.22;
    g.add(stripe);

    // 門簾暗口
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.22, 0.05), sharedMats.darkGate);
    door.position.set(0, 0.11, 0.31);
    g.add(door);

    // 側邊戰旗桿 + 飄動旗幟
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.86, 5), sharedMats.wood);
    pole.position.set(0.46, 0.43, 0.22);
    g.add(pole);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(0.46, 0.76, 0.22);
    flagPivot.userData.anim = "flag";
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.022), bannerMat);
    flag.position.set(0.15, 0, 0);
    flagPivot.add(flag);
    g.add(flagPivot);

    return enableShadows(g);
  }

  function buildBrokenModel() {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const pieces = [
      [-0.25, 0.10, -0.15, 0.28, 0.18, 0.22, 0.2],
      [0.22, 0.12, 0.12, 0.32, 0.22, 0.24, -0.35],
      [0.02, 0.08, -0.24, 0.26, 0.14, 0.20, 0.5],
      [-0.12, 0.07, 0.25, 0.22, 0.12, 0.18, -0.15]
    ];
    for (let i = 0; i < pieces.length; i++) {
      const [x, y, z, w, h, d, ry] = pieces[i];
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        i % 2 === 0 ? sharedMats.stoneDark : sharedMats.slateCrag
      );
      m.position.set(x, y, z);
      m.rotation.set(0.12 * i, ry, -0.1 * i);
      g.add(m);
    }
    return enableShadows(g);
  }

  function getBuildingTemplate(type, bannerColor, lv) {
    if (customModels[type]) {
      return customModels[type];
    }
    const key = `${type}_${bannerColor}_${lv || 1}`;
    let tpl = buildingTemplateCache.get(key);
    if (!tpl) {
      if (type === "capital") tpl = buildCapitalModel(bannerColor, lv || 1);
      else if (type === "tower") tpl = buildTowerModel(bannerColor, lv || 1);
      else if (type === "wall") tpl = buildWallHubModel(bannerColor, lv || 1);
      else if (type === "house") tpl = buildHouseModel(bannerColor, lv || 1);
      else if (type === "farm") tpl = buildFarmModel(bannerColor);
      else if (type === "mine") tpl = buildMineModel();
      else if (type === "barracks") tpl = buildBarracksModel(bannerColor);
      else tpl = buildHouseModel(bannerColor, 1);
      buildingTemplateCache.set(key, tpl);
    }
    return tpl;
  }

  function getBrokenTemplate() {
    if (!brokenTemplate) brokenTemplate = buildBrokenModel();
    return brokenTemplate;
  }

  function register3DModel(type, threeObject3D) {
    if (!type || !threeObject3D) return false;
    customModels[type] = threeObject3D;
    for (const k of Array.from(buildingTemplateCache.keys())) {
      if (k.startsWith(type + "_")) buildingTemplateCache.delete(k);
    }
    lastWorldSig = "";
    worldCheckNeeded = true;
    return true;
  }

  /* -------------------- 3D 騎士部隊模型 -------------------- */
  function createKnightSquad3D(count, bannerColor) {
    const THREE = window.THREE;
    const squadSize = count >= 26 ? 5 : count >= 11 ? 4 : 3;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.55);

    const formations = {
      3: [[0, -0.18], [-0.24, 0.16], [0.24, 0.16]],
      4: [[-0.18, -0.18], [0.18, -0.18], [-0.22, 0.18], [0.22, 0.18]],
      5: [[0, -0.24], [-0.28, -0.02], [0.28, -0.02], [-0.18, 0.22], [0.18, 0.22]]
    };
    const pts = formations[squadSize];

    const bodyGeo = new THREE.ConeGeometry(0.11, 0.30, 6);
    const headGeo = new THREE.SphereGeometry(0.075, 7, 6);
    const shieldGeo = new THREE.BoxGeometry(0.04, 0.16, 0.12);
    const lanceGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.52, 5);

    for (let i = 0; i < pts.length; i++) {
      const knight = new THREE.Group();
      knight.position.set(pts[i][0], 0, pts[i][1]);
      knight.userData.baseX = pts[i][0];
      knight.userData.baseZ = pts[i][1];
      knight.userData.idx = i;

      const body = new THREE.Mesh(bodyGeo, bannerMat);
      body.position.y = 0.15;
      knight.add(body);

      const head = new THREE.Mesh(headGeo, sharedMats.silver);
      head.position.y = 0.34;
      knight.add(head);

      const shield = new THREE.Mesh(shieldGeo, bannerMat);
      shield.position.set(-0.11, 0.17, 0.04);
      shield.rotation.y = 0.35;
      knight.add(shield);

      const lance = new THREE.Mesh(lanceGeo, sharedMats.silver);
      lance.position.set(0.11, 0.32, 0.04);
      lance.rotation.x = 0.28;
      lance.rotation.z = -0.16;
      knight.add(lance);

      g.add(knight);
    }

    return enableShadows(g);
  }

  /* -------------------- 初始化 Three.js WebGL 場景 -------------------- */
  function init3D() {
    if (initialized3D) return webglSupported;
    if (typeof window.THREE === "undefined") {
      webglSupported = false;
      return false;
    }

    const THREE = window.THREE;
    const gameEl = App.$("#game") || document.body;
    const mapCanvas = App.$("#mapCanvas");

    hostEl = App.$("#map3dHost");
    if (!hostEl) {
      hostEl = document.createElement("div");
      hostEl.id = "map3dHost";
      hostEl.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;overflow:hidden;display:none;touch-action:none;";
      if (mapCanvas && mapCanvas.parentElement) {
        mapCanvas.parentElement.insertBefore(hostEl, mapCanvas.nextSibling);
      } else {
        gameEl.appendChild(hostEl);
      }
    }

    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
        alpha: false,
        preserveDrawingBuffer: true
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.outputEncoding = THREE.sRGBEncoding || renderer.outputEncoding;
      renderer.domElement.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;";
      hostEl.appendChild(renderer.domElement);
    } catch (err) {
      console.warn("[map3d] WebGL initialization failed, falling back to 2.5D:", err);
      webglSupported = false;
      if (hostEl) hostEl.style.display = "none";
      return false;
    }

    overlayCanvas = App.$("#map3dOverlay");
    if (!overlayCanvas) {
      overlayCanvas = document.createElement("canvas");
      overlayCanvas.id = "map3dOverlay";
      overlayCanvas.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;display:block;";
      hostEl.appendChild(overlayCanvas);
    }
    overlayCtx = overlayCanvas.getContext("2d");

    ensureSharedResources();

    // 場景、晴空與距離霧
    scene = new THREE.Scene();
    scene.background = new THREE.Color("#a5d8ff");
    scene.fog = new THREE.Fog("#bae6fd", 34, 82);

    // 透視相機
    camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 160);

    // 日光照明與軟陰影
    hemiLight = new THREE.HemisphereLight(0xf0f9ff, 0x3b82f6, 0.78);
    scene.add(hemiLight);

    dirLight = new THREE.DirectionalLight(0xfffbeb, 1.05);
    dirLight.position.set(18, 26, 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 5;
    dirLight.shadow.camera.far = 95;
    dirLight.shadow.camera.left = -24;
    dirLight.shadow.camera.right = 24;
    dirLight.shadow.camera.top = 24;
    dirLight.shadow.camera.bottom = -24;
    dirLight.shadow.bias = -0.0008;
    scene.add(dirLight);
    scene.add(dirLight.target);

    // 蔚藍日光大海平面
    const oceanGeo = new THREE.PlaneGeometry(460, 460);
    const oceanMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.36,
      metalness: 0.12
    });
    oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
    oceanMesh.rotation.x = -Math.PI / 2;
    oceanMesh.position.y = -0.18;
    oceanMesh.receiveShadow = true;
    scene.add(oceanMesh);

    // 星夜全景穹頂粒子（延伸至地平線，僅在 night 模式顯示並微幅閃爍）
    const starCount = 700;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const palette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xe0f2fe),
      new THREE.Color(0xfef08a),
      new THREE.Color(0xbfdbfe)
    ];
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = 0.06 + Math.random() * (Math.PI * 0.495 - 0.06);
      const radius = 68 + Math.random() * 17;
      starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      starPositions[i * 3 + 1] = Math.cos(phi) * radius;
      starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
      const c = palette[i % palette.length];
      starColors[i * 3] = c.r;
      starColors[i * 3 + 1] = c.g;
      starColors[i * 3 + 2] = c.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute("color", new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.95,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      sizeAttenuation: true,
      depthWrite: false,
      fog: false
    });
    nightStars = new THREE.Points(starGeo, starMat);
    nightStars.visible = false;
    scene.add(nightStars);

    // 發光 3D 滿月與柔和光暈（僅在 night 模式顯示）
    nightMoon = new THREE.Group();
    const moonCore = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef9c3, fog: false })
    );
    const moonHalo = new THREE.Mesh(
      new THREE.SphereGeometry(3.8, 24, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfef9c3,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        fog: false
      })
    );
    nightMoon.add(moonCore, moonHalo);
    nightMoon.position.set(-36, 22, -42);
    nightMoon.visible = false;
    scene.add(nightMoon);

    // 分層群組
    terrainGroup = new THREE.Group();
    buildingsGroup = new THREE.Group();
    bordersGroup = new THREE.Group();
    highlightsGroup = new THREE.Group();
    siegeGroup = new THREE.Group();
    effectsGroup = new THREE.Group();
    scene.add(terrainGroup, buildingsGroup, bordersGroup, highlightsGroup, siegeGroup, effectsGroup);

    // Hover / Selected / 箭塔射程 3D 高亮環
    hoverRingMesh = new THREE.Mesh(
      sharedGeos.hexOutline,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide
      })
    );
    hoverRingMesh.position.y = GROUND_Y + 0.03;
    hoverRingMesh.visible = false;
    highlightsGroup.add(hoverRingMesh);

    selectedRingMesh = new THREE.Mesh(
      sharedGeos.hexOutline,
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.98,
        side: THREE.DoubleSide
      })
    );
    selectedRingMesh.position.y = GROUND_Y + 0.036;
    selectedRingMesh.visible = false;
    highlightsGroup.add(selectedRingMesh);

    const rangeR = HEX_R * SQRT3 * 2.15;
    towerRangeMesh = new THREE.Mesh(
      new THREE.RingGeometry(rangeR - 0.10, rangeR, 48),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide
      })
    );
    towerRangeMesh.rotation.x = -Math.PI / 2;
    towerRangeMesh.position.y = GROUND_Y + 0.04;
    towerRangeMesh.visible = false;
    highlightsGroup.add(towerRangeMesh);

    // 攻城目標脈動六角環
    targetHexRing = new THREE.Mesh(
      sharedGeos.hexOutline,
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide
      })
    );
    targetHexRing.position.y = GROUND_Y + 0.045;
    targetHexRing.visible = false;
    siegeGroup.add(targetHexRing);

    // 行軍終點光環
    marchTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.38, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide
      })
    );
    marchTargetRing.rotation.x = -Math.PI / 2;
    marchTargetRing.position.y = GROUND_Y + 0.06;
    marchTargetRing.visible = false;
    siegeGroup.add(marchTargetRing);

    raycaster = new THREE.Raycaster();
    groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y);

    initialized3D = true;
    apply3DTimeOfDay(currentTimeOfDay);
    resize3D();
    bind3DInteractions();
    return true;
  }

  /* -------------------- 3D 日照 / 夕陽 / 星夜大氣系統 -------------------- */
  function apply3DTimeOfDay(mode) {
    const normalized = (mode === "sunset" || mode === "night") ? mode : "day";
    currentTimeOfDay = normalized;
    try {
      localStorage.setItem(TIME_OF_DAY_KEY, normalized);
    } catch (_) {}

    const preset = TIME_OF_DAY_PRESETS[normalized] || TIME_OF_DAY_PRESETS.day;
    dirLightOffset = {
      x: preset.sunOffset.x,
      y: preset.sunOffset.y,
      z: preset.sunOffset.z
    };

    if (initialized3D && scene) {
      if (scene.background && scene.background.set) {
        scene.background.set(preset.sky);
      }
      if (scene.fog) {
        if (scene.fog.color && scene.fog.color.set) {
          scene.fog.color.set(preset.fog);
        }
        if (normalized === "night") {
          scene.fog.near = 44;
          scene.fog.far = 110;
        } else {
          scene.fog.near = 34;
          scene.fog.far = 82;
        }
      }
      if (hemiLight) {
        hemiLight.color.setHex(preset.hemiSky);
        hemiLight.groundColor.setHex(preset.hemiGround);
        hemiLight.intensity = preset.hemiIntensity;
      }
      if (dirLight) {
        dirLight.color.setHex(preset.dirColor);
        dirLight.intensity = preset.dirIntensity;
        dirLight.position.set(
          cam.x + dirLightOffset.x,
          dirLightOffset.y,
          cam.z + dirLightOffset.z
        );
      }
      if (oceanMesh && oceanMesh.material && oceanMesh.material.color) {
        oceanMesh.material.color.setHex(preset.ocean);
      }
      if (nightStars) {
        nightStars.visible = !!preset.starsVisible;
      }
      if (nightMoon) {
        nightMoon.visible = normalized === "night";
      }
      const glow = windowGlowMat || sharedMats.windowGlow;
      if (glow) {
        glow.emissive.setHex(preset.winEmissive);
        glow.emissiveIntensity = preset.winIntensity;
      }
    }

    return currentTimeOfDay;
  }

  function get3DTimeOfDay() {
    return currentTimeOfDay;
  }

  function set3DTimeOfDay(mode) {
    return apply3DTimeOfDay(mode);
  }

  function cycle3DTimeOfDay() {
    const idx = TIME_OF_DAY_ORDER.indexOf(currentTimeOfDay);
    const next = TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length];
    return apply3DTimeOfDay(next);
  }

  /* -------------------- 一鍵王國攝影快照 (3D + 2.5D/2D 通用) -------------------- */
  function drawPhotoBadge(pCtx, w, h, kingdomName) {
    const scale = Math.max(1, Math.min(2.2, w / 960));
    const padX = Math.round(16 * scale);
    const padY = Math.round(10 * scale);
    const margin = Math.round(18 * scale);
    const fontSize = Math.round(15 * scale);
    const text = `⬡ HEX REALM · ${kingdomName}`;

    pCtx.save();
    pCtx.font = `700 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    pCtx.textBaseline = "middle";
    pCtx.textAlign = "left";
    const tw = pCtx.measureText(text).width;
    const bw = tw + padX * 2;
    const bh = fontSize + padY * 2;
    const bx = w - bw - margin;
    const by = h - bh - margin;
    const radius = bh * 0.5;

    drawRoundedRect2D(pCtx, bx, by, bw, bh, radius);
    pCtx.fillStyle = "rgba(15, 23, 42, 0.84)";
    pCtx.fill();
    pCtx.strokeStyle = "rgba(250, 204, 21, 0.78)";
    pCtx.lineWidth = Math.max(1.2, 1.6 * scale);
    pCtx.stroke();

    pCtx.fillStyle = "#f8fafc";
    pCtx.fillText(text, bx + padX, by + bh * 0.5 + 0.5);
    pCtx.restore();
  }

  function captureKingdomPhoto() {
    const myK = App.state && (
      App.state.kingdom ||
      (App.state.playerId && App.worldKingdoms && App.worldKingdoms[App.state.playerId])
    );
    const kingdomName = (myK && (myK.kingdom_name || myK.name)) || "我的王國";

    let srcCanvas = null;
    if (activeMode === "3d" && initialized3D && renderer && scene && camera) {
      renderer.render(scene, camera);
      renderOverlay2D(performance.now());
      srcCanvas = renderer.domElement;
    } else {
      if (origRenderMap) origRenderMap();
      srcCanvas = App.$("#mapCanvas");
    }

    if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) {
      return false;
    }

    const out = document.createElement("canvas");
    out.width = srcCanvas.width;
    out.height = srcCanvas.height;
    const pCtx = out.getContext("2d");
    if (!pCtx) return false;

    pCtx.drawImage(srcCanvas, 0, 0, out.width, out.height);
    drawPhotoBadge(pCtx, out.width, out.height, kingdomName);

    const dataUrl = out.toDataURL("image/png");
    const link = document.createElement("a");
    link.download = "hex_realm_kingdom.png";
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }

  function resize3D() {
    if (!initialized3D || !hostEl || !renderer || !camera) return;
    const rect = hostEl.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width || App.view.w || window.innerWidth));
    const h = Math.max(1, Math.floor(rect.height || App.view.h || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    if (overlayCanvas) {
      overlayCanvas.width = Math.floor(w * dpr);
      overlayCanvas.height = Math.floor(h * dpr);
      overlayCanvas.style.width = w + "px";
      overlayCanvas.style.height = h + "px";
    }
  }

  /* -------------------- 動態視窗地形、建築與國界重建 -------------------- */
  function computeWorldSignature(cq, cr) {
    const kingdoms = App.worldKingdoms || {};
    const tileOwner = App.tileOwnerIndex || {};
    const siege = App.state.siege;
    const myId = App.state.playerId || "";
    let hash = 2166136261;
    const mix = (n) => {
      hash ^= n | 0;
      hash = Math.imul(hash, 16777619);
    };

    mix(cq);
    mix(cr);
    mix(siege ? 1 : 0);

    const R = App.CONFIG.WORLD_RADIUS;
    for (let dr = -WINDOW_RADIUS; dr <= WINDOW_RADIUS; dr++) {
      const r = cr + dr;
      const qMin = Math.max(-WINDOW_RADIUS, -WINDOW_RADIUS - dr);
      const qMax = Math.min(WINDOW_RADIUS, WINDOW_RADIUS - dr);
      for (let dq = qMin; dq <= qMax; dq++) {
        const q = cq + dq;
        if (App.hexDistance(q, r, 0, 0) > R) continue;
        const key = `${q}_${r}`;
        const ownerId = tileOwner[key];
        if (!ownerId) continue;
        mix(q * 31 + r);
        mix(ownerId.length);
        mix(ownerId.charCodeAt(0) || 0);
        if (ownerId === myId) mix(997);
        const k = kingdoms[ownerId];
        const t = k && k.tiles && k.tiles[key];
        if (t && t.type) {
          mix(t.type.charCodeAt(0) * 17 + (t.lv || 1));
        }
        if (siege && siege.brokenTiles && siege.brokenTiles[key]) {
          mix(7777);
        }
      }
    }
    return String(hash >>> 0);
  }

  function clearGroup(grp) {
    while (grp.children.length > 0) {
      grp.remove(grp.children[0]);
    }
  }

  function rebuildWorldWindow(cq, cr) {
    if (!initialized3D) return;
    const THREE = window.THREE;
    const R = App.CONFIG.WORLD_RADIUS;
    const kingdoms = App.worldKingdoms || {};
    const tileOwner = App.tileOwnerIndex || {};
    const myId = App.state.playerId;
    const siege = App.state.siege;
    const siegeTargetOwner = siege ? (siege.defenderId || siege.targetAccountId || siege.targetId) : null;

    // 1. 收集視窗內所有陸地、裝飾、建築、國界與可擴張格
    const landTiles = [];
    const pineTransforms = [];
    const crystalTransforms = [];
    const wheatTransforms = [];
    const borderBars = [];
    const expandableCoords = [];
    const buildingJobs = [];
    const wallBeamJobs = [];

    // 可擴張集合（非攻城模式）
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
          if (!tileOwner[nk] && getCachedTerrain3D(nq, nr) !== "water") {
            expandableSet.add(nk);
          }
        }
      }
    }

    const tmpCol = new THREE.Color();
    const bannerColObj = new THREE.Color();

    for (let dr = -WINDOW_RADIUS; dr <= WINDOW_RADIUS; dr++) {
      const r = cr + dr;
      const qMin = Math.max(-WINDOW_RADIUS, -WINDOW_RADIUS - dr);
      const qMax = Math.min(WINDOW_RADIUS, WINDOW_RADIUS - dr);
      for (let dq = qMin; dq <= qMax; dq++) {
        const q = cq + dq;
        if (App.hexDistance(q, r, 0, 0) > R) continue;
        const terrain = getCachedTerrain3D(q, r);
        if (terrain === "water") continue;

        const pos = hexTo3D(q, r);
        const h32 = App.hash32(q, r);
        const key = `${q}_${r}`;
        const ownerId = tileOwner[key];
        const ownerKingdom = ownerId ? kingdoms[ownerId] : null;
        const tileData = ownerKingdom && ownerKingdom.tiles ? ownerKingdom.tiles[key] : null;
        const hasBuilding = !!(tileData && tileData.type && App.FACILITIES[tileData.type]);

        // 地塊顏色（地形原色 + 陣營旗幟柔和染色）
        const alt = (h32 & 1) === 1;
        let baseHex = TERRAIN_HEX_COLORS[terrain] || TERRAIN_HEX_COLORS.grass;
        if (alt && TERRAIN_HEX_COLORS[terrain + "Alt"]) {
          baseHex = TERRAIN_HEX_COLORS[terrain + "Alt"];
        }
        tmpCol.setHex(baseHex);

        const bannerColor = (ownerKingdom && ownerKingdom.banner_color) || "#2563eb";
        if (ownerId) {
          bannerColObj.set(bannerColor);
          tmpCol.lerp(bannerColObj, 0.22);
        }

        // 攻城模式下非目標地塊微暗聚焦
        if (siege && ownerId !== siegeTargetOwner) {
          tmpCol.multiplyScalar(0.68);
        }

        // 微小高度起伏讓 Polytopia 地形更生動
        const yJitter = ((h32 % 5) - 2) * 0.008;
        landTiles.push({
          x: pos.x,
          y: yJitter,
          z: pos.z,
          color: tmpCol.clone()
        });

        // 國界光條（只在相鄰非同陣營的邊上生成）
        if (ownerId) {
          for (let d = 0; d < 6; d++) {
            const nq = q + App.EDGE_DIRS[d][0];
            const nr = r + App.EDGE_DIRS[d][1];
            const nk = `${nq}_${nr}`;
            if (tileOwner[nk] !== ownerId) {
              const c0 = HEX_CORNERS_3D[d];
              const c1 = HEX_CORNERS_3D[(d + 1) % 6];
              const mx = pos.x + (c0.x + c1.x) * 0.465;
              const mz = pos.z + (c0.z + c1.z) * 0.465;
              const ang = Math.atan2(c1.z - c0.z, c1.x - c0.x);
              borderBars.push({
                x: mx,
                y: GROUND_Y + yJitter + 0.028,
                z: mz,
                rotY: -ang,
                color: new THREE.Color(bannerColor).offsetHSL(0, 0.08, 0.08)
              });
            }
          }
        } else if (expandableSet && expandableSet.has(key)) {
          expandableCoords.push({ x: pos.x, y: GROUND_Y + yJitter + 0.022, z: pos.z });
        }

        // 建築與連續城牆
        if (hasBuilding) {
          const isSiegeTarget = !!(siege && ownerId === siegeTargetOwner);
          const isBroken = !!(
            isSiegeTarget &&
            ((siege.brokenTiles && siege.brokenTiles[key]) ||
              (siege.tileHp && typeof siege.tileHp[key] === "number" && siege.tileHp[key] <= 0))
          );

          buildingJobs.push({
            type: tileData.type,
            lv: tileData.lv || 1,
            bannerColor,
            isBroken,
            x: pos.x,
            y: GROUND_Y + yJitter,
            z: pos.z,
            rotY: tileData.type === "capital" || tileData.type === "wall" ? 0 : ((h32 % 6) * Math.PI) / 3
          });

          if (!isBroken && tileData.type === "wall") {
            for (let d = 0; d < 6; d++) {
              const nq = q + App.EDGE_DIRS[d][0];
              const nr = r + App.EDGE_DIRS[d][1];
              const nk = `${nq}_${nr}`;
              const nt = ownerKingdom.tiles[nk];
              if (!nt || !nt.type) continue;
              const isWallNeighbor = nt.type === "wall";
              if (isWallNeighbor && d >= 3) continue;
              if (!isWallNeighbor && nt.type !== "tower" && nt.type !== "capital") continue;

              const nBroken = !!(
                isSiegeTarget &&
                ((siege.brokenTiles && siege.brokenTiles[nk]) ||
                  (siege.tileHp && typeof siege.tileHp[nk] === "number" && siege.tileHp[nk] <= 0))
              );
              if (nBroken) continue;

              const nPos = hexTo3D(nq, nr);
              wallBeamJobs.push({ x1: pos.x, z1: pos.z, x2: nPos.x, z2: nPos.z });
            }
          }
        } else {
          // 未建設地塊上的 3D 生態裝飾
          if (terrain === "forest") {
            const treeCount = 2 + (h32 % 2);
            for (let t = 0; t < treeCount; t++) {
              const ang = ((h32 >> (t * 4)) % 628) * 0.01;
              const rad = 0.20 + (((h32 >> (t * 3 + 2)) % 10) * 0.032);
              const sc = 0.82 + (((h32 >> (t * 2 + 5)) % 6) * 0.065);
              pineTransforms.push({
                x: pos.x + Math.cos(ang) * rad,
                y: GROUND_Y + yJitter,
                z: pos.z + Math.sin(ang) * rad,
                s: sc
              });
            }
          } else if (terrain === "gold_vein") {
            const cCount = 2 + (h32 % 2);
            for (let c = 0; c < cCount; c++) {
              const ang = ((h32 >> (c * 5)) % 628) * 0.01;
              const rad = 0.16 + c * 0.15;
              crystalTransforms.push({
                x: pos.x + Math.cos(ang) * rad,
                y: GROUND_Y + yJitter + 0.12,
                z: pos.z + Math.sin(ang) * rad,
                sx: 0.7 + (c % 2) * 0.25,
                sy: 1.2 + ((h32 + c) % 4) * 0.25,
                sz: 0.7 + (c % 2) * 0.25,
                rotY: ang
              });
            }
          } else if (terrain === "wheat") {
            for (let w = 0; w < 3; w++) {
              wheatTransforms.push({
                x: pos.x + (w - 1) * 0.16,
                y: GROUND_Y + yJitter + 0.045,
                z: pos.z + ((w % 2) - 0.5) * 0.22,
                rotY: ((h32 % 6) * Math.PI) / 6
              });
            }
          }
        }
      }
    }

    // 2. 重建 InstancedMesh 地形與生態裝飾
    clearGroup(terrainGroup);
    const dummy = new THREE.Object3D();

    if (landTiles.length > 0) {
      hexInstancedMesh = new THREE.InstancedMesh(sharedGeos.hexPrism, sharedMats.hexBase, landTiles.length);
      hexInstancedMesh.receiveShadow = true;
      hexInstancedMesh.castShadow = false;
      for (let i = 0; i < landTiles.length; i++) {
        const lt = landTiles[i];
        dummy.position.set(lt.x, lt.y, lt.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hexInstancedMesh.setMatrixAt(i, dummy.matrix);
        hexInstancedMesh.setColorAt(i, lt.color);
      }
      hexInstancedMesh.instanceMatrix.needsUpdate = true;
      if (hexInstancedMesh.instanceColor) hexInstancedMesh.instanceColor.needsUpdate = true;
      terrainGroup.add(hexInstancedMesh);
    }

    if (pineTransforms.length > 0) {
      pineTrunkInst = new THREE.InstancedMesh(sharedGeos.pineTrunk, sharedMats.trunk, pineTransforms.length);
      pineCone1Inst = new THREE.InstancedMesh(sharedGeos.pineCone1, sharedMats.pine1, pineTransforms.length);
      pineCone2Inst = new THREE.InstancedMesh(sharedGeos.pineCone2, sharedMats.pine2, pineTransforms.length);
      pineCone1Inst.castShadow = true;
      pineCone2Inst.castShadow = true;
      for (let i = 0; i < pineTransforms.length; i++) {
        const p = pineTransforms[i];
        dummy.rotation.set(0, i * 1.1, 0);
        dummy.scale.set(p.s, p.s, p.s);

        dummy.position.set(p.x, p.y + 0.14 * p.s, p.z);
        dummy.updateMatrix();
        pineTrunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 0.40 * p.s, p.z);
        dummy.updateMatrix();
        pineCone1Inst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 0.64 * p.s, p.z);
        dummy.updateMatrix();
        pineCone2Inst.setMatrixAt(i, dummy.matrix);
      }
      pineTrunkInst.instanceMatrix.needsUpdate = true;
      pineCone1Inst.instanceMatrix.needsUpdate = true;
      pineCone2Inst.instanceMatrix.needsUpdate = true;
      terrainGroup.add(pineTrunkInst, pineCone1Inst, pineCone2Inst);
    }

    if (crystalTransforms.length > 0) {
      crystalInst = new THREE.InstancedMesh(sharedGeos.crystal, sharedMats.crystal, crystalTransforms.length);
      crystalInst.castShadow = true;
      for (let i = 0; i < crystalTransforms.length; i++) {
        const c = crystalTransforms[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0.18, c.rotY, -0.15);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        crystalInst.setMatrixAt(i, dummy.matrix);
      }
      crystalInst.instanceMatrix.needsUpdate = true;
      terrainGroup.add(crystalInst);
    }

    if (wheatTransforms.length > 0) {
      wheatTuftInst = new THREE.InstancedMesh(sharedGeos.wheatTuft, sharedMats.wheatTuft, wheatTransforms.length);
      for (let i = 0; i < wheatTransforms.length; i++) {
        const w = wheatTransforms[i];
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        wheatTuftInst.setMatrixAt(i, dummy.matrix);
      }
      wheatTuftInst.instanceMatrix.needsUpdate = true;
      terrainGroup.add(wheatTuftInst);
    }

    // 3. 重建國界光條與可擴張邊界
    clearGroup(bordersGroup);
    if (borderBars.length > 0) {
      borderBarInst = new THREE.InstancedMesh(sharedGeos.borderBar, sharedMats.borderBar, borderBars.length);
      for (let i = 0; i < borderBars.length; i++) {
        const b = borderBars[i];
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        borderBarInst.setMatrixAt(i, dummy.matrix);
        borderBarInst.setColorAt(i, b.color);
      }
      borderBarInst.instanceMatrix.needsUpdate = true;
      if (borderBarInst.instanceColor) borderBarInst.instanceColor.needsUpdate = true;
      bordersGroup.add(borderBarInst);
    }

    if (expandableCoords.length > 0) {
      expandRingInst = new THREE.InstancedMesh(sharedGeos.hexOutline, sharedMats.expandRing, expandableCoords.length);
      for (let i = 0; i < expandableCoords.length; i++) {
        const e = expandableCoords[i];
        dummy.position.set(e.x, e.y, e.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.96, 1, 0.96);
        dummy.updateMatrix();
        expandRingInst.setMatrixAt(i, dummy.matrix);
      }
      expandRingInst.instanceMatrix.needsUpdate = true;
      bordersGroup.add(expandRingInst);
    }

    // 4. 重建 3D 建築與無縫 3D 城牆橫樑
    clearGroup(buildingsGroup);
    animatedWindmills = [];
    animatedFlags = [];

    for (let i = 0; i < buildingJobs.length; i++) {
      const bj = buildingJobs[i];
      const tpl = bj.isBroken
        ? getBrokenTemplate()
        : getBuildingTemplate(bj.type, bj.bannerColor, bj.lv);
      const inst = tpl.clone();
      inst.position.set(bj.x, bj.y, bj.z);
      inst.rotation.y = bj.rotY;

      // 蒐集風車葉片與旗幟供每幀動畫
      if (!bj.isBroken && (bj.type === "farm" || bj.type === "capital" || bj.type === "barracks")) {
        inst.traverse((child) => {
          if (child.userData && child.userData.anim === "windmill") {
            animatedWindmills.push(child);
          } else if (child.userData && child.userData.anim === "flag") {
            animatedFlags.push(child);
          }
        });
      }
      buildingsGroup.add(inst);
    }

    for (let i = 0; i < wallBeamJobs.length; i++) {
      const wb = wallBeamJobs[i];
      buildingsGroup.add(createWallBeamSegment(wb.x1, wb.z1, wb.x2, wb.z2));
    }

    builtCenterQ = cq;
    builtCenterR = cr;
  }

  /* -------------------- 3D 攻城動態物件更新（部隊、路線、護盾、特效） -------------------- */
  function updateSiege3D(now) {
    const THREE = window.THREE;
    const siege = App.state.siege;

    if (!siege) {
      if (attackerSquadGroup) attackerSquadGroup.visible = false;
      if (defenderSquadGroup) defenderSquadGroup.visible = false;
      if (marchPathLine) marchPathLine.visible = false;
      if (marchTargetRing) marchTargetRing.visible = false;
      if (targetHexRing) targetHexRing.visible = false;
      if (shieldDomesMap.size > 0) {
        shieldDomesMap.forEach((dome) => siegeGroup.remove(dome));
        shieldDomesMap.clear();
      }
      return;
    }

    const kingdoms = App.worldKingdoms || {};
    const myId = App.state.playerId;
    const myKingdom = myId ? kingdoms[myId] : null;
    const myBannerColor = (myKingdom && myKingdom.banner_color) || "#2563eb";
    const defId = siege.defenderId || siege.targetAccountId || siege.targetId;
    const defKingdom = defId ? kingdoms[defId] : null;
    const defBannerColor = (defKingdom && defKingdom.banner_color) || "#ef4444";

    // 1. 知識護盾 3D 青色半透明能量穹頂
    const activeShieldKeys = new Set();
    if (siege.shieldActive) {
      for (const k in siege.shieldActive) {
        if (siege.shieldActive[k]) activeShieldKeys.add(k);
      }
    }
    for (const [k, dome] of shieldDomesMap.entries()) {
      if (!activeShieldKeys.has(k)) {
        siegeGroup.remove(dome);
        shieldDomesMap.delete(k);
      }
    }
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.007);
    activeShieldKeys.forEach((k) => {
      let dome = shieldDomesMap.get(k);
      if (!dome) {
        const domeGeo = new THREE.SphereGeometry(0.92, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5);
        const domeMat = new THREE.MeshStandardMaterial({
          color: 0x06b6d4,
          emissive: 0x22d3ee,
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.30,
          roughness: 0.15,
          side: THREE.DoubleSide,
          depthWrite: false
        });
        dome = new THREE.Mesh(domeGeo, domeMat);
        const { q, r } = App.parseTileKey(k);
        const p = hexTo3D(q, r);
        dome.position.set(p.x, GROUND_Y, p.z);
        siegeGroup.add(dome);
        shieldDomesMap.set(k, dome);
      }
      dome.material.opacity = 0.24 + pulse * 0.14;
      const sc = 0.98 + pulse * 0.04;
      dome.scale.set(sc, sc, sc);
    });

    // 2. 脈動攻城目標環
    if (siege.targetKey) {
      const { q, r } = App.parseTileKey(siege.targetKey);
      const p = hexTo3D(q, r);
      targetHexRing.position.set(p.x, GROUND_Y + 0.045, p.z);
      const isShielded = activeShieldKeys.has(siege.targetKey);
      targetHexRing.material.color.setHex(isShielded ? 0x06b6d4 : 0xef4444);
      const sc = 0.96 + pulse * 0.07;
      targetHexRing.scale.set(sc, 1, sc);
      targetHexRing.visible = true;
    } else {
      targetHexRing.visible = false;
    }

    // 3. 我方與敵方 3D 騎士方陣位置插值與動態動畫
    const army = siege.army;
    const enemy = siege.enemyArmy;
    const hasEnemy = !!(enemy && enemy.soldiers > 0);

    let ax = 0;
    let az = 0;
    let aDirX = 0;
    let aDirZ = 1;
    if (army) {
      const tA = Math.min(1, Math.max(0, (now - (army.moveStart || 0)) / 850));
      const fA = hexTo3D(
        typeof army.fromQ === "number" ? army.fromQ : army.q,
        typeof army.fromR === "number" ? army.fromR : army.r
      );
      const toA = hexTo3D(army.q, army.r);
      ax = fA.x + (toA.x - fA.x) * tA;
      az = fA.z + (toA.z - fA.z) * tA;
      if (Math.hypot(toA.x - fA.x, toA.z - fA.z) > 0.01) {
        aDirX = toA.x - fA.x;
        aDirZ = toA.z - fA.z;
      }
    }

    let ex = 0;
    let ez = 0;
    if (hasEnemy) {
      const tE = Math.min(1, Math.max(0, (now - (enemy.moveStart || 0)) / 850));
      const fE = hexTo3D(
        typeof enemy.fromQ === "number" ? enemy.fromQ : enemy.q,
        typeof enemy.fromR === "number" ? enemy.fromR : enemy.r
      );
      const toE = hexTo3D(enemy.q, enemy.r);
      ex = fE.x + (toE.x - fE.x) * tE;
      ez = fE.z + (toE.z - fE.z) * tE;
    }

    let drawAx = ax;
    let drawEx = ex;
    if (army && hasEnemy) {
      const dx = ax - ex;
      const dz = az - ez;
      if (army.state === "clashing" || (army.q === enemy.q && army.r === enemy.r) || dx * dx + dz * dz < 0.36) {
        drawAx -= 0.34;
        drawEx += 0.34;
      }
    }

    // 我方部隊
    const aCount = Math.max(0, Math.round(siege.soldiersLeft || 0));
    if (army && aCount > 0) {
      const needSize = aCount >= 26 ? 5 : aCount >= 11 ? 4 : 3;
      if (!attackerSquadGroup || attackerSquadMeta.size !== needSize || attackerSquadMeta.color !== myBannerColor) {
        if (attackerSquadGroup) siegeGroup.remove(attackerSquadGroup);
        attackerSquadGroup = createKnightSquad3D(aCount, myBannerColor);
        attackerSquadMeta = { size: needSize, color: myBannerColor };
        siegeGroup.add(attackerSquadGroup);
      }
      attackerSquadGroup.visible = true;
      attackerSquadGroup.position.set(drawAx, GROUND_Y, az);
      attackerSquadGroup.rotation.y = Math.atan2(aDirX, aDirZ);
      animateSquadKnights(attackerSquadGroup, army.state, 1, now);
    } else if (attackerSquadGroup) {
      attackerSquadGroup.visible = false;
    }

    // 敵方部隊
    if (hasEnemy) {
      const eCount = Math.round(enemy.soldiers);
      const needSize = eCount >= 26 ? 5 : eCount >= 11 ? 4 : 3;
      if (!defenderSquadGroup || defenderSquadMeta.size !== needSize || defenderSquadMeta.color !== defBannerColor) {
        if (defenderSquadGroup) siegeGroup.remove(defenderSquadGroup);
        defenderSquadGroup = createKnightSquad3D(eCount, defBannerColor);
        defenderSquadMeta = { size: needSize, color: defBannerColor };
        siegeGroup.add(defenderSquadGroup);
      }
      defenderSquadGroup.visible = true;
      defenderSquadGroup.position.set(drawEx, GROUND_Y, ez);
      defenderSquadGroup.rotation.y = Math.atan2(ax - ex, az - ez);
      const eState = army && army.state === "clashing" ? "clashing" : "marching";
      animateSquadKnights(defenderSquadGroup, eState, -1, now);
    } else if (defenderSquadGroup) {
      defenderSquadGroup.visible = false;
    }

    // 4. 3D 地面虛線行軍路徑
    if (army && Array.isArray(army.path) && army.path.length > 0) {
      const pts = [new THREE.Vector3(ax, GROUND_Y + 0.08, az)];
      let lastP = null;
      for (let i = 0; i < army.path.length; i++) {
        const sp = hexTo3D(army.path[i].q, army.path[i].r);
        lastP = new THREE.Vector3(sp.x, GROUND_Y + 0.08, sp.z);
        pts.push(lastP);
      }
      if (marchPathLine) {
        siegeGroup.remove(marchPathLine);
        marchPathLine.geometry.dispose();
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineDashedMaterial({
        color: 0xf59e0b,
        dashSize: 0.28,
        gapSize: 0.18
      });
      marchPathLine = new THREE.Line(lineGeo, lineMat);
      marchPathLine.computeLineDistances();
      siegeGroup.add(marchPathLine);

      if (lastP) {
        marchTargetRing.position.set(lastP.x, GROUND_Y + 0.06, lastP.z);
        const sRing = 0.92 + pulse * 0.18;
        marchTargetRing.scale.set(sRing, sRing, 1);
        marchTargetRing.visible = true;
      }
    } else {
      if (marchPathLine) marchPathLine.visible = false;
      marchTargetRing.visible = false;
    }
  }

  function animateSquadKnights(group, state, dir, now) {
    const isCombat = state === "clashing" || state === "sieging";
    for (let i = 0; i < group.children.length; i++) {
      const k = group.children[i];
      const bx = k.userData.baseX || 0;
      const bz = k.userData.baseZ || 0;
      if (state === "marching") {
        k.position.set(bx, Math.abs(Math.sin(now * 0.012 + i)) * 0.12, bz);
      } else if (isCombat) {
        const lunge = Math.sin(now * 0.018 + i) * 0.12 * dir;
        k.position.set(bx, 0, bz + lunge);
      } else {
        k.position.set(bx, 0, bz);
      }
    }
  }

  /* -------------------- 3D 攻城特效系統 -------------------- */
  function spawnSiegeEffect3D(type, fromQ, fromR, toQ, toR, text) {
    const THREE = window.THREE;
    const from = hexTo3D(fromQ, fromR);
    const to = hexTo3D(toQ, toR);
    const durations = {
      arrow: 440,
      strike: 640,
      float: 1150,
      reinforce: 880,
      clash: 520
    };

    const ef = {
      type,
      from,
      to,
      text: text || "",
      start: performance.now(),
      duration: durations[type] || 700,
      mesh: null
    };

    if (initialized3D && effectsGroup) {
      if (type === "arrow") {
        const arrowGrp = new THREE.Group();
        const shaft = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 0.55, 5),
          new THREE.MeshBasicMaterial({ color: 0xfef08a })
        );
        shaft.rotation.x = Math.PI / 2;
        arrowGrp.add(shaft);
        const head = new THREE.Mesh(
          new THREE.ConeGeometry(0.06, 0.16, 5),
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        head.rotation.x = Math.PI / 2;
        head.position.z = 0.30;
        arrowGrp.add(head);
        effectsGroup.add(arrowGrp);
        ef.mesh = arrowGrp;
      } else if (type === "strike") {
        const strikeGrp = new THREE.Group();
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.10, 0.24, 7.5, 6),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.92 })
        );
        bolt.position.y = 3.75;
        strikeGrp.add(bolt);

        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.11, 7.5, 6),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
        );
        core.position.y = 3.75;
        strikeGrp.add(core);

        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.32, 0.52, 24),
          new THREE.MeshBasicMaterial({
            color: 0xf97316,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide
          })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.08;
        strikeGrp.add(ring);

        strikeGrp.position.set(to.x, GROUND_Y, to.z);
        strikeGrp.userData = { bolt, core, ring };
        effectsGroup.add(strikeGrp);
        ef.mesh = strikeGrp;
      } else if (type === "reinforce") {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.38, 0.52, 4.2, 12, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0x10b981,
            transparent: true,
            opacity: 0.65,
            side: THREE.DoubleSide,
            depthWrite: false
          })
        );
        beam.position.set(to.x, GROUND_Y + 2.1, to.z);
        effectsGroup.add(beam);
        ef.mesh = beam;
      } else if (type === "clash") {
        const clashGrp = new THREE.Group();
        const sparks = [];
        const sparkGeo = new THREE.BoxGeometry(0.05, 0.05, 0.22);
        for (let k = 0; k < 8; k++) {
          const ang = (k * Math.PI) / 4;
          const sp = new THREE.Mesh(
            sparkGeo,
            new THREE.MeshBasicMaterial({ color: k % 2 === 0 ? 0xfacc15 : 0xffffff, transparent: true, opacity: 1 })
          );
          sp.userData.dirX = Math.cos(ang);
          sp.userData.dirZ = Math.sin(ang);
          sp.userData.dirY = 0.4 + (k % 3) * 0.25;
          sp.rotation.y = -ang + Math.PI / 2;
          clashGrp.add(sp);
          sparks.push(sp);
        }
        clashGrp.position.set((from.x + to.x) * 0.5, GROUND_Y + 0.35, (from.z + to.z) * 0.5);
        clashGrp.userData.sparks = sparks;
        effectsGroup.add(clashGrp);
        ef.mesh = clashGrp;
      }
    }

    effects3D.push(ef);
  }

  function updateEffects3D(now) {
    if (effects3D.length === 0) return;
    const alive = [];

    for (let i = 0; i < effects3D.length; i++) {
      const ef = effects3D[i];
      const t = (now - ef.start) / ef.duration;
      if (t >= 1) {
        if (ef.mesh && effectsGroup) {
          effectsGroup.remove(ef.mesh);
        }
        continue;
      }
      alive.push(ef);

      if (!ef.mesh) continue;

      if (ef.type === "arrow") {
        const x = ef.from.x + (ef.to.x - ef.from.x) * t;
        const z = ef.from.z + (ef.to.z - ef.from.z) * t;
        const y = GROUND_Y + 0.55 + Math.sin(t * Math.PI) * 2.1;

        const nt = Math.min(1, t + 0.05);
        const nx = ef.from.x + (ef.to.x - ef.from.x) * nt;
        const nz = ef.from.z + (ef.to.z - ef.from.z) * nt;
        const ny = GROUND_Y + 0.55 + Math.sin(nt * Math.PI) * 2.1;

        ef.mesh.position.set(x, y, z);
        ef.mesh.lookAt(nx, ny, nz);
      } else if (ef.type === "strike") {
        const { bolt, core, ring } = ef.mesh.userData;
        const boltAlpha = t < 0.45 ? 1 - t / 0.45 : 0;
        bolt.visible = boltAlpha > 0;
        core.visible = boltAlpha > 0;
        bolt.material.opacity = boltAlpha * 0.92;
        core.material.opacity = boltAlpha;
        const rScale = 0.6 + t * 2.8;
        ring.scale.set(rScale, rScale, 1);
        ring.material.opacity = Math.max(0, 1 - t);
      } else if (ef.type === "reinforce") {
        ef.mesh.material.opacity = Math.sin(t * Math.PI) * 0.62;
        const s = 0.85 + t * 0.4;
        ef.mesh.scale.set(s, 1, s);
      } else if (ef.type === "clash") {
        const sparks = ef.mesh.userData.sparks || [];
        const fade = 1 - t;
        for (let k = 0; k < sparks.length; k++) {
          const sp = sparks[k];
          const dist = 0.1 + t * 0.95;
          sp.position.set(
            sp.userData.dirX * dist,
            sp.userData.dirY * t * 0.7 - t * t * 0.45,
            sp.userData.dirZ * dist
          );
          sp.material.opacity = fade;
        }
      }
    }

    effects3D = alive;
  }

  /* -------------------- 2D 螢幕空間銳利文字/血條/名牌疊層 (#map3dOverlay) -------------------- */
  let projVec = null;

  function projectToScreen(wx, wy, wz, w, h) {
    if (!projVec) projVec = new window.THREE.Vector3();
    projVec.set(wx, wy, wz);
    projVec.project(camera);
    if (projVec.z > 1) return null;
    const sx = (projVec.x * 0.5 + 0.5) * w;
    const sy = (-projVec.y * 0.5 + 0.5) * h;
    if (sx < -120 || sx > w + 120 || sy < -80 || sy > h + 80) return null;
    return { x: sx, y: sy };
  }

  function drawRoundedRect2D(ctx, x, y, w, h, r) {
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

  function renderOverlay2D(now) {
    if (!overlayCtx || !overlayCanvas || !camera) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = overlayCanvas.width / dpr;
    const h = overlayCanvas.height / dpr;

    overlayCtx.save();
    overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    overlayCtx.clearRect(0, 0, w, h);

    const kingdoms = App.worldKingdoms || {};
    const myId = App.state.playerId;
    const siege = App.state.siege;
    const siegeTargetOwner = siege ? (siege.defenderId || siege.targetAccountId || siege.targetId) : null;
    const centerHex = pixelToHex3D(cam.x, cam.z);

    // 1. 王國首都名牌 + 己方施工倒數膠囊
    for (const ownerId in kingdoms) {
      if (!Object.prototype.hasOwnProperty.call(kingdoms, ownerId)) continue;
      const k = kingdoms[ownerId];
      if (!k || !k.tiles) continue;
      const isMine = ownerId === myId;
      const bannerColor = k.banner_color || "#2563eb";

      for (const key in k.tiles) {
        if (!Object.prototype.hasOwnProperty.call(k.tiles, key)) continue;
        const td = k.tiles[key];
        if (!td) continue;
        const { q, r } = App.parseTileKey(key);
        if (App.hexDistance(q, r, centerHex.q, centerHex.r) > WINDOW_RADIUS) continue;

        const p = hexTo3D(q, r);

        // 首都浮動名牌
        if (td.type === "capital" && cam.dist <= 38) {
          const sp = projectToScreen(p.x, GROUND_Y + 2.85, p.z, w, h);
          if (sp) {
            const rawName = k.kingdom_name || k.name || "未命名王國";
            const rk = App.getKingdomRankTier ? App.getKingdomRankTier(ownerId) : null;
            const titleStr = rk && rk.tier ? `${rk.tier.icon} ${rk.tier.name}` : "";
            const prefix = isMine ? "⭐ " : (App.isAlly && App.isAlly(ownerId)) ? "🤝 " : "";
            const name = titleStr ? `${prefix}${titleStr} · ${rawName}` : `${prefix}${rawName}`;
            overlayCtx.font = "bold 12px system-ui, -apple-system, sans-serif";
            overlayCtx.textBaseline = "middle";
            const tw = overlayCtx.measureText(name).width;
            const pw = tw + 26;
            const ph = 21;
            const px = sp.x - pw * 0.5;
            const py = sp.y - ph * 0.5;

            drawRoundedRect2D(overlayCtx, px, py, pw, ph, 10.5);
            overlayCtx.fillStyle = "rgba(15, 23, 42, 0.86)";
            overlayCtx.fill();
            overlayCtx.strokeStyle = isMine
              ? "rgba(250, 204, 21, 0.85)"
              : App.isAlly && App.isAlly(ownerId)
                ? "rgba(56, 189, 248, 0.8)"
                : "rgba(255, 255, 255, 0.25)";
            overlayCtx.lineWidth = 1.3;
            overlayCtx.stroke();

            overlayCtx.fillStyle = bannerColor;
            overlayCtx.beginPath();
            overlayCtx.arc(px + 10, sp.y, 4, 0, Math.PI * 2);
            overlayCtx.fill();
            overlayCtx.strokeStyle = "rgba(255,255,255,0.8)";
            overlayCtx.lineWidth = 0.9;
            overlayCtx.stroke();

            overlayCtx.fillStyle = "#f8fafc";
            overlayCtx.textAlign = "left";
            overlayCtx.fillText(name, px + 18, sp.y + 0.5);
          }
        }

        // 己方施工倒數膠囊
        if (isMine && !siege && App.getTileBusyRemaining) {
          const remSec = App.getTileBusyRemaining(td);
          if (remSec > 0) {
            const yHeight = td.type === "capital" ? 3.35 : 1.45;
            const sp = projectToScreen(p.x, GROUND_Y + yHeight, p.z, w, h);
            if (sp) {
              const label = `⏱ ${App.formatDuration(remSec)}`;
              overlayCtx.font = "bold 11px system-ui, -apple-system, sans-serif";
              overlayCtx.textBaseline = "middle";
              overlayCtx.textAlign = "center";
              const tw = overlayCtx.measureText(label).width;
              const pw = tw + 14;
              const ph = 19;
              drawRoundedRect2D(overlayCtx, sp.x - pw * 0.5, sp.y - ph * 0.5, pw, ph, 9.5);
              overlayCtx.fillStyle = "rgba(217, 119, 6, 0.94)";
              overlayCtx.fill();
              overlayCtx.strokeStyle = "rgba(254, 243, 199, 0.95)";
              overlayCtx.lineWidth = 1.2;
              overlayCtx.stroke();
              overlayCtx.fillStyle = "#ffffff";
              overlayCtx.fillText(label, sp.x, sp.y + 0.5);
            }
          }
        }

        // 攻城建築血條
        if (siege && ownerId === siegeTargetOwner && td.type && App.FACILITIES[td.type]) {
          const isBroken = !!(
            (siege.brokenTiles && siege.brokenTiles[key]) ||
            (siege.tileHp && typeof siege.tileHp[key] === "number" && siege.tileHp[key] <= 0)
          );
          if (!isBroken) {
            const facMeta = App.FACILITIES[td.type];
            const lv = Math.max(1, Number(td.lv) || 1);
            const maxHp = (siege.tileMaxHp && siege.tileMaxHp[key]) || (facMeta.hp ? facMeta.hp[lv] : 100);
            const curHp = (siege.tileHp && typeof siege.tileHp[key] === "number") ? siege.tileHp[key] : maxHp;
            const isShielded = !!(siege.shieldActive && siege.shieldActive[key]);
            const barY = td.type === "capital" ? 2.45 : td.type === "tower" ? 2.05 : 1.25;
            const sp = projectToScreen(p.x, GROUND_Y + barY, p.z, w, h);
            if (sp) {
              const bw = 42;
              const bh = 6;
              const bx = sp.x - bw * 0.5;
              const by = sp.y - bh * 0.5;
              const ratio = Math.max(0, Math.min(1, maxHp > 0 ? curHp / maxHp : 0));

              overlayCtx.fillStyle = "rgba(15, 23, 42, 0.85)";
              drawRoundedRect2D(overlayCtx, bx - 1.5, by - 1.5, bw + 3, bh + 3, 3.5);
              overlayCtx.fill();

              overlayCtx.fillStyle = isShielded
                ? "#06b6d4"
                : ratio > 0.55
                  ? "#22c55e"
                  : ratio > 0.25
                    ? "#f59e0b"
                    : "#ef4444";
              if (ratio > 0) {
                drawRoundedRect2D(overlayCtx, bx, by, Math.max(3, bw * ratio), bh, 2);
                overlayCtx.fill();
              }

              if (isShielded) {
                overlayCtx.font = "bold 11px sans-serif";
                overlayCtx.textAlign = "center";
                overlayCtx.textBaseline = "bottom";
                overlayCtx.fillStyle = "#67e8f9";
                overlayCtx.fillText("🛡", sp.x, by - 3);
              }
            }
          }
        }
      }
    }

    // 2. 攻城雙方部隊兵力徽章
    if (siege) {
      const myKingdom = myId ? kingdoms[myId] : null;
      const myCol = (myKingdom && myKingdom.banner_color) || "#2563eb";
      const defKingdom = siegeTargetOwner ? kingdoms[siegeTargetOwner] : null;
      const defCol = (defKingdom && defKingdom.banner_color) || "#ef4444";

      if (attackerSquadGroup && attackerSquadGroup.visible) {
        const sp = projectToScreen(
          attackerSquadGroup.position.x,
          attackerSquadGroup.position.y + 0.92,
          attackerSquadGroup.position.z,
          w,
          h
        );
        if (sp) {
          drawSoldierBadge(overlayCtx, sp.x, sp.y, `⚔ ${Math.max(0, Math.round(siege.soldiersLeft || 0))}`, myCol);
        }
      }

      if (defenderSquadGroup && defenderSquadGroup.visible && siege.enemyArmy) {
        const sp = projectToScreen(
          defenderSquadGroup.position.x,
          defenderSquadGroup.position.y + 0.92,
          defenderSquadGroup.position.z,
          w,
          h
        );
        if (sp) {
          drawSoldierBadge(overlayCtx, sp.x, sp.y, `🛡 ${Math.round(siege.enemyArmy.soldiers || 0)}`, defCol);
        }
      }
    }

    // 3. 浮動傷害 / 增援文字特效
    for (let i = 0; i < effects3D.length; i++) {
      const ef = effects3D[i];
      if (!ef.text) continue;
      if (ef.type !== "float" && ef.type !== "reinforce") continue;
      const t = (now - ef.start) / ef.duration;
      if (t < 0 || t >= 1) continue;

      const sp = projectToScreen(ef.to.x, GROUND_Y + 1.0 + t * 1.45, ef.to.z, w, h);
      if (!sp) continue;

      overlayCtx.save();
      overlayCtx.globalAlpha = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
      overlayCtx.font = "bold 16px system-ui, -apple-system, sans-serif";
      overlayCtx.textAlign = "center";
      overlayCtx.textBaseline = "middle";
      overlayCtx.lineWidth = 4;
      overlayCtx.strokeStyle = "rgba(15, 23, 42, 0.88)";
      overlayCtx.strokeText(ef.text, sp.x, sp.y);
      overlayCtx.fillStyle = ef.type === "reinforce"
        ? "#6ee7b7"
        : ef.text.startsWith("-")
          ? "#fca5a5"
          : "#fde047";
      overlayCtx.fillText(ef.text, sp.x, sp.y);
      overlayCtx.restore();
    }

    overlayCtx.restore();
  }

  function drawSoldierBadge(ctx, x, y, label, borderColor) {
    ctx.font = "bold 11.5px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(label).width;
    const pw = tw + 14;
    const ph = 20;
    drawRoundedRect2D(ctx, x - pw * 0.5, y - ph * 0.5, pw, ph, 10);
    ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
    ctx.fill();
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, x, y + 0.5);
  }

  /* -------------------- 高亮環與射程指示更新 -------------------- */
  function updateSelectionHighlights() {
    if (!initialized3D) return;

    const hov = App.state.hovered;
    if (hov && App.hexDistance(hov.q, hov.r, 0, 0) <= App.CONFIG.WORLD_RADIUS) {
      const p = hexTo3D(hov.q, hov.r);
      hoverRingMesh.position.set(p.x, GROUND_Y + 0.032, p.z);
      hoverRingMesh.visible = true;
    } else {
      hoverRingMesh.visible = false;
    }

    const sel = App.state.selected;
    if (sel && App.hexDistance(sel.q, sel.r, 0, 0) <= App.CONFIG.WORLD_RADIUS) {
      const p = hexTo3D(sel.q, sel.r);
      selectedRingMesh.position.set(p.x, GROUND_Y + 0.038, p.z);
      selectedRingMesh.visible = true;

      // 選中箭塔時顯示 2 格射程紅圈
      const key = App.tileKey(sel.q, sel.r);
      const ownerId = App.tileOwnerIndex && App.tileOwnerIndex[key];
      const ownerK = ownerId && App.worldKingdoms && App.worldKingdoms[ownerId];
      const td = ownerK && ownerK.tiles && ownerK.tiles[key];
      if (td && td.type === "tower") {
        towerRangeMesh.position.set(p.x, GROUND_Y + 0.042, p.z);
        towerRangeMesh.visible = true;
      } else {
        towerRangeMesh.visible = false;
      }
    } else {
      selectedRingMesh.visible = false;
      towerRangeMesh.visible = false;
    }
  }

  /* -------------------- 主 3D RAF 迴圈 -------------------- */
  function start3DLoop() {
    if (loopRunning || activeMode !== "3d" || !initialized3D) return;
    loopRunning = true;

    const tick = (now) => {
      if (!loopRunning || activeMode !== "3d") {
        rafId = 0;
        return;
      }

      // 1. 偵測外部對 App.view.zoom 的變更（例如 #zoomIn / #zoomOut）
      if (Math.abs(App.view.zoom - cam.lastSyncedZoom) > 0.001) {
        cam.tdist = zoomToDist(App.view.zoom);
        cam.lastSyncedZoom = App.view.zoom;
      }

      // 2. 平滑相機插值
      const lerpFactor = 0.16;
      cam.x += (cam.tx - cam.x) * lerpFactor;
      cam.z += (cam.tz - cam.z) * lerpFactor;
      cam.yaw += (cam.tyaw - cam.yaw) * lerpFactor;
      cam.pitch += (cam.tpitch - cam.pitch) * lerpFactor;
      cam.dist += (cam.tdist - cam.dist) * lerpFactor;

      // 同步回 App.view 以便任何查詢保持一致
      const hexSize = (App.CONFIG && App.CONFIG.HEX_SIZE) || 44;
      App.view.x = cam.x * hexSize;
      App.view.y = cam.z * hexSize;
      const syncedZoom = distToZoom(cam.dist);
      App.view.zoom = syncedZoom;
      cam.lastSyncedZoom = syncedZoom;

      // 更新相機與追隨光源/海洋位置
      const horiz = Math.cos(cam.pitch) * cam.dist;
      const vert = Math.sin(cam.pitch) * cam.dist;
      const camY = Math.max(1.2, GROUND_Y + vert);
      const lookY = Math.max(0, (0.42 - cam.pitch) * 9.5);
      camera.position.set(
        cam.x + Math.sin(cam.yaw) * horiz,
        camY,
        cam.z + Math.cos(cam.yaw) * horiz
      );
      camera.lookAt(cam.x, GROUND_Y + lookY, cam.z);

      dirLight.position.set(
        cam.x + dirLightOffset.x,
        dirLightOffset.y,
        cam.z + dirLightOffset.z
      );
      dirLight.target.position.set(cam.x, GROUND_Y, cam.z);
      dirLight.target.updateMatrixWorld();

      oceanMesh.position.x = cam.x;
      oceanMesh.position.z = cam.z;

      if (nightStars) {
        nightStars.position.set(cam.x, 0, cam.z);
        if (nightStars.visible) {
          nightStars.rotation.y = now * 0.000018;
          if (nightStars.material) {
            nightStars.material.opacity = 0.76 + 0.24 * Math.sin(now * 0.0024);
          }
        }
      }

      if (nightMoon) {
        nightMoon.position.set(cam.x - 36, 22, cam.z - 42);
      }

      // 3. 檢查動態地形視窗是否需要重建
      const centerHex = pixelToHex3D(cam.x, cam.z);
      const shifted = App.hexDistance(centerHex.q, centerHex.r, builtCenterQ, builtCenterR) >= REBUILD_SHIFT_THRESHOLD;
      if (shifted || worldCheckNeeded) {
        worldCheckNeeded = false;
        const sig = computeWorldSignature(centerHex.q, centerHex.r);
        if (shifted || sig !== lastWorldSig) {
          lastWorldSig = sig;
          rebuildWorldWindow(centerHex.q, centerHex.r);
        }
      }

      // 4. 建築微動畫（風車旋轉、王國旗幟飄揚）
      for (let i = 0; i < animatedWindmills.length; i++) {
        animatedWindmills[i].rotation.z = -now * 0.0022 - i * 0.7;
      }
      for (let i = 0; i < animatedFlags.length; i++) {
        animatedFlags[i].rotation.y = Math.sin(now * 0.005 + i * 1.3) * 0.24;
      }

      // 5. 高亮環、攻城部隊與 3D 特效更新
      updateSelectionHighlights();
      updateSiege3D(now);
      updateEffects3D(now);

      // 6. 執行 WebGL 渲染與 2D 銳利疊層繪製
      renderer.render(scene, camera);
      renderOverlay2D(now);

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  }

  function stop3DLoop() {
    loopRunning = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  /* -------------------- 3D 互動控制（360° 旋轉、平移、縮放、Raycasting） -------------------- */
  function raycastGround(clientX, clientY) {
    if (!initialized3D || !hostEl || !camera) return null;
    const rect = hostEl.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    raycaster.setFromCamera({ x: nx, y: ny }, camera);
    const hit = new window.THREE.Vector3();
    if (raycaster.ray.intersectPlane(groundPlane, hit)) {
      return hit;
    }
    return null;
  }

  function updateTooltip3D(clientX, clientY, q, r) {
    const tip = App.$("#tileTooltip");
    if (!tip) return;
    if (q === null || r === null || App.hexDistance(q, r, 0, 0) > App.CONFIG.WORLD_RADIUS) {
      tip.style.display = "none";
      return;
    }

    const key = App.tileKey(q, r);
    const terrain = getCachedTerrain3D(q, r);
    const tMeta = App.TERRAINS[terrain] || { name: terrain, icon: "⬡" };
    const ownerId = App.tileOwnerIndex && App.tileOwnerIndex[key];
    const ownerKingdom = ownerId && App.worldKingdoms ? App.worldKingdoms[ownerId] : null;
    const tileData = ownerKingdom && ownerKingdom.tiles ? ownerKingdom.tiles[key] : null;

    const hasFac = !!(tileData && tileData.type && App.FACILITIES[tileData.type]);
    const facMeta = hasFac ? App.FACILITIES[tileData.type] : null;

    const line1 = hasFac
      ? `<b>${App.esc(facMeta.name)} Lv.${tileData.lv || 1}</b> <small>${App.esc(tMeta.name)}</small>`
      : `<b>${tMeta.icon} ${App.esc(tMeta.name)}</b> <small>(${q},${r})</small>`;

    let line2 = "";
    if (ownerId && ownerKingdom) {
      const kName = App.esc(ownerKingdom.kingdom_name || ownerKingdom.name || "王國");
      const tag = ownerId === App.state.playerId ? "⭐" : (App.isAlly && App.isAlly(ownerId)) ? "🤝" : "🏰";
      line2 = `<div>${tag} ${kName}</div>`;
    } else if (terrain !== "water") {
      const myKingdom = App.state.playerId && App.worldKingdoms ? App.worldKingdoms[App.state.playerId] : null;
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

  function handleHexClick3D(clientX, clientY) {
    const hit = raycastGround(clientX, clientY);
    if (!hit) return;
    const { q, r } = pixelToHex3D(hit.x, hit.z);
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
  }

  function panByScreenDelta(dx, dy) {
    const scale = cam.dist * 0.00145;
    const cosY = Math.cos(cam.yaw);
    const sinY = Math.sin(cam.yaw);
    // 右方向 = (cosY, -sinY), 前方向 = (-sinY, -cosY)
    cam.tx += (-dx * cosY - dy * sinY) * scale;
    cam.tz += (dx * sinY - dy * cosY) * scale;

    // 限制在世界大陸範圍內
    const maxR = ((App.CONFIG && App.CONFIG.WORLD_RADIUS) || 80) * HEX_R * 1.78;
    cam.tx = Math.max(-maxR, Math.min(maxR, cam.tx));
    cam.tz = Math.max(-maxR, Math.min(maxR, cam.tz));
  }

  function bind3DInteractions() {
    if (interactionsBound3D || !hostEl) return;
    interactionsBound3D = true;

    let panDragging = false;
    let rotDragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;

    let pinchDist = 0;
    let pinchStartDist = DIST_DEFAULT;

    hostEl.addEventListener("contextmenu", (e) => {
      if (activeMode === "3d") e.preventDefault();
    });

    hostEl.addEventListener("mousedown", (e) => {
      if (activeMode !== "3d") return;
      moved = false;
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (e.button === 0) {
        panDragging = true;
      } else if (e.button === 2) {
        rotDragging = true;
      }
    });

    window.addEventListener("mousemove", (e) => {
      if (activeMode !== "3d") return;

      if (panDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) moved = true;
        panByScreenDelta(dx, dy);
        const tip = App.$("#tileTooltip");
        if (tip) tip.style.display = "none";
        return;
      }

      if (rotDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        cam.tyaw -= dx * 0.0075;
        cam.tpitch = Math.max(0.10, Math.min(1.33, cam.tpitch + dy * 0.0065));
        const tip = App.$("#tileTooltip");
        if (tip) tip.style.display = "none";
        return;
      }

      if (e.target !== renderer.domElement && e.target !== hostEl) return;
      const hit = raycastGround(e.clientX, e.clientY);
      if (!hit) {
        App.state.hovered = null;
        updateTooltip3D(e.clientX, e.clientY, null, null);
        return;
      }
      const { q, r } = pixelToHex3D(hit.x, hit.z);
      App.state.hovered = { q, r };
      updateTooltip3D(e.clientX, e.clientY, q, r);
    });

    window.addEventListener("mouseup", (e) => {
      if (activeMode !== "3d") return;
      if (panDragging && e.button === 0) {
        panDragging = false;
        if (!moved && (e.target === renderer.domElement || e.target === hostEl)) {
          handleHexClick3D(e.clientX, e.clientY);
        }
      }
      if (rotDragging && e.button === 2) {
        rotDragging = false;
      }
    });

    hostEl.addEventListener("mouseleave", () => {
      if (activeMode !== "3d") return;
      App.state.hovered = null;
      const tip = App.$("#tileTooltip");
      if (tip) tip.style.display = "none";
    });

    hostEl.addEventListener("wheel", (e) => {
      if (activeMode !== "3d") return;
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.11 : 0.90;
      cam.tdist = Math.max(DIST_MIN, Math.min(DIST_MAX, cam.tdist * factor));
    }, { passive: false });

    // 觸控支援（單指平移 / 雙指捏合縮放）
    hostEl.addEventListener("touchstart", (e) => {
      if (activeMode !== "3d") return;
      if (e.touches.length === 1) {
        const t = e.touches[0];
        panDragging = true;
        moved = false;
        downX = t.clientX;
        downY = t.clientY;
        lastX = t.clientX;
        lastY = t.clientY;
      } else if (e.touches.length === 2) {
        panDragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist = Math.hypot(dx, dy);
        pinchStartDist = cam.tdist;
      }
    }, { passive: true });

    hostEl.addEventListener("touchmove", (e) => {
      if (activeMode !== "3d") return;
      if (e.touches.length === 1 && panDragging) {
        e.preventDefault();
        const t = e.touches[0];
        const dx = t.clientX - lastX;
        const dy = t.clientY - lastY;
        lastX = t.clientX;
        lastY = t.clientY;
        if (Math.hypot(t.clientX - downX, t.clientY - downY) > 6) moved = true;
        panByScreenDelta(dx, dy);
      } else if (e.touches.length === 2 && pinchDist > 0) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        cam.tdist = Math.max(DIST_MIN, Math.min(DIST_MAX, pinchStartDist * (pinchDist / Math.max(1, dist))));
      }
    }, { passive: false });

    hostEl.addEventListener("touchend", (e) => {
      if (activeMode !== "3d") return;
      if (panDragging && !moved && e.changedTouches.length === 1) {
        const t = e.changedTouches[0];
        handleHexClick3D(t.clientX, t.clientY);
      }
      if (e.touches.length === 0) {
        panDragging = false;
        pinchDist = 0;
      }
    });

    window.addEventListener("resize", () => {
      if (activeMode === "3d") resize3D();
    });
  }

  /* -------------------- 模式切換與同步 -------------------- */
  function syncCameraFrom2D() {
    const hexSize = (App.CONFIG && App.CONFIG.HEX_SIZE) || 44;
    cam.x = cam.tx = (App.view.x || 0) / hexSize;
    cam.z = cam.tz = (App.view.y || 0) / hexSize;
    cam.dist = cam.tdist = zoomToDist(App.view.zoom || 1.0);
    cam.lastSyncedZoom = App.view.zoom || 1.0;
    cam.pitch = cam.tpitch = tiltToPitchRad(currentTiltY);
  }

  function syncCameraTo2D() {
    const hexSize = (App.CONFIG && App.CONFIG.HEX_SIZE) || 44;
    App.view.x = cam.tx * hexSize;
    App.view.y = cam.tz * hexSize;
    App.view.zoom = distToZoom(cam.tdist);
  }

  function applyRenderMode(mode) {
    let target = mode;
    if (target !== "3d" && target !== "2.5d" && target !== "2d") {
      target = webglSupported ? "3d" : "2.5d";
    }

    if (target === "3d") {
      if (!initialized3D && !init3D()) {
        target = "2.5d";
      }
    }

    const mapCanvas = App.$("#mapCanvas");
    const prevMode = activeMode;
    activeMode = target;
    if (target !== "2d") lastNon2DMode = target;
    persistMode(target);

    if (target === "3d") {
      if (prevMode !== "3d") {
        syncCameraFrom2D();
      }
      if (mapCanvas) mapCanvas.style.display = "none";
      if (hostEl) {
        hostEl.classList.remove("hidden");
        hostEl.style.display = "block";
      }
      bind3DInteractions();
      resize3D();
      worldCheckNeeded = true;
      start3DLoop();
    } else {
      if (prevMode === "3d") {
        syncCameraTo2D();
      }
      stop3DLoop();
      if (hostEl) {
        hostEl.classList.add("hidden");
        hostEl.style.display = "none";
      }
      if (mapCanvas) mapCanvas.style.display = "block";
      if (origSetRenderMode) origSetRenderMode(target);
      if (origResizeMap) origResizeMap();
    }

    return activeMode;
  }

  /* -------------------- 包裝並匯出 App 介面 -------------------- */
  App.initMapCanvas = function () {
    if (origInitMapCanvas) origInitMapCanvas();
    if (activeMode === "3d") {
      if (!init3D()) {
        activeMode = "2.5d";
        lastNon2DMode = "2.5d";
        persistMode("2.5d");
      }
    }
    applyRenderMode(activeMode);
  };

  App.resizeMap = function () {
    if (origResizeMap) origResizeMap();
    if (initialized3D) resize3D();
  };

  App.bindMapInteractions = function () {
    if (origBindMapInteractions) origBindMapInteractions();
    if (initialized3D) bind3DInteractions();
  };

  App.getRenderMode = function () {
    return activeMode;
  };

  App.setRenderMode = function (mode) {
    return applyRenderMode(mode);
  };

  App.getTiltY = function () {
    if (activeMode === "2d") return 1.0;
    return currentTiltY;
  };

  App.setTiltY = function (val) {
    const clamped = Math.max(0.5, Math.min(1.0, Number(val) || 0.72));
    currentTiltY = Math.round(clamped * 100) / 100;
    try {
      localStorage.setItem(TILT_STORAGE_KEY, String(currentTiltY));
    } catch (_) {}

    if (currentTiltY >= 0.99) {
      if (activeMode !== "2d") {
        applyRenderMode("2d");
      }
      if (origSetTiltY) origSetTiltY(currentTiltY);
      return currentTiltY;
    }

    cam.tpitch = tiltToPitchRad(currentTiltY);

    if (activeMode === "2d") {
      applyRenderMode(lastNon2DMode === "3d" && webglSupported ? "3d" : "2.5d");
    }

    if (activeMode === "2.5d" && origSetTiltY) {
      origSetTiltY(currentTiltY);
    }
    return currentTiltY;
  };

  App.renderMap = function () {
    if (activeMode === "3d") {
      worldCheckNeeded = true;
      if (!loopRunning && initialized3D) start3DLoop();
      return;
    }
    if (origRenderMap) origRenderMap();
  };

  App.centerOnTile = function (q, r, zoom) {
    if (origCenterOnTile) origCenterOnTile(q, r, zoom);
    if (activeMode === "3d") {
      const p = hexTo3D(q, r);
      cam.tx = p.x;
      cam.tz = p.z;
      if (typeof zoom === "number") {
        cam.tdist = zoomToDist(zoom);
        cam.lastSyncedZoom = App.view.zoom;
      }
      worldCheckNeeded = true;
    }
  };

  App.centerOnKingdom = function (kingdomOrId, zoom) {
    if (origCenterOnKingdom) origCenterOnKingdom(kingdomOrId, zoom);
    if (activeMode === "3d") {
      const k = typeof kingdomOrId === "string"
        ? (App.worldKingdoms && App.worldKingdoms[kingdomOrId])
        : kingdomOrId;
      if (k) {
        const q = typeof k.capital_q === "number" ? k.capital_q : (typeof k.home_q === "number" ? k.home_q : 0);
        const r = typeof k.capital_r === "number" ? k.capital_r : (typeof k.home_r === "number" ? k.home_r : 0);
        App.centerOnTile(q, r, zoom);
      }
    }
  };

  App.centerOnHome = function (zoom) {
    if (origCenterOnHome) origCenterOnHome(zoom);
    if (activeMode === "3d") {
      const k = App.state.kingdom || (App.state.playerId && App.worldKingdoms && App.worldKingdoms[App.state.playerId]);
      if (k) {
        App.centerOnKingdom(k, zoom);
      } else {
        App.centerOnTile(0, 0, zoom);
      }
    }
  };

  App.spawnSiegeEffect = function (type, fromQ, fromR, toQ, toR, text) {
    if (activeMode === "3d") {
      spawnSiegeEffect3D(type, fromQ, fromR, toQ, toR, text);
      return;
    }
    if (origSpawnSiegeEffect) origSpawnSiegeEffect(type, fromQ, fromR, toQ, toR, text);
  };

  App.startSiegeAnim = function () {
    if (activeMode === "3d") {
      worldCheckNeeded = true;
      if (!loopRunning && initialized3D) start3DLoop();
      return;
    }
    if (origStartSiegeAnim) origStartSiegeAnim();
  };

  App.rotateCamera3D = function (deltaRad) {
    cam.tyaw += Number(deltaRad) || 0;
  };

  App.get3DTimeOfDay = get3DTimeOfDay;
  App.set3DTimeOfDay = set3DTimeOfDay;
  App.cycle3DTimeOfDay = cycle3DTimeOfDay;
  App.captureKingdomPhoto = captureKingdomPhoto;

  App.register3DModel = register3DModel;

  App.engine3d = {
    hexTo3D,
    pixelToHex3D,
    init: init3D,
    resize: resize3D,
    isSupported: () => webglSupported,
    getCameraState: () => ({ ...cam }),
    rotate: App.rotateCamera3D,
    getTimeOfDay: get3DTimeOfDay,
    setTimeOfDay: set3DTimeOfDay,
    cycleTimeOfDay: cycle3DTimeOfDay,
    capturePhoto: captureKingdomPhoto,
    registerModel: register3DModel,
    forceRebuild: () => {
      lastWorldSig = "";
      worldCheckNeeded = true;
    }
  };
})(window.HexRealm);

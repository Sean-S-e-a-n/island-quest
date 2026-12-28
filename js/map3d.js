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
  const CYCLE_DURATION_MS = 20 * 60 * 1000; // 20 分鐘完整日夜循環
  const TIME_OF_DAY_ORDER = ["cycle", "day", "sunset", "night"];
  const TIME_OF_DAY_PRESETS = {
    day: {
      sky: "#8ecae6",
      fog: "#a8d8f0",
      hemiSky: 0xdbeafe,
      hemiGround: 0x3b6ea5,
      hemiIntensity: 0.54,
      dirColor: 0xfff1d0,
      dirIntensity: 0.84,
      sunOffset: { x: 18, y: 26, z: 14 },
      ocean: 0x2ea8e6,
      starsVisible: false,
      winEmissive: 0xfacc15,
      winIntensity: 0.04
    },
    sunset: {
      sky: "#f97316",
      fog: "#fdba74",
      hemiSky: 0xffedd5,
      hemiGround: 0x7c2d12,
      hemiIntensity: 0.56,
      dirColor: 0xffa73b,
      dirIntensity: 1.02,
      sunOffset: { x: 28, y: 12, z: 18 },
      ocean: 0x0284c7,
      starsVisible: false,
      winEmissive: 0xfacc15,
      winIntensity: 0.55
    },
    night: {
      sky: "#030712",
      fog: "#080f1e",
      hemiSky: 0x2d3b55,
      hemiGround: 0x050814,
      hemiIntensity: 0.22,
      dirColor: 0x60a5fa,
      dirIntensity: 0.30,
      sunOffset: { x: -16, y: 24, z: 14 },
      ocean: 0x040d1c,
      starsVisible: true,
      winEmissive: 0xfde047,
      winIntensity: 2.35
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

  // 地形色彩（精緻繪本戰棋色板：溫潤日光、飽滿層次）
  const TERRAIN_HEX_COLORS = {
    grass: 0x62d97e,
    grassAlt: 0x52cc6e,
    forest: 0x26b368,
    forestAlt: 0x1ea35c,
    wheat: 0xf7c948,
    wheatAlt: 0xebb634,
    gold_vein: 0x94a3b8,
    gold_veinAlt: 0x8294ab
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
  let citizensGroup = null;
  let siegeGroup = null;
  let effectsGroup = null;

  // 動態 InstancedMesh 與物件追蹤
  let hexInstancedMesh = null;
  let pineTrunkInst = null;
  let pineCone1Inst = null;
  let pineCone2Inst = null;
  let pineCone3Inst = null;
  let flowerInst = null;
  let crystalInst = null;
  let wheatTuftInst = null;
  let borderBarInst = null;
  let expandRingInst = null;

  // 領土內漫步的迷你 3D 人民清單
  let citizensList = [];
  let lastCitizenTick = 0;

  let hoverRingMesh = null;
  let selectedRingMesh = null;
  let towerRangeMesh = null;
  let barracksRangeMesh = null;
  let barracksRangeFillMesh = null;
  let siegeBarracksRingsGroup = null;

  // 建築動畫清單（風車葉片、旗幟、宇宙能量塔、駭客要塞動態零件）
  let animatedWindmills = [];
  let animatedFlags = [];
  let animatedCosmic = [];
  let animatedHacker = [];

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

  // 每次進入網站預設皆啟用 20 分鐘日夜循環；使用者可隨時點擊按鈕固定為日光／夕陽／星夜
  let currentTimeOfDay = "cycle";
  let currentNightFactor = 0;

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
    // 松樹（三層精緻針葉）
    sharedGeos.pineTrunk = new THREE.CylinderGeometry(0.048, 0.075, 0.28, 6);
    sharedGeos.pineCone1 = new THREE.ConeGeometry(0.24, 0.36, 7);
    sharedGeos.pineCone2 = new THREE.ConeGeometry(0.185, 0.32, 7);
    sharedGeos.pineCone3 = new THREE.ConeGeometry(0.125, 0.24, 7);
    // 草原小花叢
    sharedGeos.flower = new THREE.DodecahedronGeometry(0.048, 0);
    // 金礦脈水晶
    sharedGeos.crystal = new THREE.OctahedronGeometry(0.16, 0);
    // 麥田金穗塊
    sharedGeos.wheatTuft = new THREE.BoxGeometry(0.28, 0.09, 0.09);
    // 國界光條
    sharedGeos.borderBar = new THREE.BoxGeometry(0.92, 0.055, 0.095);
    // 六角外框環（用於可擴張、Hover、Selected）
    sharedGeos.hexOutline = buildHexRingGeometry(0.90, 0.96);

    // 迷你人民共用幾何
    sharedGeos.citBody = new THREE.CylinderGeometry(0.036, 0.058, 0.115, 7);
    sharedGeos.citHead = new THREE.SphereGeometry(0.042, 8, 7);
    sharedGeos.citFoot = new THREE.BoxGeometry(0.024, 0.032, 0.034);
    sharedGeos.citHatBrim = new THREE.CylinderGeometry(0.068, 0.072, 0.014, 8);
    sharedGeos.citHatTop = new THREE.ConeGeometry(0.044, 0.045, 7);
    sharedGeos.citPack = new THREE.BoxGeometry(0.052, 0.062, 0.038);
    sharedGeos.citLantern = new THREE.OctahedronGeometry(0.022, 0);

    sharedMats.hexBase = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.04,
      flatShading: true
    });
    sharedMats.trunk = new THREE.MeshStandardMaterial({
      color: 0x6b3f1f,
      roughness: 0.94,
      flatShading: true
    });
    sharedMats.pine1 = new THREE.MeshStandardMaterial({
      color: 0x146c36,
      roughness: 0.84,
      flatShading: true
    });
    sharedMats.pine2 = new THREE.MeshStandardMaterial({
      color: 0x1ea34a,
      roughness: 0.80,
      flatShading: true
    });
    sharedMats.pine3 = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      roughness: 0.78,
      flatShading: true
    });
    sharedMats.flower = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      flatShading: true
    });
    sharedMats.crystal = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.72,
      flatShading: true
    });
    sharedMats.wheatTuft = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.88,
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
      color: 0xdcd3c4,
      roughness: 0.78,
      metalness: 0.05,
      flatShading: true
    });
    sharedMats.stoneMid = new THREE.MeshStandardMaterial({
      color: 0xbdb4a5,
      roughness: 0.82,
      metalness: 0.06,
      flatShading: true
    });
    sharedMats.stoneDark = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.85,
      metalness: 0.10,
      flatShading: true
    });
    sharedMats.slateCrag = new THREE.MeshStandardMaterial({
      color: 0x3f4e63,
      roughness: 0.86,
      metalness: 0.14,
      flatShading: true
    });
    sharedMats.slateRoof = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.72,
      metalness: 0.16,
      flatShading: true
    });
    sharedMats.copperRoof = new THREE.MeshStandardMaterial({
      color: 0x0f766e,
      roughness: 0.48,
      metalness: 0.38,
      flatShading: true
    });
    sharedMats.wood = new THREE.MeshStandardMaterial({
      color: 0x78350f,
      roughness: 0.90,
      flatShading: true
    });
    sharedMats.woodLight = new THREE.MeshStandardMaterial({
      color: 0xc26d1f,
      roughness: 0.84,
      flatShading: true
    });
    sharedMats.cream = new THREE.MeshStandardMaterial({
      color: 0xead9b5,
      roughness: 0.84,
      flatShading: true
    });
    sharedMats.terracotta = new THREE.MeshStandardMaterial({
      color: 0xd9532f,
      roughness: 0.72,
      flatShading: true
    });
    sharedMats.terracottaDeep = new THREE.MeshStandardMaterial({
      color: 0xb43b1e,
      roughness: 0.75,
      flatShading: true
    });
    sharedMats.hayGold = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.88,
      flatShading: true
    });
    sharedMats.gardenGreen = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.82,
      flatShading: true
    });
    sharedMats.flowerPink = new THREE.MeshStandardMaterial({
      color: 0xf472b6,
      roughness: 0.7,
      flatShading: true
    });
    sharedMats.waterWell = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.2,
      roughness: 0.2,
      metalness: 0.25
    });
    sharedMats.crimson = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.65,
      flatShading: true
    });
    sharedMats.gold = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xb45309,
      emissiveIntensity: 0.32,
      roughness: 0.22,
      metalness: 0.78,
      flatShading: true
    });
    sharedMats.windowGlow = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.08,
      roughness: 0.28
    });
    windowGlowMat = sharedMats.windowGlow;
    sharedMats.darkGate = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.92,
      metalness: 0.15
    });
    sharedMats.ironDark = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.72,
      flatShading: true
    });
    sharedMats.whiteCanvas = new THREE.MeshStandardMaterial({
      color: 0xe2e5ea,
      roughness: 0.84,
      flatShading: true
    });
    sharedMats.silver = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.26,
      metalness: 0.80,
      flatShading: true
    });
    sharedMats.skin = new THREE.MeshStandardMaterial({
      color: 0xfcd5b5,
      roughness: 0.78,
      flatShading: true
    });
    sharedMats.strawHat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      roughness: 0.85,
      flatShading: true
    });
    sharedMats.villagerTunics = [
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.75, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.75, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.75, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.75, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x8b5cf6, roughness: 0.75, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.75, flatShading: true })
    ];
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

  /* -------------------- 7 種超精緻 3D 微縮建築模型 -------------------- */
  function buildCapitalModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.56);
    const scaleBoost = lv >= 5 ? 1.24 : lv === 4 ? 1.17 : lv === 3 ? 1.11 : lv === 2 ? 1.05 : 1.0;

    // 雙層精雕石造基座＋前階梯
    const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.90, 0.14, 6), sharedMats.stoneDark);
    plinth1.position.y = 0.07;
    g.add(plinth1);
    const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.14, 6), sharedMats.stoneMid);
    plinth2.position.y = 0.21;
    g.add(plinth2);

    // 皇家石階梯
    const step1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.18), sharedMats.stoneLight);
    step1.position.set(0, 0.04, 0.54);
    g.add(step1);
    const step2 = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.14), sharedMats.stoneLight);
    step2.position.set(0, 0.11, 0.45);
    g.add(step2);

    // 主堡高塔暖白石本體＋腰線飾帶＋四角扶壁
    const baseTop = 0.28;
    const keepH = 1.32 * scaleBoost;
    const keep = new THREE.Mesh(new THREE.BoxGeometry(0.72, keepH, 0.72), sharedMats.stoneLight);
    keep.position.y = baseTop + keepH * 0.5;
    g.add(keep);

    const trimMid = new THREE.Mesh(new THREE.BoxGeometry(0.77, 0.06, 0.77), sharedMats.stoneMid);
    trimMid.position.y = baseTop + keepH * 0.52;
    g.add(trimMid);

    const goldBand = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.76), sharedMats.gold);
    goldBand.position.y = baseTop + keepH - 0.04;
    g.add(goldBand);

    // 四面角落石造扶壁
    const buttGeo = new THREE.BoxGeometry(0.10, keepH * 0.65, 0.10);
    const buttPos = [[-0.36, -0.36], [0.36, -0.36], [-0.36, 0.36], [0.36, 0.36]];
    for (let i = 0; i < 4; i++) {
      const bt = new THREE.Mesh(buttGeo, sharedMats.stoneMid);
      bt.position.set(buttPos[i][0], baseTop + keepH * 0.325, buttPos[i][1]);
      g.add(bt);
    }

    // 頂部懸挑城垛平台＋12 座立體齒牙垛口
    const crownY = baseTop + keepH;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.12, 0.84), sharedMats.stoneMid);
    crown.position.y = crownY + 0.05;
    g.add(crown);

    const merlonGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    for (let side = 0; side < 4; side++) {
      for (let m = -1; m <= 1; m++) {
        const ml = new THREE.Mesh(merlonGeo, sharedMats.stoneLight);
        const offset = m * 0.26;
        if (side === 0) ml.position.set(offset, crownY + 0.15, 0.38);
        else if (side === 1) ml.position.set(offset, crownY + 0.15, -0.38);
        else if (side === 2) ml.position.set(0.38, crownY + 0.15, offset);
        else ml.position.set(-0.38, crownY + 0.15, offset);
        g.add(ml);
      }
    }

    // 皇家拱門門樓＋鐵柵門條＋兩側暖光火盆燈籠
    const gateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.10), sharedMats.stoneMid);
    gateFrame.position.set(0, baseTop + 0.19, 0.36);
    g.add(gateFrame);
    const gate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.12), sharedMats.darkGate);
    gate.position.set(0, baseTop + 0.16, 0.37);
    g.add(gate);
    // 鐵柵門柱
    const barGeo = new THREE.BoxGeometry(0.018, 0.28, 0.02);
    for (let b = -1; b <= 1; b++) {
      const bar = new THREE.Mesh(barGeo, sharedMats.ironDark);
      bar.position.set(b * 0.055, baseTop + 0.17, 0.425);
      g.add(bar);
    }
    // 門前皇家紅毯迎賓道
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.015, 0.26), bannerMat);
    carpet.position.set(0, baseTop + 0.01, 0.48);
    g.add(carpet);

    // 門旁雙火盆燈籠
    const brazierGeo = new THREE.CylinderGeometry(0.055, 0.04, 0.08, 6);
    const flameGeo = new THREE.OctahedronGeometry(0.045, 0);
    for (const sx of [-0.22, 0.22]) {
      const br = new THREE.Mesh(brazierGeo, sharedMats.ironDark);
      br.position.set(sx, baseTop + 0.18, 0.43);
      g.add(br);
      const fl = new THREE.Mesh(flameGeo, sharedMats.windowGlow);
      fl.position.set(sx, baseTop + 0.25, 0.43);
      g.add(fl);
    }

    // 主堡四面高聳發光拱窗＋窗台石飾
    const keepWinGeo = new THREE.BoxGeometry(0.11, 0.21, 0.04);
    const sillGeo = new THREE.BoxGeometry(0.15, 0.035, 0.06);
    const winY = baseTop + keepH * 0.72;
    for (const wx of [-0.17, 0.17]) {
      const wf = new THREE.Mesh(keepWinGeo, sharedMats.windowGlow);
      wf.position.set(wx, winY, 0.365);
      g.add(wf);
      const sf = new THREE.Mesh(sillGeo, sharedMats.stoneMid);
      sf.position.set(wx, winY - 0.115, 0.375);
      g.add(sf);

      const wb = new THREE.Mesh(keepWinGeo, sharedMats.windowGlow);
      wb.position.set(wx, winY, -0.365);
      g.add(wb);
    }
    const keepWinSideGeo = new THREE.BoxGeometry(0.04, 0.21, 0.11);
    for (const wz of [-0.15, 0.15]) {
      const wl = new THREE.Mesh(keepWinSideGeo, sharedMats.windowGlow);
      wl.position.set(-0.365, winY, wz);
      g.add(wl);
      const wr = new THREE.Mesh(keepWinSideGeo, sharedMats.windowGlow);
      wr.position.set(0.365, winY, wz);
      g.add(wr);
    }

    // 4 角精雕圓柱角塔＋石環＋陣營色尖錐屋頂＋金色塔尖寶珠
    const turretOffsets = [
      [-0.47, -0.47],
      [0.47, -0.47],
      [-0.47, 0.47],
      [0.47, 0.47]
    ];
    const tH = 0.88 * scaleBoost;
    const turretGeo = new THREE.CylinderGeometry(0.145, 0.168, tH, 8);
    const turretCollarGeo = new THREE.CylinderGeometry(0.175, 0.16, 0.08, 8);
    const turretRoofGeo = new THREE.ConeGeometry(0.20, 0.42, 8);
    const miniFinialGeo = new THREE.OctahedronGeometry(0.045, 0);
    const slitGeo = new THREE.BoxGeometry(0.045, 0.13, 0.045);

    for (let i = 0; i < 4; i++) {
      const [tx, tz] = turretOffsets[i];
      const tMesh = new THREE.Mesh(turretGeo, sharedMats.stoneLight);
      tMesh.position.set(tx, baseTop + tH * 0.5, tz);
      g.add(tMesh);

      const tCollar = new THREE.Mesh(turretCollarGeo, sharedMats.stoneMid);
      tCollar.position.set(tx, baseTop + tH - 0.02, tz);
      g.add(tCollar);

      const tSlit = new THREE.Mesh(slitGeo, sharedMats.windowGlow);
      tSlit.position.set(tx + (tx > 0 ? 0.11 : -0.11), baseTop + tH * 0.62, tz + (tz > 0 ? 0.11 : -0.11));
      g.add(tSlit);

      const tRoof = new THREE.Mesh(turretRoofGeo, bannerMat);
      tRoof.position.set(tx, baseTop + tH + 0.21, tz);
      g.add(tRoof);

      const tFin = new THREE.Mesh(miniFinialGeo, sharedMats.gold);
      tFin.position.set(tx, baseTop + tH + 0.44, tz);
      g.add(tFin);
    }

    // 庭院裝飾（Lv.2+ 左右小柏樹；Lv.3 雙側皇家旗幟）
    if (lv >= 2) {
      const cyGeo = new THREE.ConeGeometry(0.075, 0.24, 6);
      for (const cx of [-0.34, 0.34]) {
        const cy = new THREE.Mesh(cyGeo, sharedMats.gardenGreen);
        cy.position.set(cx, baseTop + 0.12, 0.56);
        g.add(cy);
      }
    }

    // 中央高聳八角皇家尖塔屋頂＋金環＋寶珠＋雙層飄揚王旗
    const spireH = 0.84 * scaleBoost;
    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.10, 8), sharedMats.gold);
    spireBase.position.y = crownY + 0.14;
    g.add(spireBase);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.50, spireH, 8), bannerMat);
    spire.position.y = crownY + 0.18 + spireH * 0.5;
    g.add(spire);

    const topY = crownY + 0.18 + spireH;
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.10, 0), sharedMats.gold);
    finial.position.y = topY + 0.06;
    g.add(finial);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.48, 6), sharedMats.gold);
    pole.position.y = topY + 0.28;
    g.add(pole);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(0, topY + 0.42, 0);
    flagPivot.userData.anim = "flag";
    const flagMesh = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.025), bannerMat);
    flagMesh.position.set(0.19, 0, 0);
    flagPivot.add(flagMesh);
    const flagTrim = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.032, 0.03), sharedMats.gold);
    flagTrim.position.set(0.19, -0.065, 0);
    flagPivot.add(flagTrim);
    g.add(flagPivot);

    return enableShadows(g);
  }

  function buildTowerModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.58);
    const scaleBoost = lv >= 5 ? 1.24 : lv === 4 ? 1.17 : lv === 3 ? 1.11 : lv === 2 ? 1.05 : 1.0;

    // 梯形斜坡石底座＋台階
    const base1 = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.16, 6), sharedMats.stoneDark);
    base1.position.y = 0.08;
    g.add(base1);
    const base2 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.14, 6), sharedMats.stoneMid);
    base2.position.y = 0.23;
    g.add(base2);

    // 精緻八角石塔身＋垂直箭孔與石帶
    const shaftH = 1.06 * scaleBoost;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.32, shaftH, 8), sharedMats.stoneLight);
    shaft.position.y = 0.30 + shaftH * 0.5;
    g.add(shaft);

    const midRing = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.06, 8), sharedMats.stoneMid);
    midRing.position.y = 0.30 + shaftH * 0.48;
    g.add(midRing);

    // 暗色箭孔
    const slitGeo = new THREE.BoxGeometry(0.04, 0.18, 0.04);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const sl = new THREE.Mesh(slitGeo, sharedMats.darkGate);
      sl.position.set(Math.cos(ang) * 0.285, 0.30 + shaftH * 0.32, Math.sin(ang) * 0.285);
      sl.rotation.y = -ang;
      g.add(sl);
    }

    // 懸挑木構／石構堞樓平台＋6 個立體垛口
    const parapetY = 0.30 + shaftH;
    const corbel = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.27, 0.14, 8), sharedMats.wood);
    corbel.position.y = parapetY + 0.05;
    g.add(corbel);

    const parapet = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.40, 0.18, 8), sharedMats.stoneMid);
    parapet.position.y = parapetY + 0.20;
    g.add(parapet);

    const merlonGeo = new THREE.BoxGeometry(0.11, 0.11, 0.09);
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      const ml = new THREE.Mesh(merlonGeo, sharedMats.stoneLight);
      ml.position.set(Math.cos(ang) * 0.38, parapetY + 0.33, Math.sin(ang) * 0.38);
      ml.rotation.y = -ang;
      g.add(ml);
    }

    // 守望烽火燈窗（4 面發光）
    const beaconGeo = new THREE.BoxGeometry(0.08, 0.13, 0.06);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const bWin = new THREE.Mesh(beaconGeo, sharedMats.windowGlow);
      bWin.position.set(Math.cos(ang) * 0.27, parapetY - 0.14, Math.sin(ang) * 0.27);
      bWin.rotation.y = -ang;
      g.add(bWin);
    }

    // 金色屋簷環＋高聳陣營色尖頂＋發光烽火寶珠
    const eaves = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.45, 0.045, 8), sharedMats.gold);
    eaves.position.y = parapetY + 0.30;
    g.add(eaves);

    const roofH = 0.58 * scaleBoost;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.43, roofH, 8), bannerMat);
    roof.position.y = parapetY + 0.32 + roofH * 0.5;
    g.add(roof);

    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), sharedMats.windowGlow);
    tip.position.y = parapetY + 0.32 + roofH + 0.05;
    g.add(tip);

    return enableShadows(g);
  }

  function buildWallHubModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const h = lv >= 5 ? 1.00 : lv === 4 ? 0.92 : lv === 3 ? 0.84 : lv === 2 ? 0.74 : 0.66;
    const bannerMat = getBannerMaterial(bannerColor, 0.6);

    // 底部防撞斜坡石台
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.49, 0.14, 6), sharedMats.stoneDark);
    plinth.position.y = 0.07;
    g.add(plinth);

    // 中央厚實六角稜堡
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, h, 6), sharedMats.stoneLight);
    hub.position.y = h * 0.5;
    g.add(hub);

    // 頂部走道石緣與木板平台
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.40, 0.10, 6), sharedMats.stoneMid);
    rim.position.y = h + 0.03;
    g.add(rim);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 6), sharedMats.woodLight);
    deck.position.y = h + 0.085;
    g.add(deck);

    // 6 座精雕齒牙垛口
    const merlonGeo = new THREE.BoxGeometry(0.13, 0.13, 0.12);
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3;
      const m = new THREE.Mesh(merlonGeo, sharedMats.stoneLight);
      m.position.set(Math.cos(ang) * 0.32, h + 0.13, Math.sin(ang) * 0.32);
      m.rotation.y = -ang;
      g.add(m);
    }

    // 城牆雙火炬（夜晚綻放暖光）
    const torchStick = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 5);
    const torchFlame = new THREE.OctahedronGeometry(0.035, 0);
    for (const ang of [0.5, 3.64]) {
      const tx = Math.cos(ang) * 0.38;
      const tz = Math.sin(ang) * 0.38;
      const st = new THREE.Mesh(torchStick, sharedMats.ironDark);
      st.position.set(tx, h + 0.02, tz);
      g.add(st);
      const fl = new THREE.Mesh(torchFlame, sharedMats.windowGlow);
      fl.position.set(tx, h + 0.11, tz);
      g.add(fl);
    }

    // 頂部金邊陣營徽記
    const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.04, 6), bannerMat);
    crest.position.y = h + 0.10;
    g.add(crest);
    const crestTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.05, 6), sharedMats.gold);
    crestTrim.position.y = h + 0.11;
    g.add(crestTrim);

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

    // 底部厚實石基
    const wallFoot = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, len), sharedMats.stoneDark);
    wallFoot.position.y = 0.06;
    wallFoot.castShadow = true;
    wallFoot.receiveShadow = true;
    g.add(wallFoot);

    // 主城牆暖白石身
    const wallBody = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.50, len), sharedMats.stoneLight);
    wallBody.position.y = 0.31;
    wallBody.castShadow = true;
    wallBody.receiveShadow = true;
    g.add(wallBody);

    // 頂部走道石板＋木棧道
    const walk = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.07, len), sharedMats.stoneMid);
    walk.position.y = 0.56;
    walk.castShadow = true;
    walk.receiveShadow = true;
    g.add(walk);
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.025, len * 0.96), sharedMats.woodLight);
    plank.position.y = 0.60;
    g.add(plank);

    // 雙排立體城垛齒牙＋中央石造盾牌裝飾
    const steps = 4;
    const mGeo = new THREE.BoxGeometry(0.085, 0.12, 0.15);
    for (let i = 0; i < steps; i++) {
      const zOff = -len * 0.34 + (i / (steps - 1)) * (len * 0.68);
      const mL = new THREE.Mesh(mGeo, sharedMats.stoneLight);
      mL.position.set(-0.145, 0.64, zOff);
      g.add(mL);
      const mR = new THREE.Mesh(mGeo, sharedMats.stoneLight);
      mR.position.set(0.145, 0.64, zOff);
      g.add(mR);
    }

    return g;
  }

  function buildHouseModel(bannerColor, lv) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const roofMat1 = sharedMats.terracotta;
    const roofMat2 = sharedMats.terracottaDeep;
    const slateMat = sharedMats.slateRoof;
    const accentMat = getBannerMaterial(bannerColor, 0.68);

    // 鵝卵石小廣場底座
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.70, 0.035, 8), sharedMats.stoneMid);
    plaza.position.y = 0.017;
    g.add(plaza);

    function makeCottage(w, h, d, roofColorMat) {
      const c = new THREE.Group();
      // 石造地基
      const found = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.06, d + 0.03), sharedMats.stoneDark);
      found.position.y = 0.03;
      c.add(found);

      // 奶油灰泥牆面
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), sharedMats.cream);
      body.position.y = 0.06 + h * 0.5;
      c.add(body);

      // 歐風半木構架（四角深橡木柱＋橫樑）
      const postGeo = new THREE.BoxGeometry(0.032, h + 0.01, 0.032);
      for (const px of [-w * 0.49, w * 0.49]) {
        for (const pz of [-d * 0.49, d * 0.49]) {
          const post = new THREE.Mesh(postGeo, sharedMats.wood);
          post.position.set(px, 0.06 + h * 0.5, pz);
          c.add(post);
        }
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.026, d + 0.02), sharedMats.wood);
      beam.position.y = 0.06 + h * 0.94;
      c.add(beam);

      // 精緻屋頂＋金色屋脊頂珠
      const roofH = h * 0.88;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.80, roofH, 4), roofColorMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 0.06 + h + roofH * 0.47;
      c.add(roof);

      // 拱形木門＋暖光方窗＋小花台
      const door = new THREE.Mesh(new THREE.BoxGeometry(w * 0.24, h * 0.52, 0.03), sharedMats.wood);
      door.position.set(-w * 0.16, 0.06 + h * 0.26, d * 0.5 + 0.006);
      c.add(door);

      const win = new THREE.Mesh(new THREE.BoxGeometry(w * 0.24, h * 0.28, 0.035), sharedMats.windowGlow);
      win.position.set(w * 0.18, 0.06 + h * 0.56, d * 0.5 + 0.008);
      c.add(win);

      const flowerBox = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.03, 0.045), sharedMats.gardenGreen);
      flowerBox.position.set(w * 0.18, 0.06 + h * 0.39, d * 0.5 + 0.02);
      c.add(flowerBox);

      const winSide = new THREE.Mesh(new THREE.BoxGeometry(0.035, h * 0.26, d * 0.24), sharedMats.windowGlow);
      winSide.position.set(w * 0.5 + 0.008, 0.06 + h * 0.56, 0);
      c.add(winSide);

      // 石造煙囪＋小煙帽
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.20, 0.07), sharedMats.stoneDark);
      chim.position.set(w * 0.24, 0.06 + h + roofH * 0.42, -d * 0.14);
      c.add(chim);
      const chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.025, 0.095), sharedMats.stoneLight);
      chimCap.position.set(w * 0.24, 0.06 + h + roofH * 0.42 + 0.105, -d * 0.14);
      c.add(chimCap);

      return c;
    }

    const c1 = makeCottage(0.36, 0.27, 0.32, roofMat1);
    c1.position.set(-0.22, 0.02, -0.16);
    c1.rotation.y = 0.24;
    g.add(c1);

    const c2 = makeCottage(0.31, 0.23, 0.28, roofMat2);
    c2.position.set(0.24, 0.02, 0.16);
    c2.rotation.y = -0.42;
    g.add(c2);

    // 小花園樹叢與花朵
    const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09, 0), sharedMats.gardenGreen);
    bush.position.set(0.26, 0.10, -0.24);
    g.add(bush);
    const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.038, 0), sharedMats.flowerPink);
    bloom.position.set(0.31, 0.15, -0.20);
    g.add(bloom);

    if (lv >= 2) {
      const c3 = makeCottage(0.27, 0.22, 0.25, slateMat);
      c3.position.set(-0.20, 0.02, 0.28);
      c3.rotation.y = 0.58;
      g.add(c3);

      // 村莊中央石砌水井＋藍水＋木棚頂
      const wellRing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.11, 8), sharedMats.stoneDark);
      wellRing.position.set(0.02, 0.075, 0.02);
      g.add(wellRing);
      const wellWater = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.02, 8), sharedMats.waterWell);
      wellWater.position.set(0.02, 0.125, 0.02);
      g.add(wellWater);
      const wellRoof = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.10, 4), accentMat);
      wellRoof.rotation.y = Math.PI / 4;
      wellRoof.position.set(0.02, 0.25, 0.02);
      g.add(wellRoof);
    }

    if (lv >= 3) {
      // Lv.3 豪華市集帳篷攤位
      const stallBase = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.14), sharedMats.woodLight);
      stallBase.position.set(0.24, 0.065, -0.18);
      g.add(stallBase);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.035, 0.18), accentMat);
      awning.position.set(0.24, 0.20, -0.18);
      awning.rotation.x = 0.2;
      g.add(awning);
    }

    return enableShadows(g);
  }

  function buildFarmModel(bannerColor) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.68);

    // 肥沃金黃農田壟溝＋木柵欄
    const soilPad = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.03, 0.72), sharedMats.wood);
    soilPad.position.set(-0.16, 0.015, 0.02);
    soilPad.rotation.y = 0.12;
    g.add(soilPad);

    const furrowGeo = new THREE.BoxGeometry(0.68, 0.075, 0.11);
    for (let i = 0; i < 4; i++) {
      const row = new THREE.Mesh(furrowGeo, i % 2 === 0 ? sharedMats.wheatTuft : sharedMats.hayGold);
      row.position.set(-0.16, 0.055, -0.26 + i * 0.18);
      row.rotation.y = 0.12;
      g.add(row);
    }

    // 農田邊捲狀金黃乾草捆
    const baleGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.13, 8);
    const b1 = new THREE.Mesh(baleGeo, sharedMats.hayGold);
    b1.rotation.z = Math.PI / 2;
    b1.position.set(-0.40, 0.075, 0.38);
    g.add(b1);
    const b2 = new THREE.Mesh(baleGeo, sharedMats.wheatTuft);
    b2.rotation.z = Math.PI / 2;
    b2.rotation.y = 0.5;
    b2.position.set(-0.24, 0.075, 0.42);
    g.add(b2);

    // 精雕石基荷蘭風車塔＋木造環形露台＋暖光圓窗＋銅綠／陶瓦圓頂
    const millX = 0.28;
    const millZ = -0.16;
    const millBase = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.30, 0.20, 8), sharedMats.stoneMid);
    millBase.position.set(millX, 0.10, millZ);
    g.add(millBase);

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.25, 0.68, 8), sharedMats.cream);
    tower.position.set(millX, 0.54, millZ);
    g.add(tower);

    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 8), sharedMats.woodLight);
    gallery.position.set(millX, 0.42, millZ);
    g.add(gallery);

    const millDoor = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.18, 0.04), sharedMats.wood);
    millDoor.position.set(millX, 0.12, millZ + 0.26);
    g.add(millDoor);

    const millWin = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 8), sharedMats.windowGlow);
    millWin.rotation.x = Math.PI / 2;
    millWin.position.set(millX, 0.58, millZ + 0.21);
    g.add(millWin);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.30, 8), sharedMats.copperRoof);
    cap.position.set(millX, 0.88 + 0.14, millZ);
    g.add(cap);
    const capFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), sharedMats.gold);
    capFinial.position.set(millX, 1.19, millZ);
    g.add(capFinial);

    // 旋轉風車轉軸＋4 片木格柵帆布葉片
    const rotor = new THREE.Group();
    rotor.position.set(millX, 0.74, millZ + 0.20);
    rotor.userData.anim = "windmill";

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 8), sharedMats.wood);
    hub.rotation.x = Math.PI / 2;
    rotor.add(hub);

    const sparGeo = new THREE.BoxGeometry(0.032, 0.48, 0.024);
    const sailGeo = new THREE.BoxGeometry(0.12, 0.36, 0.014);
    const ribGeo = new THREE.BoxGeometry(0.13, 0.018, 0.02);
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Group();
      blade.rotation.z = (i * Math.PI) / 2;

      const spar = new THREE.Mesh(sparGeo, sharedMats.wood);
      spar.position.y = 0.24;
      blade.add(spar);

      const sail = new THREE.Mesh(sailGeo, i % 2 === 0 ? sharedMats.whiteCanvas : bannerMat);
      sail.position.set(0.068, 0.26, 0.01);
      blade.add(sail);

      for (const ry of [0.14, 0.26, 0.38]) {
        const rib = new THREE.Mesh(ribGeo, sharedMats.woodLight);
        rib.position.set(0.068, ry, 0.016);
        blade.add(rib);
      }

      rotor.add(blade);
    }
    g.add(rotor);

    return enableShadows(g);
  }

  function buildMineModel() {
    const THREE = window.THREE;
    const g = new THREE.Group();

    // 層次感深藍灰岩山主體
    const crag1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 0), sharedMats.slateCrag);
    crag1.scale.set(1.18, 1.02, 0.96);
    crag1.position.set(-0.08, 0.42, -0.12);
    crag1.rotation.set(0.2, 0.5, 0.1);
    g.add(crag1);

    const crag2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.40, 0), sharedMats.stoneDark);
    crag2.position.set(0.32, 0.28, -0.18);
    crag2.rotation.set(0.4, 0.9, 0.2);
    g.add(crag2);

    const crag3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.30, 0), sharedMats.stoneMid);
    crag3.position.set(-0.36, 0.22, -0.22);
    crag3.rotation.set(0.1, 1.2, 0.3);
    g.add(crag3);

    // 暗色礦坑通道＋強化木架門框＋懸掛暖光礦燈
    const tunnel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.26), sharedMats.darkGate);
    tunnel.position.set(0.04, 0.16, 0.28);
    g.add(tunnel);

    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.38, 0.065), sharedMats.wood);
    postL.position.set(-0.14, 0.19, 0.40);
    g.add(postL);
    const postR = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.38, 0.065), sharedMats.wood);
    postR.position.set(0.22, 0.19, 0.40);
    g.add(postR);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.075, 0.085), sharedMats.wood);
    lintel.position.set(0.04, 0.39, 0.40);
    g.add(lintel);

    // 坑口發光礦燈
    const mineLamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), sharedMats.windowGlow);
    mineLamp.position.set(0.04, 0.33, 0.43);
    g.add(mineLamp);

    // 雙條鋼鐵礦車軌道＋木枕木
    const railGeo = new THREE.BoxGeometry(0.025, 0.02, 0.46);
    for (const rx of [-0.05, 0.13]) {
      const rail = new THREE.Mesh(railGeo, sharedMats.silver);
      rail.position.set(rx, 0.015, 0.48);
      g.add(rail);
    }
    const tieGeo = new THREE.BoxGeometry(0.24, 0.015, 0.035);
    for (let t = 0; t < 4; t++) {
      const tie = new THREE.Mesh(tieGeo, sharedMats.wood);
      tie.position.set(0.04, 0.008, 0.34 + t * 0.11);
      g.add(tie);
    }

    // 滿載閃耀金塊的 3D 礦車！
    const cart = new THREE.Group();
    cart.position.set(0.04, 0.02, 0.56);
    const cartBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.22), sharedMats.ironDark);
    cartBody.position.y = 0.09;
    cart.add(cartBody);
    const nuggetGeo = new THREE.OctahedronGeometry(0.055, 0);
    for (const [nx, ny, nz] of [[-0.04, 0.17, -0.04], [0.04, 0.18, 0.02], [0, 0.19, -0.01], [-0.02, 0.16, 0.05]]) {
      const nug = new THREE.Mesh(nuggetGeo, sharedMats.gold);
      nug.position.set(nx, ny, nz);
      cart.add(nug);
    }
    g.add(cart);

    // 閃耀 3D 金礦水晶簇
    const cGeo = new THREE.OctahedronGeometry(0.145, 0);
    const crystalPos = [
      [-0.36, 0.46, 0.16, 0.4, 0.2],
      [0.36, 0.40, 0.12, -0.3, 0.5],
      [-0.14, 0.90, -0.08, 0.15, 0.8],
      [0.44, 0.15, 0.28, -0.4, -0.2],
      [-0.44, 0.16, 0.22, 0.3, -0.4]
    ];
    for (let i = 0; i < crystalPos.length; i++) {
      const [cx, cy, cz, rx, rz] = crystalPos[i];
      const cr = new THREE.Mesh(cGeo, sharedMats.gold);
      cr.scale.set(0.72, 1.62, 0.72);
      cr.position.set(cx, cy, cz);
      cr.rotation.set(rx, i * 0.7, rz);
      g.add(cr);
    }

    return enableShadows(g);
  }

  function buildBarracksModel(bannerColor) {
    const THREE = window.THREE;
    const g = new THREE.Group();
    const bannerMat = getBannerMaterial(bannerColor, 0.58);

    // 演武場石造訓練地坪
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.04, 6), sharedMats.stoneMid);
    pad.position.y = 0.02;
    g.add(pad);

    // 皇家條紋指揮戰帳＋金頂寶珠
    const tentBase = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.28, 0.54), sharedMats.whiteCanvas);
    tentBase.position.set(-0.08, 0.16, -0.06);
    g.add(tentBase);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.50, 0.42, 4), bannerMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.06, 1.0, 0.88);
    roof.position.set(-0.08, 0.30 + 0.21, -0.06);
    g.add(roof);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.38, 0.56), sharedMats.whiteCanvas);
    stripe.position.set(-0.08, 0.23, -0.06);
    g.add(stripe);

    const tentFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), sharedMats.gold);
    tentFinial.position.set(-0.08, 0.74, -0.06);
    g.add(tentFinial);

    // 戰帳暗口＋門簾支柱
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.05), sharedMats.darkGate);
    door.position.set(-0.08, 0.15, 0.21);
    g.add(door);

    // 武器架＋閃亮銀矛
    const rackL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), sharedMats.wood);
    rackL.position.set(-0.36, 0.14, 0.34);
    g.add(rackL);
    const rackR = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), sharedMats.wood);
    rackR.position.set(-0.14, 0.14, 0.34);
    g.add(rackR);
    const rackBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.025, 0.03), sharedMats.wood);
    rackBar.position.set(-0.25, 0.20, 0.34);
    g.add(rackBar);
    const spearGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.36, 5);
    for (let s = 0; s < 3; s++) {
      const sp = new THREE.Mesh(spearGeo, sharedMats.silver);
      sp.position.set(-0.31 + s * 0.06, 0.22, 0.35);
      sp.rotation.x = -0.18;
      g.add(sp);
    }

    // 紅白標靶木架（演武訓練靶！）
    const targetStand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.04), sharedMats.wood);
    targetStand.position.set(0.32, 0.14, 0.30);
    g.add(targetStand);
    const targetOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.035, 10), sharedMats.whiteCanvas);
    targetOuter.rotation.x = Math.PI / 2;
    targetOuter.position.set(0.32, 0.24, 0.32);
    g.add(targetOuter);
    const targetBull = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.042, 10), sharedMats.crimson);
    targetBull.rotation.x = Math.PI / 2;
    targetBull.position.set(0.32, 0.24, 0.32);
    g.add(targetBull);

    // 側邊高聳戰旗桿＋金邊飄動戰旗
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.94, 6), sharedMats.wood);
    pole.position.set(0.42, 0.49, 0.04);
    g.add(pole);
    const poleTop = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), sharedMats.gold);
    poleTop.position.set(0.42, 0.98, 0.04);
    g.add(poleTop);

    const flagPivot = new THREE.Group();
    flagPivot.position.set(0.42, 0.84, 0.04);
    flagPivot.userData.anim = "flag";
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.15, 0.022), bannerMat);
    flag.position.set(0.16, 0, 0);
    flagPivot.add(flag);
    const flagGold = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.028, 0.028), sharedMats.gold);
    flagGold.position.set(0.16, -0.06, 0);
    flagPivot.add(flagGold);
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

  function cloneCustomModelForKingdom(baseObj, bannerColor, lv) {
    const cloned = baseObj.clone(true);
    const bannerMat = getBannerMaterial(bannerColor, 0.54);
    const sc = lv >= 5 ? 1.24 : lv === 4 ? 1.18 : lv === 3 ? 1.12 : lv === 2 ? 1.06 : 1.0;
    cloned.scale.set(sc, sc, sc);
    cloned.traverse((child) => {
      if (child.name === "WindmillRotor") {
        child.userData.anim = "windmill";
      }
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const matName = child.material && child.material.name ? child.material.name : "";
      if (matName === "BannerAccent") {
        child.material = bannerMat;
      } else if (matName === "WindowGlow") {
        child.material = sharedMats.windowGlow;
      } else if (matName === "StoneIvory") {
        child.material = sharedMats.stoneLight;
      } else if (matName === "StoneLimestone") {
        child.material = sharedMats.stoneMid;
      } else if (matName === "CreamPlaster") {
        child.material = sharedMats.cream;
      } else if (matName === "WhiteCanvas") {
        child.material = sharedMats.whiteCanvas;
      }
    });
    return cloned;
  }

  function getBuildingTemplate(type, bannerColor, lv) {
    const key = `${type}_${bannerColor}_${lv || 1}`;
    let tpl = buildingTemplateCache.get(key);
    if (!tpl) {
      if (customModels[type]) {
        tpl = cloneCustomModelForKingdom(customModels[type], bannerColor, lv || 1);
      } else if (type === "capital") tpl = buildCapitalModel(bannerColor, lv || 1);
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

  let glbLoadStarted = false;
  let glbRebuildTimer = null;
  function scheduleGLBRebuild() {
    if (glbRebuildTimer) clearTimeout(glbRebuildTimer);
    glbRebuildTimer = setTimeout(() => {
      glbRebuildTimer = null;
      lastWorldSig = "";
      worldCheckNeeded = true;
    }, 160);
  }

  function loadExternalGLBModels() {
    if (glbLoadStarted) return;
    glbLoadStarted = true;
    if (typeof window.THREE === "undefined" || typeof window.THREE.GLTFLoader !== "function") return;
    if (window.location && window.location.protocol === "file:") return;

    const loader = new window.THREE.GLTFLoader();
    const ver = "20261227l";
    const manifest = [
      { type: "capital",        url: `models/capital.glb?v=${ver}` },
      { type: "capital_cosmic", url: `models/capital_cosmic.glb?v=${ver}` },
      { type: "capital_hacker", url: `models/capital_hacker.glb?v=${ver}` },
      { type: "house",          url: `models/house.glb?v=${ver}` },
      { type: "farm",           url: `models/farm.glb?v=${ver}` },
      { type: "mine",           url: `models/mine.glb?v=${ver}` },
      { type: "barracks",       url: `models/barracks.glb?v=${ver}` },
      { type: "tower",          url: `models/tower.glb?v=${ver}` },
      { type: "wall",           url: `models/wall.glb?v=${ver}` }
    ];
    let pending = manifest.length;
    const onDone = () => {
      pending--;
      if (pending <= 0) {
        if (glbRebuildTimer) clearTimeout(glbRebuildTimer);
        glbRebuildTimer = null;
        lastWorldSig = "";
        worldCheckNeeded = true;
      } else {
        scheduleGLBRebuild();
      }
    };
    for (let i = 0; i < manifest.length; i++) {
      const item = manifest[i];
      loader.load(
        item.url,
        (gltf) => {
          if (gltf && gltf.scene) {
            customModels[item.type] = gltf.scene;
            for (const k of Array.from(buildingTemplateCache.keys())) {
              if (k.startsWith(item.type + "_")) buildingTemplateCache.delete(k);
            }
          }
          onDone();
        },
        undefined,
        () => { onDone(); }
      );
    }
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
      if (THREE.ACESFilmicToneMapping !== undefined) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.88;
      }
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
    citizensGroup = new THREE.Group();
    siegeGroup = new THREE.Group();
    effectsGroup = new THREE.Group();
    scene.add(terrainGroup, buildingsGroup, bordersGroup, highlightsGroup, citizensGroup, siegeGroup, effectsGroup);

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

    // 兵營駐防覆蓋範圍圈（單位半徑 = 1，依兵營等級 Lv.1~5 動態縮放）
    barracksRangeMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.965, 1.0, 64),
      new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide
      })
    );
    barracksRangeMesh.rotation.x = -Math.PI / 2;
    barracksRangeMesh.position.y = GROUND_Y + 0.044;
    barracksRangeMesh.visible = false;
    highlightsGroup.add(barracksRangeMesh);

    barracksRangeFillMesh = new THREE.Mesh(
      new THREE.CircleGeometry(1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    barracksRangeFillMesh.rotation.x = -Math.PI / 2;
    barracksRangeFillMesh.position.y = GROUND_Y + 0.036;
    barracksRangeFillMesh.visible = false;
    highlightsGroup.add(barracksRangeFillMesh);

    siegeBarracksRingsGroup = new THREE.Group();
    siegeGroup.add(siegeBarracksRingsGroup);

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
    setTimeout(loadExternalGLBModels, 220);
    return true;
  }

  /* -------------------- 3D 20分鐘日夜循環 / 固定光影大氣系統 -------------------- */
  let tmpColA = null;
  let tmpColB = null;
  function lerpAtmosphere(presetA, presetB, t, now) {
    if (!initialized3D || !scene) return;
    const THREE = window.THREE;
    if (!tmpColA) tmpColA = new THREE.Color();
    if (!tmpColB) tmpColB = new THREE.Color();
    const k = Math.max(0, Math.min(1, t));

    if (scene.background && scene.background.set) {
      tmpColA.set(presetA.sky);
      tmpColB.set(presetB.sky);
      scene.background.copy(tmpColA).lerp(tmpColB, k);
    }
    if (scene.fog && scene.fog.color) {
      tmpColA.set(presetA.fog);
      tmpColB.set(presetB.fog);
      scene.fog.color.copy(tmpColA).lerp(tmpColB, k);
      const isNightA = presetA === TIME_OF_DAY_PRESETS.night ? 1 : 0;
      const isNightB = presetB === TIME_OF_DAY_PRESETS.night ? 1 : 0;
      const nightAmt = isNightA + (isNightB - isNightA) * k;
      scene.fog.near = 34 + nightAmt * 10;
      scene.fog.far = 82 + nightAmt * 28;
    }
    if (hemiLight) {
      tmpColA.setHex(presetA.hemiSky);
      tmpColB.setHex(presetB.hemiSky);
      hemiLight.color.copy(tmpColA).lerp(tmpColB, k);
      tmpColA.setHex(presetA.hemiGround);
      tmpColB.setHex(presetB.hemiGround);
      hemiLight.groundColor.copy(tmpColA).lerp(tmpColB, k);
      hemiLight.intensity = presetA.hemiIntensity + (presetB.hemiIntensity - presetA.hemiIntensity) * k;
    }
    if (dirLight) {
      tmpColA.setHex(presetA.dirColor);
      tmpColB.setHex(presetB.dirColor);
      dirLight.color.copy(tmpColA).lerp(tmpColB, k);
      dirLight.intensity = presetA.dirIntensity + (presetB.dirIntensity - presetA.dirIntensity) * k;
      dirLightOffset.x = presetA.sunOffset.x + (presetB.sunOffset.x - presetA.sunOffset.x) * k;
      dirLightOffset.y = presetA.sunOffset.y + (presetB.sunOffset.y - presetA.sunOffset.y) * k;
      dirLightOffset.z = presetA.sunOffset.z + (presetB.sunOffset.z - presetA.sunOffset.z) * k;
    }
    if (oceanMesh && oceanMesh.material && oceanMesh.material.color) {
      tmpColA.setHex(presetA.ocean);
      tmpColB.setHex(presetB.ocean);
      oceanMesh.material.color.copy(tmpColA).lerp(tmpColB, k);
    }

    const starA = presetA.starsVisible ? 1 : 0;
    const starB = presetB.starsVisible ? 1 : 0;
    const starAmt = starA + (starB - starA) * k;
    const nightWeight = (p) => (p === TIME_OF_DAY_PRESETS.night ? 1 : p === TIME_OF_DAY_PRESETS.sunset ? 0.35 : 0);
    currentNightFactor = nightWeight(presetA) + (nightWeight(presetB) - nightWeight(presetA)) * k;
    if (nightStars) {
      nightStars.visible = starAmt > 0.04;
      if (nightStars.visible && nightStars.material) {
        const twinkle = 0.78 + 0.22 * Math.sin((now || performance.now()) * 0.0024);
        nightStars.material.opacity = starAmt * twinkle;
      }
    }
    if (nightMoon) {
      nightMoon.visible = starAmt > 0.25;
    }
    const glow = windowGlowMat || sharedMats.windowGlow;
    if (glow) {
      tmpColA.setHex(presetA.winEmissive);
      tmpColB.setHex(presetB.winEmissive);
      glow.emissive.copy(tmpColA).lerp(tmpColB, k);
      glow.emissiveIntensity = presetA.winIntensity + (presetB.winIntensity - presetA.winIntensity) * k;
    }
  }

  function updateCycleAtmosphere(now) {
    if (currentTimeOfDay !== "cycle" || !initialized3D) return;
    // 20 分鐘完整循環：0.00~0.08 黎明 -> 0.08~0.54 白天 -> 0.54~0.68 黃昏 -> 0.68~0.92 星夜 -> 0.92~1.00 破曉
    const phase = (Date.now() % CYCLE_DURATION_MS) / CYCLE_DURATION_MS;
    const D = TIME_OF_DAY_PRESETS.day;
    const S = TIME_OF_DAY_PRESETS.sunset;
    const N = TIME_OF_DAY_PRESETS.night;

    if (phase < 0.08) {
      lerpAtmosphere(S, D, phase / 0.08, now);
    } else if (phase < 0.54) {
      lerpAtmosphere(D, D, 0, now);
      // 白天太陽隨時間緩慢劃過天空
      const sunT = (phase - 0.08) / 0.46;
      const ang = (sunT - 0.5) * 1.6;
      dirLightOffset.x = Math.sin(ang) * 26;
      dirLightOffset.y = 18 + Math.cos(ang) * 11;
      dirLightOffset.z = 14 + Math.cos(ang) * 6;
    } else if (phase < 0.62) {
      lerpAtmosphere(D, S, (phase - 0.54) / 0.08, now);
    } else if (phase < 0.70) {
      lerpAtmosphere(S, N, (phase - 0.62) / 0.08, now);
    } else if (phase < 0.92) {
      lerpAtmosphere(N, N, 0, now);
    } else {
      lerpAtmosphere(N, S, (phase - 0.92) / 0.08, now);
    }
  }

  function apply3DTimeOfDay(mode) {
    const normalized = (mode === "cycle" || mode === "day" || mode === "sunset" || mode === "night") ? mode : "cycle";
    currentTimeOfDay = normalized;

    if (normalized === "cycle") {
      updateCycleAtmosphere(performance.now());
      return currentTimeOfDay;
    }

    const preset = TIME_OF_DAY_PRESETS[normalized] || TIME_OF_DAY_PRESETS.day;
    lerpAtmosphere(preset, preset, 0, performance.now());
    if (initialized3D && dirLight) {
      dirLight.position.set(
        cam.x + dirLightOffset.x,
        dirLightOffset.y,
        cam.z + dirLightOffset.z
      );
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
          if (t.type === "capital" && k && k.equipped_capital_skin) {
            mix(String(k.equipped_capital_skin).length * 131 + String(k.equipped_capital_skin).charCodeAt(0));
          }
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
    const flowerTransforms = [];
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

          const capSkin = tileData.type === "capital" && ownerKingdom ? String(ownerKingdom.equipped_capital_skin || "") : "";
          const effectiveType =
            capSkin === "admin_hacker_fortress"
              ? "capital_hacker"
              : capSkin === "cosmic_void_citadel_awakened"
                ? "capital_cosmic_awakened"
                : capSkin === "cosmic_void_citadel"
                  ? "capital_cosmic"
                  : tileData.type;

          buildingJobs.push({
            type: effectiveType,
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
          } else if (terrain === "grass" && (h32 % 3 === 0)) {
            // 草原微縮野花點綴（粉、金、白、淺藍）
            const fPalette = [0xf472b6, 0xfbbf24, 0xf8fafc, 0x93c5fd];
            const fCount = 2 + (h32 % 2);
            for (let f = 0; f < fCount; f++) {
              const ang = ((h32 >> (f * 5 + 1)) % 628) * 0.01;
              const rad = 0.22 + ((h32 >> (f * 3)) % 8) * 0.042;
              flowerTransforms.push({
                x: pos.x + Math.cos(ang) * rad,
                y: GROUND_Y + yJitter + 0.035,
                z: pos.z + Math.sin(ang) * rad,
                color: fPalette[(h32 + f) % fPalette.length]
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
      pineCone3Inst = new THREE.InstancedMesh(sharedGeos.pineCone3, sharedMats.pine3, pineTransforms.length);
      pineCone1Inst.castShadow = true;
      pineCone2Inst.castShadow = true;
      pineCone3Inst.castShadow = true;
      for (let i = 0; i < pineTransforms.length; i++) {
        const p = pineTransforms[i];
        dummy.rotation.set(0, i * 1.1, 0);
        dummy.scale.set(p.s, p.s, p.s);

        dummy.position.set(p.x, p.y + 0.14 * p.s, p.z);
        dummy.updateMatrix();
        pineTrunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 0.36 * p.s, p.z);
        dummy.updateMatrix();
        pineCone1Inst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 0.56 * p.s, p.z);
        dummy.updateMatrix();
        pineCone2Inst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(p.x, p.y + 0.74 * p.s, p.z);
        dummy.updateMatrix();
        pineCone3Inst.setMatrixAt(i, dummy.matrix);
      }
      pineTrunkInst.instanceMatrix.needsUpdate = true;
      pineCone1Inst.instanceMatrix.needsUpdate = true;
      pineCone2Inst.instanceMatrix.needsUpdate = true;
      pineCone3Inst.instanceMatrix.needsUpdate = true;
      terrainGroup.add(pineTrunkInst, pineCone1Inst, pineCone2Inst, pineCone3Inst);
    }

    if (flowerTransforms.length > 0) {
      flowerInst = new THREE.InstancedMesh(sharedGeos.flower, sharedMats.flower, flowerTransforms.length);
      const fc = new THREE.Color();
      for (let i = 0; i < flowerTransforms.length; i++) {
        const fl = flowerTransforms[i];
        dummy.position.set(fl.x, fl.y, fl.z);
        dummy.rotation.set(0, i * 0.8, 0);
        dummy.scale.set(1, 0.72, 1);
        dummy.updateMatrix();
        flowerInst.setMatrixAt(i, dummy.matrix);
        fc.setHex(fl.color);
        flowerInst.setColorAt(i, fc);
      }
      flowerInst.instanceMatrix.needsUpdate = true;
      if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
      terrainGroup.add(flowerInst);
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
    animatedCosmic = [];
    animatedHacker = [];

    // 預先生成駭客矩陣代碼雨貼圖＋綠色雷達光場貼圖（共用於所有駭客要塞）
    let hackerMatrixTex = sharedMats.hackerMatrixTex || null;
    if (!hackerMatrixTex) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, 256, 256);
      ctx.font = "bold 14px monospace";
      const glyphs = ["0", "1", "0", "1", "R", "X", "7", "F", ">", "_", "A", "9"];
      for (let col = 0; col < 16; col++) {
        const x = col * 16 + 3;
        const headRow = (col * 5 + 3) % 14;
        for (let row = 0; row < 14; row++) {
          const dist = (headRow - row + 14) % 14;
          const alpha = dist === 0 ? 0.95 : dist < 5 ? 0.65 - dist * 0.11 : 0.12;
          ctx.fillStyle = dist === 0
            ? `rgba(187, 247, 208, ${alpha})`
            : col % 4 === 0
              ? `rgba(34, 211, 238, ${alpha})`
              : `rgba(34, 197, 94, ${alpha})`;
          ctx.fillText(glyphs[(col * 7 + row * 3) % glyphs.length], x, row * 18 + 14);
        }
      }
      hackerMatrixTex = new THREE.CanvasTexture(c);
      hackerMatrixTex.wrapS = THREE.RepeatWrapping;
      hackerMatrixTex.wrapT = THREE.RepeatWrapping;
      sharedMats.hackerMatrixTex = hackerMatrixTex;
    }

    let hackerRadarTex = sharedMats.hackerRadarTex || null;
    if (!hackerRadarTex) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext("2d");
      const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 128);
      g.addColorStop(0.00, "rgba(74, 222, 128, 0.72)");
      g.addColorStop(0.32, "rgba(16, 185, 129, 0.36)");
      g.addColorStop(0.68, "rgba(6, 182, 212, 0.16)");
      g.addColorStop(1.00, "rgba(2, 20, 12, 0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      // 雷達同心虛線圈與十字準星
      ctx.strokeStyle = "rgba(74, 222, 128, 0.38)";
      ctx.lineWidth = 1.5;
      [42, 82, 118].forEach((rad) => {
        ctx.beginPath();
        ctx.arc(128, 128, rad, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(128, 12); ctx.lineTo(128, 244);
      ctx.moveTo(12, 128); ctx.lineTo(244, 128);
      ctx.stroke();
      hackerRadarTex = new THREE.CanvasTexture(c);
      sharedMats.hackerRadarTex = hackerRadarTex;
    }

    // 預先生成 5 格半徑漸層宇宙光場貼圖（共用於所有覺醒城堡）
    let awakenedGlowTex = sharedMats.awakenedGlowTex || null;
    if (!awakenedGlowTex) {
      const c = document.createElement("canvas");
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext("2d");
      const g = ctx.createRadialGradient(128, 128, 6, 128, 128, 128);
      g.addColorStop(0.00, "rgba(216, 180, 254, 0.85)");
      g.addColorStop(0.22, "rgba(168, 85, 247, 0.56)");
      g.addColorStop(0.55, "rgba(107, 33, 168, 0.28)");
      g.addColorStop(0.82, "rgba(59, 7, 100, 0.11)");
      g.addColorStop(1.00, "rgba(20, 5, 45, 0.0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      awakenedGlowTex = new THREE.CanvasTexture(c);
      sharedMats.awakenedGlowTex = awakenedGlowTex;
    }

    for (let i = 0; i < buildingJobs.length; i++) {
      const bj = buildingJobs[i];
      const isCosmic = bj.type === "capital_cosmic" || bj.type === "capital_cosmic_awakened";
      const isAwakened = bj.type === "capital_cosmic_awakened";
      const isHacker = bj.type === "capital_hacker";
      const tplKey = isHacker
        ? (customModels.capital_hacker ? "capital_hacker" : "capital")
        : isCosmic
          ? (customModels.capital_cosmic ? "capital_cosmic" : "capital")
          : bj.type;
      const tpl = bj.isBroken
        ? getBrokenTemplate()
        : getBuildingTemplate(tplKey, bj.bannerColor, bj.lv);
      const inst = tpl.clone();
      inst.position.set(bj.x, bj.y, bj.z);
      inst.rotation.y = bj.rotY;

      // 蒐集風車葉片、旗幟、宇宙能量塔與駭客要塞動態零件供每幀動畫
      if (!bj.isBroken) {
        if (isHacker) {
          const hrig = {
            core: null,
            ring1: null,
            ring2: null,
            swarm: null,
            up1: null,
            up2: null,
            coreLight: null,
            coreAura: null,
            matrixCurtain: null,
            matrixTex: null,
            skyLaser: null,
            radarDisc: null,
            radarWaves: [],
            seed: i * 1.9
          };
          inst.traverse((child) => {
            if (child.name === "HackerHoloCore") hrig.core = child;
            else if (child.name === "HackerScanRing1") hrig.ring1 = child;
            else if (child.name === "HackerScanRing2") hrig.ring2 = child;
            else if (child.name === "HackerDataSwarm") hrig.swarm = child;
            else if (child.name === "HackerUploadRing1") hrig.up1 = child;
            else if (child.name === "HackerUploadRing2") hrig.up2 = child;
          });

          // 1. 全息核心螢光綠微光罩 + 綠光點光源
          const coreAura = new THREE.Mesh(
            new THREE.SphereGeometry(0.46, 14, 10),
            new THREE.MeshBasicMaterial({
              color: 0x10b981,
              transparent: true,
              opacity: 0.24,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          coreAura.position.set(0, 2.12, 0);
          inst.add(coreAura);
          hrig.coreAura = coreAura;

          const coreLight = new THREE.PointLight(0x22c55e, 1.4, 11.5, 1.4);
          coreLight.position.set(0, 2.12, 0);
          inst.add(coreLight);
          hrig.coreLight = coreLight;

          // 2. 環繞主堡流動的《駭客任務》綠色代碼雨全息光幕圓柱
          const matTex = hackerMatrixTex.clone();
          matTex.needsUpdate = true;
          const matrixCurtain = new THREE.Mesh(
            new THREE.CylinderGeometry(0.92, 0.92, 2.35, 24, 1, true),
            new THREE.MeshBasicMaterial({
              map: matTex,
              transparent: true,
              opacity: 0.42,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          matrixCurtain.position.set(0, 1.38, 0);
          inst.add(matrixCurtain);
          hrig.matrixCurtain = matrixCurtain;
          hrig.matrixTex = matTex;

          // 3. 細緻直衝天際的青綠 ROOT 加密資料光束
          const skyH = 34;
          const skyLaser = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.11, skyH, 10, 1, true),
            new THREE.MeshBasicMaterial({
              color: 0x34d399,
              transparent: true,
              opacity: 0.36,
              side: THREE.DoubleSide,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
              fog: false
            })
          );
          skyLaser.position.set(0, 2.12 + skyH * 0.5, 0);
          inst.add(skyLaser);
          hrig.skyLaser = skyLaser;

          // 4. 地面旋轉駭客雷達網格光盤＋2 層持續外擴雷達掃描波
          const radarR = HEX_R * SQRT3 * 2.8;
          const radarDisc = new THREE.Mesh(
            new THREE.PlaneGeometry(radarR * 2, radarR * 2),
            new THREE.MeshBasicMaterial({
              map: hackerRadarTex,
              transparent: true,
              opacity: 0.38,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          radarDisc.rotation.x = -Math.PI / 2;
          radarDisc.position.set(0, 0.06, 0);
          inst.add(radarDisc);
          hrig.radarDisc = radarDisc;

          const hWaveGeo = new THREE.RingGeometry(0.90, 1.0, 6);
          for (let w = 0; w < 2; w++) {
            const hw = new THREE.Mesh(
              hWaveGeo,
              new THREE.MeshBasicMaterial({
                color: w === 0 ? 0x4ade80 : 0x22d3ee,
                transparent: true,
                opacity: 0.6,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending
              })
            );
            hw.rotation.x = -Math.PI / 2;
            hw.position.set(0, 0.085 + w * 0.01, 0);
            inst.add(hw);
            hrig.radarWaves.push(hw);
          }

          animatedHacker.push(hrig);
        } else if (isCosmic) {
          const rig = {
            awakened: isAwakened,
            orb: null,
            ring1: null,
            ring2: null,
            orbitals: null,
            pulse1: null,
            pulse2: null,
            orbLight: null,
            auraInner: null,
            auraOuter: null,
            feedBeam: null,
            skyBeamOuter: null,
            skyBeamCore: null,
            groundGlow: null,
            waveRings: [],
            seed: i * 1.7
          };
          inst.traverse((child) => {
            if (child.name === "CosmicOrbCore") rig.orb = child;
            else if (child.name === "CosmicRing1") rig.ring1 = child;
            else if (child.name === "CosmicRing2") rig.ring2 = child;
            else if (child.name === "CosmicOrbitals") rig.orbitals = child;
            else if (child.name === "CosmicPulseRing1") rig.pulse1 = child;
            else if (child.name === "CosmicPulseRing2") rig.pulse2 = child;
          });
          // 上方懸浮紫黑能量球光暈與點光源
          const auraInner = new THREE.Mesh(
            new THREE.SphereGeometry(isAwakened ? 0.50 : 0.45, 16, 12),
            new THREE.MeshBasicMaterial({
              color: 0x2e0659,
              transparent: true,
              opacity: 0,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          auraInner.position.set(0, 2.08, 0);
          inst.add(auraInner);
          rig.auraInner = auraInner;

          const auraOuter = new THREE.Mesh(
            new THREE.SphereGeometry(isAwakened ? 0.76 : 0.64, 16, 12),
            new THREE.MeshBasicMaterial({
              color: 0x7e22ce,
              transparent: true,
              opacity: 0,
              depthWrite: false,
              blending: THREE.AdditiveBlending
            })
          );
          auraOuter.position.set(0, 2.08, 0);
          inst.add(auraOuter);
          rig.auraOuter = auraOuter;

          // 覺醒時點光源半徑大幅擴展至 14.5（覆蓋周圍 5 格漸層照亮！）
          const orbLight = new THREE.PointLight(
            isAwakened ? 0x9333ea : 0x7e22ce,
            0,
            isAwakened ? 14.5 : 8.5,
            isAwakened ? 1.25 : 1.6
          );
          orbLight.position.set(0, 2.08, 0);
          inst.add(orbLight);
          rig.orbLight = orbLight;

          if (isAwakened) {
            // 1. 下方能量塔轟擊能量球的超載光柱
            const feedBeam = new THREE.Mesh(
              new THREE.CylinderGeometry(0.11, 0.17, 0.85, 12, 1, true),
              new THREE.MeshBasicMaterial({
                color: 0xe879f9,
                transparent: true,
                opacity: 0.72,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending
              })
            );
            feedBeam.position.set(0, 1.68, 0);
            inst.add(feedBeam);
            rig.feedBeam = feedBeam;

            // 2. 能量球朝天空直衝星穹的雙層宇宙天柱光束（高 44 單位！）
            const skyH = 44;
            const skyBeamOuter = new THREE.Mesh(
              new THREE.CylinderGeometry(0.42, 0.20, skyH, 14, 1, true),
              new THREE.MeshBasicMaterial({
                color: 0x9333ea,
                transparent: true,
                opacity: 0.44,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                fog: false
              })
            );
            skyBeamOuter.position.set(0, 2.08 + skyH * 0.5, 0);
            inst.add(skyBeamOuter);
            rig.skyBeamOuter = skyBeamOuter;

            const skyBeamCore = new THREE.Mesh(
              new THREE.CylinderGeometry(0.14, 0.08, skyH, 10, 1, true),
              new THREE.MeshBasicMaterial({
                color: 0xf5d0fe,
                transparent: true,
                opacity: 0.82,
                side: THREE.DoubleSide,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                fog: false
              })
            );
            skyBeamCore.position.set(0, 2.08 + skyH * 0.5, 0);
            inst.add(skyBeamCore);
            rig.skyBeamCore = skyBeamCore;

            // 3. 周圍 5 格漸層照亮光場圓盤（5 格六角距離 ≈ 8.7 單位）
            const fiveHexR = HEX_R * SQRT3 * 5.2;
            const groundGlow = new THREE.Mesh(
              new THREE.PlaneGeometry(fiveHexR * 2, fiveHexR * 2),
              new THREE.MeshBasicMaterial({
                map: awakenedGlowTex,
                transparent: true,
                opacity: 0.52,
                depthWrite: false,
                blending: THREE.AdditiveBlending
              })
            );
            groundGlow.rotation.x = -Math.PI / 2;
            groundGlow.position.set(0, 0.06, 0);
            inst.add(groundGlow);
            rig.groundGlow = groundGlow;

            // 4. 3 道持續往外擴散至 5 格的宇宙能量衝擊波環
            const waveGeo = new THREE.RingGeometry(0.86, 1.0, 40);
            for (let w = 0; w < 3; w++) {
              const wave = new THREE.Mesh(
                waveGeo,
                new THREE.MeshBasicMaterial({
                  color: w % 2 === 0 ? 0xc084fc : 0x7e22ce,
                  transparent: true,
                  opacity: 0.65,
                  side: THREE.DoubleSide,
                  depthWrite: false,
                  blending: THREE.AdditiveBlending
                })
              );
              wave.rotation.x = -Math.PI / 2;
              wave.position.set(0, 0.09 + w * 0.012, 0);
              inst.add(wave);
              rig.waveRings.push(wave);
            }
          }

          if (rig.orb || rig.ring1) animatedCosmic.push(rig);
        } else if (bj.type === "farm" || bj.type === "capital" || bj.type === "barracks") {
          inst.traverse((child) => {
            if (child.userData && child.userData.anim === "windmill") {
              animatedWindmills.push(child);
            } else if (child.userData && child.userData.anim === "flag") {
              animatedFlags.push(child);
            }
          });
        }
      }
      buildingsGroup.add(inst);
    }

    for (let i = 0; i < wallBeamJobs.length; i++) {
      const wb = wallBeamJobs[i];
      buildingsGroup.add(createWallBeamSegment(wb.x1, wb.z1, wb.x2, wb.z2));
    }

    // 5. 重建領土上漫步的迷你 3D 人民
    rebuildCitizens(cq, cr);

    builtCenterQ = cq;
    builtCenterR = cr;
  }

  /* -------------------- 領土上自由漫步的迷你 3D 人民系統 -------------------- */
  function createCitizenMesh(bannerColor, seed) {
    const THREE = window.THREE;
    const g = new THREE.Group();

    // 約一半穿陣營色服飾，另一半穿豐富活潑的平民服色
    const useBanner = (seed % 2) === 0;
    const tunicMat = useBanner
      ? getBannerMaterial(bannerColor, 0.72)
      : sharedMats.villagerTunics[seed % sharedMats.villagerTunics.length];

    // 可愛左右雙腳（步行交錯擺動）
    const footL = new THREE.Mesh(sharedGeos.citFoot, sharedMats.wood);
    footL.position.set(-0.022, 0.016, 0);
    g.add(footL);

    const footR = new THREE.Mesh(sharedGeos.citFoot, sharedMats.wood);
    footR.position.set(0.022, 0.016, 0);
    g.add(footR);

    // 身體外袍
    const body = new THREE.Mesh(sharedGeos.citBody, tunicMat);
    body.position.y = 0.088;
    body.castShadow = true;
    g.add(body);

    // 圓潤小頭
    const head = new THREE.Mesh(sharedGeos.citHead, sharedMats.skin);
    head.position.y = 0.175;
    head.castShadow = true;
    g.add(head);

    // 部分村民戴草帽（農夫／旅人）
    if (seed % 3 === 0) {
      const brim = new THREE.Mesh(sharedGeos.citHatBrim, sharedMats.strawHat);
      brim.position.y = 0.205;
      g.add(brim);
      const top = new THREE.Mesh(sharedGeos.citHatTop, sharedMats.strawHat);
      top.position.y = 0.228;
      g.add(top);
    }

    // 部分村民背著小背包／物資包
    if (seed % 4 === 1) {
      const pack = new THREE.Mesh(sharedGeos.citPack, sharedMats.woodLight);
      pack.position.set(0, 0.10, -0.052);
      g.add(pack);
    }

    // 約 1/3 村民提著暖光小燈籠（夜晚特別溫馨！）
    let lantern = null;
    if (seed % 3 === 1) {
      lantern = new THREE.Mesh(sharedGeos.citLantern, sharedMats.windowGlow);
      lantern.position.set(0.058, 0.095, 0.036);
      g.add(lantern);
    }

    g.userData = { footL, footR, lantern };
    return g;
  }

  function getBuildingKeepOutRadius(type) {
    if (type === "capital") return 0.90;
    if (type === "wall") return 0.58;
    if (type === "tower") return 0.62;
    if (type === "house" || type === "farm" || type === "mine" || type === "barracks") return 0.80;
    return 0;
  }

  function pushOutOfBuildings(x, z, tileMap, centerTile) {
    let px = x;
    let pz = z;
    // 檢查當前格與相鄰 6 格的所有建築，將人民平滑推出建築半徑外，確保零穿模
    const checkTiles = [centerTile];
    for (let d = 0; d < 6; d++) {
      const nt = tileMap.get(`${centerTile.q + App.EDGE_DIRS[d][0]}_${centerTile.r + App.EDGE_DIRS[d][1]}`);
      if (nt) checkTiles.push(nt);
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < checkTiles.length; i++) {
        const bt = checkTiles[i];
        if (!bt || bt.keepOutR <= 0) continue;
        const dx = px - bt.x;
        const dz = pz - bt.z;
        const dist = Math.hypot(dx, dz);
        const minR = bt.keepOutR;
        if (dist < minR) {
          if (dist < 0.001) {
            const ang = ((i + 1) * 1.047) % (Math.PI * 2);
            px = bt.x + Math.cos(ang) * (minR + 0.03);
            pz = bt.z + Math.sin(ang) * (minR + 0.03);
          } else {
            const scale = (minR + 0.03) / dist;
            px = bt.x + dx * scale;
            pz = bt.z + dz * scale;
          }
        }
      }
    }
    return { x: px, z: pz };
  }

  function pickCitizenWaypoint(tileInfo, tileMap) {
    // 建築格只沿著六角外圍寬敞步道散步；空地可在草地自由走動
    const ang = Math.random() * Math.PI * 2;
    const rad = tileInfo.keepOutR > 0
      ? Math.min(0.95, tileInfo.keepOutR + 0.05 + Math.random() * 0.07)
      : (0.10 + Math.random() * 0.56);
    const rawX = tileInfo.x + Math.cos(ang) * rad;
    const rawZ = tileInfo.z + Math.sin(ang) * rad;
    const safe = tileMap ? pushOutOfBuildings(rawX, rawZ, tileMap, tileInfo) : { x: rawX, z: rawZ };
    return {
      x: safe.x,
      z: safe.z,
      y: tileInfo.y
    };
  }

  function rebuildCitizens(cq, cr) {
    if (!initialized3D || !citizensGroup) return;
    clearGroup(citizensGroup);
    citizensList = [];

    const kingdoms = App.worldKingdoms || {};
    const tileOwner = App.tileOwnerIndex || {};
    const myId = App.state.playerId;

    // 收集視窗內每個王國擁有的地塊
    const kingdomTiles = new Map();
    for (let dr = -WINDOW_RADIUS; dr <= WINDOW_RADIUS; dr++) {
      const r = cr + dr;
      const qMin = Math.max(-WINDOW_RADIUS, -WINDOW_RADIUS - dr);
      const qMax = Math.min(WINDOW_RADIUS, WINDOW_RADIUS - dr);
      for (let dq = qMin; dq <= qMax; dq++) {
        const q = cq + dq;
        const key = `${q}_${r}`;
        const ownerId = tileOwner[key];
        if (!ownerId) continue;
        const k = kingdoms[ownerId];
        if (!k || !k.tiles || !k.tiles[key]) continue;
        const pos = hexTo3D(q, r);
        const h32 = App.hash32(q, r);
        const yJitter = ((h32 % 5) - 2) * 0.008;
        const td = k.tiles[key];
        const bType = td && td.type && App.FACILITIES[td.type] ? td.type : "";
        const info = {
          q,
          r,
          key,
          x: pos.x,
          y: GROUND_Y + yJitter,
          z: pos.z,
          hasBuilding: !!bType,
          keepOutR: getBuildingKeepOutRadius(bType)
        };
        if (!kingdomTiles.has(ownerId)) kingdomTiles.set(ownerId, new Map());
        kingdomTiles.get(ownerId).set(key, info);
      }
    }

    const MAX_TOTAL_CITIZENS = 78;
    // 優先生成自己王國的活潑人民（依人口與領土大小，12~44 位）
    const orderedIds = Array.from(kingdomTiles.keys()).sort((a, b) => (a === myId ? -1 : b === myId ? 1 : 0));

    let seedCounter = 1;
    for (let oi = 0; oi < orderedIds.length; oi++) {
      if (citizensList.length >= MAX_TOTAL_CITIZENS) break;
      const ownerId = orderedIds[oi];
      const tileMap = kingdomTiles.get(ownerId);
      const tileArr = Array.from(tileMap.values());
      if (tileArr.length === 0) continue;

      const k = kingdoms[ownerId];
      const bannerColor = (k && k.banner_color) || "#2563eb";
      const isMine = ownerId === myId;
      const pop = Number((k && k.population) || (App.getDisplayResources && k ? App.getDisplayResources(k).pop : 12) || 12);

      const targetCount = isMine
        ? Math.min(44, Math.max(12, Math.round(tileArr.length * 1.9 + pop * 0.25)))
        : Math.min(10, Math.max(3, Math.round(tileArr.length * 0.7)));

      const count = Math.min(targetCount, MAX_TOTAL_CITIZENS - citizensList.length);
      for (let i = 0; i < count; i++) {
        const startTile = tileArr[(i * 7 + seedCounter) % tileArr.length];
        const startPt = pickCitizenWaypoint(startTile, tileMap);
        const mesh = createCitizenMesh(bannerColor, seedCounter++);
        mesh.position.set(startPt.x, startPt.y, startPt.z);
        citizensGroup.add(mesh);

        citizensList.push({
          mesh,
          ownerId,
          tileMap,
          curTile: startTile,
          x: startPt.x,
          y: startPt.y,
          z: startPt.z,
          tx: startPt.x,
          ty: startPt.y,
          tz: startPt.z,
          speed: 0.34 + Math.random() * 0.24,
          pauseUntil: performance.now() + Math.random() * 1400,
          phase: Math.random() * Math.PI * 2,
          yaw: Math.random() * Math.PI * 2
        });
      }
    }
  }

  function updateCitizens3D(now) {
    if (!citizensList.length) return;
    const dt = lastCitizenTick ? Math.min(0.08, Math.max(0.005, (now - lastCitizenTick) / 1000)) : 0.016;
    lastCitizenTick = now;

    for (let i = 0; i < citizensList.length; i++) {
      const c = citizensList[i];
      const dx = c.tx - c.x;
      const dz = c.tz - c.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 0.05) {
        if (now < c.pauseUntil) {
          c.mesh.position.set(c.x, c.y, c.z);
          c.mesh.rotation.z = Math.sin(now * 0.003 + c.phase) * 0.04;
          if (c.mesh.userData.footL) c.mesh.userData.footL.position.z = 0;
          if (c.mesh.userData.footR) c.mesh.userData.footR.position.z = 0;
          continue;
        }
        // 挑一格相鄰（優先空地或鄰近步道）且屬於同一王國的領土作為下一個散步目標
        const neighbors = [c.curTile];
        for (let d = 0; d < 6; d++) {
          const nk = `${c.curTile.q + App.EDGE_DIRS[d][0]}_${c.curTile.r + App.EDGE_DIRS[d][1]}`;
          const nt = c.tileMap.get(nk);
          if (nt) {
            neighbors.push(nt);
            if (!nt.hasBuilding) neighbors.push(nt); // 空地加權讓散步路線更自然寬敞
          }
        }
        const nextTile = neighbors[Math.floor(Math.random() * neighbors.length)];
        c.curTile = nextTile;
        const wp = pickCitizenWaypoint(nextTile, c.tileMap);
        c.tx = wp.x;
        c.ty = wp.y;
        c.tz = wp.z;
        c.pauseUntil = now + 900 + Math.random() * 2100;
        continue;
      }

      const step = Math.min(dist, c.speed * dt);
      const nextX = c.x + (dx / dist) * step;
      const nextZ = c.z + (dz / dist) * step;
      // 即時碰撞防穿模：若路線擦過建築本體，平滑沿外牆繞行絕不穿進建築！
      const safe = pushOutOfBuildings(nextX, nextZ, c.tileMap, c.curTile);
      const movedX = safe.x - c.x;
      const movedZ = safe.z - c.z;
      c.x = safe.x;
      c.z = safe.z;
      c.y += (c.ty - c.y) * Math.min(1, dt * 6);

      // 若被建築擋住幾乎原地打轉，直接換一個空曠目標點
      if (Math.hypot(movedX, movedZ) < step * 0.25) {
        const wp = pickCitizenWaypoint(c.curTile, c.tileMap);
        c.tx = wp.x;
        c.ty = wp.y;
        c.tz = wp.z;
      }

      // 平滑轉向實際行進方向
      const faceDx = Math.hypot(movedX, movedZ) > 0.001 ? movedX : dx;
      const faceDz = Math.hypot(movedX, movedZ) > 0.001 ? movedZ : dz;
      const targetYaw = Math.atan2(faceDx, faceDz);
      let diff = targetYaw - c.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      c.yaw += diff * Math.min(1, dt * 10);

      // 可愛步行彈跳＋左右搖擺＋雙腳交替邁步
      const stride = now * 0.016 + c.phase;
      const bob = Math.abs(Math.sin(stride)) * 0.032;
      c.mesh.position.set(c.x, c.y + bob, c.z);
      c.mesh.rotation.y = c.yaw;
      c.mesh.rotation.z = Math.sin(stride) * 0.10;
      if (c.mesh.userData.footL && c.mesh.userData.footR) {
        const swing = Math.sin(stride) * 0.026;
        c.mesh.userData.footL.position.z = swing;
        c.mesh.userData.footR.position.z = -swing;
      }
    }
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
    const hasEnemy = !!(enemy && enemy.deployed && enemy.soldiers > 0);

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

      if (defenderSquadGroup && defenderSquadGroup.visible && siege.enemyArmy && siege.enemyArmy.deployed) {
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

      // 選中箭塔時顯示 2 格射程紅圈；選中兵營時顯示動態駐防覆蓋藍圈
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
      if (td && td.type === "barracks" && barracksRangeMesh && barracksRangeFillMesh) {
        const bRange = App.getBarracksRange ? App.getBarracksRange(td.lv || 1) : 2;
        const rad = HEX_R * SQRT3 * (bRange + 0.42);
        barracksRangeMesh.position.set(p.x, GROUND_Y + 0.044, p.z);
        barracksRangeMesh.scale.set(rad, rad, 1);
        barracksRangeMesh.visible = true;
        barracksRangeFillMesh.position.set(p.x, GROUND_Y + 0.036, p.z);
        barracksRangeFillMesh.scale.set(rad, rad, 1);
        barracksRangeFillMesh.visible = true;
      } else if (barracksRangeMesh && barracksRangeFillMesh) {
        barracksRangeMesh.visible = false;
        barracksRangeFillMesh.visible = false;
      }
    } else {
      selectedRingMesh.visible = false;
      towerRangeMesh.visible = false;
      if (barracksRangeMesh) barracksRangeMesh.visible = false;
      if (barracksRangeFillMesh) barracksRangeFillMesh.visible = false;
    }

    // 攻城模式時：即時在地表顯示敵方未損毀兵營的駐防覆蓋範圍圈（讓進攻方一眼看清哪格安全！）
    if (siegeBarracksRingsGroup) {
      const s = App.state.siege;
      const sig = s && s.tileMeta
        ? `${s.defenderId}_${s.broken ? s.broken.size : 0}`
        : "";
      if (siegeBarracksRingsGroup.userData.sig !== sig) {
        clearGroup(siegeBarracksRingsGroup);
        siegeBarracksRingsGroup.userData.sig = sig;
        if (s && s.tileMeta) {
          const THREE = window.THREE;
          for (const [tk, meta] of Object.entries(s.tileMeta)) {
            if (!meta || meta.type !== "barracks") continue;
            if (s.broken && s.broken.has(tk)) continue;
            const { q: bq, r: br } = App.parseTileKey(tk);
            const bp = hexTo3D(bq, br);
            const bRange = App.getBarracksRange ? App.getBarracksRange(meta.lv || 1) : 2;
            const rad = HEX_R * SQRT3 * (bRange + 0.42);
            const ring = new THREE.Mesh(
              new THREE.RingGeometry(rad - 0.11, rad, 56),
              new THREE.MeshBasicMaterial({
                color: 0x38bdf8,
                transparent: true,
                opacity: 0.62,
                side: THREE.DoubleSide
              })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.set(bp.x, GROUND_Y + 0.048, bp.z);
            siegeBarracksRingsGroup.add(ring);

            const fill = new THREE.Mesh(
              new THREE.CircleGeometry(rad, 48),
              new THREE.MeshBasicMaterial({
                color: 0x0ea5e9,
                transparent: true,
                opacity: 0.09,
                side: THREE.DoubleSide,
                depthWrite: false
              })
            );
            fill.rotation.x = -Math.PI / 2;
            fill.position.set(bp.x, GROUND_Y + 0.038, bp.z);
            siegeBarracksRingsGroup.add(fill);
          }
        }
      }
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

      // 2.5 更新 20 分鐘自動日夜循環（若為 cycle 模式）
      if (currentTimeOfDay === "cycle") {
        updateCycleAtmosphere(now);
      }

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
          if (currentTimeOfDay !== "cycle" && nightStars.material) {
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

      // 4. 建築微動畫（風車旋轉、王國旗幟飄揚、宇宙星核能量塔動態供能！）
      for (let i = 0; i < animatedWindmills.length; i++) {
        animatedWindmills[i].rotation.z = -now * 0.0022 - i * 0.7;
      }
      for (let i = 0; i < animatedFlags.length; i++) {
        animatedFlags[i].rotation.y = Math.sin(now * 0.005 + i * 1.3) * 0.24;
      }
      if (animatedCosmic.length > 0) {
        const sec = now * 0.001;
        for (let i = 0; i < animatedCosmic.length; i++) {
          const rig = animatedCosmic[i];
          const t = sec + rig.seed;
          const levY = 2.08 + Math.sin(t * 2.2) * 0.075;
          if (rig.orb) {
            rig.orb.position.y = levY;
            rig.orb.rotation.y = t * 0.95;
            rig.orb.rotation.x = Math.sin(t * 0.7) * 0.35;
            const pulseS = 1 + Math.sin(t * 3.8) * 0.045;
            rig.orb.scale.set(pulseS, pulseS, pulseS);
          }
          if (rig.ring1) {
            rig.ring1.position.y = levY;
            rig.ring1.rotation.y = t * 1.35;
            rig.ring1.rotation.z = Math.sin(t * 0.6) * 0.25;
          }
          if (rig.ring2) {
            rig.ring2.position.y = levY;
            rig.ring2.rotation.y = -t * 1.75;
            rig.ring2.rotation.x = Math.cos(t * 0.8) * 0.3;
          }
          if (rig.orbitals) {
            rig.orbitals.position.y = levY;
            rig.orbitals.rotation.y = t * 0.85;
          }
          if (rig.pulse1) {
            const p1 = (t * 0.75) % 1;
            rig.pulse1.position.y = 1.34 + p1 * 0.68;
            const s1 = 1.15 - p1 * 0.55;
            rig.pulse1.scale.set(s1, 1, s1);
            rig.pulse1.rotation.y = t * 2.4;
          }
          if (rig.pulse2) {
            const p2 = ((t * 0.75) + 0.5) % 1;
            rig.pulse2.position.y = 1.34 + p2 * 0.68;
            const s2 = 1.15 - p2 * 0.55;
            rig.pulse2.scale.set(s2, 1, s2);
            rig.pulse2.rotation.y = -t * 2.4;
          }
          // 夜晚專屬紫黑光芒；若已覺醒則全天候啟動直衝天際光柱＋5格漸層照亮＋持續擴散能量波！
          const nightGlow = rig.awakened ? Math.max(0.45, currentNightFactor) : currentNightFactor;
          const glowBreath = 0.86 + 0.14 * Math.sin(t * 3.2);
          if (rig.auraInner) {
            rig.auraInner.position.y = levY;
            rig.auraInner.visible = nightGlow > 0.03;
            rig.auraInner.material.opacity = nightGlow * (rig.awakened ? 0.72 : 0.55) * glowBreath;
            const as1 = 1 + Math.sin(t * 2.6) * 0.06;
            rig.auraInner.scale.set(as1, as1, as1);
          }
          if (rig.auraOuter) {
            rig.auraOuter.position.y = levY;
            rig.auraOuter.visible = nightGlow > 0.03;
            rig.auraOuter.material.opacity = nightGlow * (rig.awakened ? 0.48 : 0.34) * glowBreath;
            const as2 = 1 + Math.cos(t * 2.1) * 0.08;
            rig.auraOuter.scale.set(as2, as2, as2);
          }
          if (rig.orbLight) {
            rig.orbLight.position.y = levY;
            rig.orbLight.intensity = rig.awakened
              ? (2.4 + currentNightFactor * 3.8) * glowBreath
              : nightGlow * 3.0 * glowBreath;
          }
          if (rig.awakened) {
            if (rig.feedBeam) {
              const fs = 0.92 + 0.18 * Math.sin(t * 7.5);
              rig.feedBeam.scale.set(fs, 1, fs);
              rig.feedBeam.material.opacity = 0.55 + 0.32 * Math.sin(t * 6.0);
            }
            if (rig.skyBeamOuter) {
              const bs = 0.94 + 0.12 * Math.sin(t * 4.2);
              rig.skyBeamOuter.scale.set(bs, 1, bs);
              rig.skyBeamOuter.material.opacity = (0.28 + currentNightFactor * 0.32) * glowBreath;
            }
            if (rig.skyBeamCore) {
              const cs = 0.90 + 0.16 * Math.cos(t * 6.4);
              rig.skyBeamCore.scale.set(cs, 1, cs);
              rig.skyBeamCore.material.opacity = (0.58 + currentNightFactor * 0.34) * glowBreath;
            }
            if (rig.groundGlow) {
              rig.groundGlow.material.opacity = (0.30 + currentNightFactor * 0.55) * (0.90 + 0.10 * Math.sin(t * 2.0));
            }
            if (rig.waveRings && rig.waveRings.length > 0) {
              const maxR = HEX_R * SQRT3 * 5.1; // 精準擴散至周圍 5 格！
              for (let w = 0; w < rig.waveRings.length; w++) {
                const prog = ((t * 0.34) + w / rig.waveRings.length) % 1;
                const rCur = 0.55 + prog * (maxR - 0.55);
                const wave = rig.waveRings[w];
                wave.scale.set(rCur, rCur, 1);
                // 先亮起再隨擴散平滑淡出
                const fade = Math.sin(prog * Math.PI) * (1 - prog * 0.45);
                wave.material.opacity = fade * (0.45 + currentNightFactor * 0.45);
              }
            }
          }
        }
      }

      // 4d. 管理員限定「ROOT://矩陣駭客要塞」全息方塊、代碼雨光幕與六角雷達掃描動畫
      if (animatedHacker.length > 0) {
        const baseT = now * 0.001;
        for (let i = 0; i < animatedHacker.length; i++) {
          const hrig = animatedHacker[i];
          const t = baseT + hrig.seed;
          const levY = 2.12 + Math.sin(t * 2.4) * 0.075;
          const breath = 0.85 + 0.15 * Math.sin(t * 4.2);

          if (hrig.core) {
            hrig.core.position.y = levY;
            hrig.core.rotation.y = t * 1.15;
            hrig.core.rotation.x = Math.sin(t * 0.85) * 0.35;
            const cs = 1 + Math.sin(t * 4.4) * 0.04;
            hrig.core.scale.set(cs, cs, cs);
          }
          if (hrig.ring1) {
            hrig.ring1.position.y = levY;
            hrig.ring1.rotation.y = t * 1.55;
            hrig.ring1.rotation.z = Math.sin(t * 0.7) * 0.22;
          }
          if (hrig.ring2) {
            hrig.ring2.position.y = levY;
            hrig.ring2.rotation.y = -t * 2.05;
            hrig.ring2.rotation.x = Math.cos(t * 0.9) * 0.28;
          }
          if (hrig.swarm) {
            hrig.swarm.position.y = levY + Math.cos(t * 1.8) * 0.04;
            hrig.swarm.rotation.y = -t * 0.95;
          }
          if (hrig.up1) {
            const p1 = (t * 0.92) % 1;
            hrig.up1.position.y = 1.35 + p1 * 0.72;
            const s1 = 1.18 - p1 * 0.55;
            hrig.up1.scale.set(s1, 1, s1);
            hrig.up1.rotation.y = t * 2.8;
          }
          if (hrig.up2) {
            const p2 = ((t * 0.92) + 0.5) % 1;
            hrig.up2.position.y = 1.35 + p2 * 0.72;
            const s2 = 1.18 - p2 * 0.55;
            hrig.up2.scale.set(s2, 1, s2);
            hrig.up2.rotation.y = -t * 2.8;
          }
          if (hrig.matrixTex) {
            hrig.matrixTex.offset.y = (t * 0.48) % 1;
            hrig.matrixTex.offset.x = (t * 0.08) % 1;
          }
          if (hrig.matrixCurtain) {
            hrig.matrixCurtain.material.opacity = (0.28 + currentNightFactor * 0.34) * breath;
          }
          if (hrig.coreAura) {
            hrig.coreAura.position.y = levY;
            hrig.coreAura.material.opacity = (0.18 + currentNightFactor * 0.42) * breath;
          }
          if (hrig.coreLight) {
            hrig.coreLight.position.y = levY;
            hrig.coreLight.intensity = (1.2 + currentNightFactor * 3.2) * breath;
          }
          if (hrig.skyLaser) {
            const ls = 0.88 + 0.16 * Math.sin(t * 7.2);
            hrig.skyLaser.scale.set(ls, 1, ls);
            hrig.skyLaser.material.opacity = (0.22 + currentNightFactor * 0.40) * breath;
          }
          if (hrig.radarDisc) {
            hrig.radarDisc.rotation.z = -t * 0.32;
            hrig.radarDisc.material.opacity = (0.24 + currentNightFactor * 0.38) * (0.9 + 0.1 * Math.sin(t * 2.5));
          }
          if (hrig.radarWaves && hrig.radarWaves.length > 0) {
            const maxR = HEX_R * SQRT3 * 2.9;
            for (let w = 0; w < hrig.radarWaves.length; w++) {
              const prog = ((t * 0.42) + w / hrig.radarWaves.length) % 1;
              const rCur = 0.52 + prog * (maxR - 0.52);
              const hw = hrig.radarWaves[w];
              hw.scale.set(rCur, rCur, 1);
              hw.rotation.z = t * 0.25 * (w === 0 ? 1 : -1);
              const fade = Math.sin(prog * Math.PI) * (1 - prog * 0.4);
              hw.material.opacity = fade * (0.42 + currentNightFactor * 0.42);
            }
          }
        }
      }

      // 5. 迷你人民漫步、高亮環、攻城部隊與 3D 特效更新
      updateCitizens3D(now);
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

    // 觸控支援（單指平移 / 雙指捏合流暢縮放，防止瀏覽器搶走手勢）
    hostEl.addEventListener("touchstart", (e) => {
      if (activeMode !== "3d") return;
      if (e.touches.length === 1) {
        const t = e.touches[0];
        panDragging = true;
        moved = false;
        pinchDist = 0;
        downX = t.clientX;
        downY = t.clientY;
        lastX = t.clientX;
        lastY = t.clientY;
      } else if (e.touches.length >= 2) {
        e.preventDefault();
        panDragging = false;
        moved = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchDist = Math.max(10, Math.hypot(dx, dy));
        pinchStartDist = cam.tdist;
      }
    }, { passive: false });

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
      } else if (e.touches.length >= 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.max(10, Math.hypot(dx, dy));
        if (pinchDist <= 0) {
          pinchDist = dist;
          pinchStartDist = cam.tdist;
        } else {
          cam.tdist = Math.max(DIST_MIN, Math.min(DIST_MAX, pinchStartDist * (pinchDist / dist)));
        }
      }
    }, { passive: false });

    hostEl.addEventListener("touchend", (e) => {
      if (activeMode !== "3d") return;
      if (panDragging && !moved && e.changedTouches.length === 1 && e.touches.length === 0) {
        const t = e.changedTouches[0];
        handleHexClick3D(t.clientX, t.clientY);
      }
      if (e.touches.length === 1) {
        // 雙指放開一指時平滑銜接單指平移，不跳動
        pinchDist = 0;
        panDragging = true;
        moved = true;
        lastX = e.touches[0].clientX;
        lastY = e.touches[0].clientY;
      } else if (e.touches.length === 0) {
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

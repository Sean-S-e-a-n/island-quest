import {
  db,
  getTodayTW,
  normalizeDaily,
  type TerrainType,
  type TileType,
  type TileData,
  type KingdomRow,
  type SessionInfo,
} from "./core.ts";

// ============================================================
// 六角王國 HEX REALM — 共用領地與資源引擎
// 原始檔位於 supabase/functions/_shared/kingdom.ts
// ============================================================

export const WORLD_SEED = 20261225;
export const WORLD_RADIUS = 80;
export const HEX_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export const STARTER_NEIGHBOR_TYPES: ReadonlyArray<TileType> = [
  "house",
  "farm",
  "mine",
  "barracks",
  "wall",
  "wall",
];

export const BANNER_PALETTE = [
  "#2563eb",
  "#dc2626",
  "#7c3aed",
  "#d97706",
  "#0d9488",
  "#db2777",
  "#4f46e5",
  "#ea580c",
];

export interface ResourceCost {
  gold: number;
  food: number;
}

export const BUILD_COSTS: Record<string, ResourceCost> = {
  house: { gold: 80, food: 40 },
  farm: { gold: 70, food: 0 },
  mine: { gold: 40, food: 70 },
  barracks: { gold: 100, food: 60 },
  wall: { gold: 60, food: 20 },
  tower: { gold: 130, food: 40 },
};

export const CAPITAL_UPGRADE_COSTS: Record<number, ResourceCost> = {
  2: { gold: 450, food: 250 },
  3: { gold: 1350, food: 800 },
  4: { gold: 3600, food: 2200 },
  5: { gold: 9000, food: 5500 },
};

export const EXPAND_TIME_SEC = 480;
export const BUILD_TIME_SEC = 300;
export const UPGRADE_TIME_SEC: Record<number, number> = { 2: 900, 3: 2400, 4: 4500, 5: 7200 };
export const CAPITAL_UPGRADE_TIME_SEC: Record<number, number> = { 2: 1200, 3: 3000, 4: 5400, 5: 9000 };
export const QUIZ_SPEEDUP_SEC = 60;

export function hash32(q: number, r: number, seed = WORLD_SEED): number {
  let x = (Math.imul(q | 0, 374761393) + Math.imul(r | 0, 668265263) + seed) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return (x ^ (x >>> 16)) >>> 0;
}

export function hexDist(q1: number, r1: number, q2: number, r2: number): number {
  const dq = q1 - q2;
  const dr = r1 - r2;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}

export function inWorldBounds(q: number, r: number): boolean {
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= WORLD_RADIUS;
}

export function getTerrain(q: number, r: number): TerrainType {
  if (!inWorldBounds(q, r)) return "water";
  if (hexDist(q, r, 0, 0) > 3 && hash32(q, r) % 37 === 0) return "water";
  const m = hash32(q, r) % 20;
  if (m < 3) return "wheat";
  if (m < 5) return "gold_vein";
  if (m < 8) return "forest";
  return "grass";
}

export function parseTileKey(key: string): [number, number] | null {
  if (!/^-?\d+_-?\d+$/.test(key)) return null;
  const [qStr, rStr] = key.split("_");
  const q = Number(qStr);
  const r = Number(rStr);
  if (!Number.isSafeInteger(q) || !Number.isSafeInteger(r)) return null;
  return [q, r];
}

export function parseCoordsFromBody(body: Record<string, unknown>): { q: number; r: number; key: string } | null {
  if (body.q !== undefined && body.r !== undefined) {
    const q = Number(body.q);
    const r = Number(body.r);
    if (Number.isSafeInteger(q) && Number.isSafeInteger(r)) {
      return { q, r, key: `${q}_${r}` };
    }
    return null;
  }
  if (typeof body.tile_key === "string") {
    const parsed = parseTileKey(body.tile_key.trim());
    if (parsed) {
      return { q: parsed[0], r: parsed[1], key: `${parsed[0]}_${parsed[1]}` };
    }
  }
  return null;
}

export function pickBannerColor(accountId: string): string {
  let h = 0;
  for (let i = 0; i < accountId.length; i++) {
    h = (Math.imul(h, 31) + accountId.charCodeAt(i)) | 0;
  }
  return BANNER_PALETTE[(h >>> 0) % BANNER_PALETTE.length];
}

export function applyTileCompletion(tile: TileData): TileData {
  const next: TileData = { ...tile };
  if (next.pending_type) {
    next.type = next.pending_type;
    next.lv = next.pending_lv ?? next.lv ?? 1;
  } else if (next.pending_lv !== undefined) {
    next.lv = next.pending_lv;
  }
  delete next.busy_until;
  delete next.pending_type;
  delete next.pending_lv;
  delete next.busy_action;
  return next;
}

export const CAPITAL_POP = [0, 25, 80, 220, 520, 1200];
export const CAPITAL_CAP = [0, 400, 1400, 4000, 10000, 25000];
export const CAPITAL_RATE = [0, 12, 42, 120, 280, 650];
export const HOUSE_POP = [0, 20, 65, 170, 380, 850];
export const FARM_NORMAL = [0, 25, 85, 220, 520, 1200];
export const FARM_WHEAT = [0, 35, 120, 310, 740, 1700];
export const MINE_NORMAL = [0, 22, 75, 200, 480, 1100];
export const MINE_GOLD = [0, 32, 110, 290, 700, 1600];
export const BARRACKS_BONUS = [0, 4, 12, 30, 68, 150];

export function computeKingdomStats(kingdom: KingdomRow) {
  const tiles = (kingdom.tiles || {}) as Record<string, TileData>;
  const tileCount = Object.keys(tiles).length;
  let capitalLv = 1;
  let popCap = 20;
  let foodCap = 400 + tileCount * 40;
  let goldCap = 400 + tileCount * 40;
  let foodRate = 0;
  let goldRate = 0;
  const soldierRate = 0;
  let barracksCount = 0;
  let barracksLvSum = 0;
  let barracksBonusSum = 0;

  for (const [key, tile] of Object.entries(tiles)) {
    if (!tile || typeof tile !== "object") continue;
    if (tile.type === "expanding") continue;
    const lv = Math.max(1, Math.min(5, Math.floor(Number(tile.lv || 1))));
    if (tile.type === "capital") {
      capitalLv = Math.max(1, lv);
      popCap += CAPITAL_POP[lv];
      foodCap += CAPITAL_CAP[lv];
      goldCap += CAPITAL_CAP[lv];
      foodRate += CAPITAL_RATE[lv];
      goldRate += CAPITAL_RATE[lv];
    } else if (tile.type === "house") {
      popCap += HOUSE_POP[lv];
    } else if (tile.type === "farm") {
      const coords = parseTileKey(key);
      const terrain = coords ? getTerrain(coords[0], coords[1]) : "grass";
      foodRate += terrain === "wheat" ? FARM_WHEAT[lv] : FARM_NORMAL[lv];
    } else if (tile.type === "mine") {
      const coords = parseTileKey(key);
      const terrain = coords ? getTerrain(coords[0], coords[1]) : "grass";
      goldRate += terrain === "gold_vein" ? MINE_GOLD[lv] : MINE_NORMAL[lv];
    } else if (tile.type === "barracks") {
      barracksCount += 1;
      barracksLvSum += lv;
      barracksBonusSum += BARRACKS_BONUS[lv];
    }
  }

  const quizSoldiersPerCorrect = 3 + barracksBonusSum;

  return {
    capitalLv,
    popCap,
    foodCap,
    goldCap,
    foodRate,
    goldRate,
    soldierRate,
    barracksCount,
    barracksLvSum,
    quizSoldiersPerCorrect,
    tileCount,
  };
}

export function syncKingdomResources(
  kingdom: KingdomRow,
  nowMs: number,
  forceAdvance = false,
): { kingdom: KingdomRow; dirty: boolean; stats: ReturnType<typeof computeKingdomStats> } {
  const origTiles = (kingdom.tiles || {}) as Record<string, TileData>;
  let tiles = origTiles;
  let tilesChanged = false;

  for (const [key, tile] of Object.entries(origTiles)) {
    if (!tile || typeof tile !== "object" || !tile.busy_until) continue;
    const endMs = Date.parse(tile.busy_until);
    if (!Number.isFinite(endMs) || endMs <= nowMs) {
      if (!tilesChanged) {
        tiles = { ...origTiles };
        tilesChanged = true;
      }
      tiles[key] = applyTileCompletion(tile);
    }
  }

  const kingdomWithTiles: KingdomRow = tilesChanged ? { ...kingdom, tiles } : kingdom;
  const stats = computeKingdomStats(kingdomWithTiles);
  const lastSyncMs = Date.parse(kingdom.last_sync_at || "");
  const elapsedMs = Number.isFinite(lastSyncMs) ? Math.max(0, nowMs - lastSyncMs) : 0;
  const elapsedHours = Math.min(24, elapsedMs / 3600000);

  let food = Math.max(0, Math.floor(Number(kingdom.food || 0)));
  let gold = Math.max(0, Math.floor(Number(kingdom.gold || 0)));
  const soldiers = Math.max(0, Math.floor(Number(kingdom.soldiers || 0)));

  const foodGain = Math.floor(stats.foodRate * elapsedHours);
  const goldGain = Math.floor(stats.goldRate * elapsedHours);

  if (foodGain > 0) {
    food = Math.min(Math.max(food, stats.foodCap), food + foodGain);
  }
  if (goldGain > 0) {
    gold = Math.min(Math.max(gold, stats.goldCap), gold + goldGain);
  }

  const shouldAdvance = elapsedMs >= 60000 || forceAdvance;
  const nextSyncAt = shouldAdvance ? new Date(nowMs).toISOString() : kingdom.last_sync_at;
  const dirty =
    shouldAdvance ||
    tilesChanged ||
    food !== kingdom.food ||
    gold !== kingdom.gold ||
    soldiers !== kingdom.soldiers;

  return {
    kingdom: {
      ...kingdomWithTiles,
      food,
      gold,
      soldiers,
      last_sync_at: nextSyncAt,
    },
    dirty,
    stats,
  };
}

export function formatKingdomResponse(k: KingdomRow) {
  const stats = computeKingdomStats(k);
  const daily = normalizeDaily(k);
  return {
    account_id: k.account_id,
    name: k.name,
    banner_color: k.banner_color,
    capital_q: k.capital_q,
    capital_r: k.capital_r,
    food: k.food,
    gold: k.gold,
    soldiers: k.soldiers,
    trophies: k.trophies,
    streak: k.streak,
    tiles: k.tiles || {},
    last_sync_at: k.last_sync_at,
    shield_until: k.shield_until,
    title: String(k.title || ""),
    owned_skins: Array.isArray(k.owned_skins) ? k.owned_skins.map(String) : [],
    equipped_capital_skin: String(k.equipped_capital_skin || ""),
    daily_date: daily.daily_date,
    daily_progress: daily.daily_progress,
    updated_at: k.updated_at,
    tile_count: stats.tileCount,
    pop_cap: stats.popCap,
    food_cap: stats.foodCap,
    gold_cap: stats.goldCap,
    food_rate: stats.foodRate,
    gold_rate: stats.goldRate,
    soldier_rate: stats.soldierRate,
    barracks_count: stats.barracksCount,
    barracks_lv_sum: stats.barracksLvSum,
    quiz_soldiers_per_correct: stats.quizSoldiersPerCorrect,
  };
}

export function getSpiralCoords(maxRadius: number): Array<[number, number]> {
  const result: Array<[number, number]> = [[0, 0]];
  for (let rad = 1; rad <= maxRadius; rad++) {
    let q = 0;
    let r = -rad;
    for (let dir = 0; dir < 6; dir++) {
      const [dq, dr] = HEX_DIRS[dir];
      for (let step = 0; step < rad; step++) {
        result.push([q, r]);
        q += dq;
        r += dr;
      }
    }
  }
  return result;
}


export async function ensureKingdom(session: SessionInfo): Promise<KingdomRow> {
  const nowMs = Date.now();
  const { data: existing, error: kErr } = await db
    .from("kingdoms")
    .select("*")
    .eq("account_id", session.account_id)
    .maybeSingle();

  if (kErr) throw kErr;

  if (existing) {
    const synced = syncKingdomResources(existing as KingdomRow, nowMs, false);
    const daily = normalizeDaily(synced.kingdom);
    if (synced.dirty || daily.changed) {
      const nowIso = new Date(nowMs).toISOString();
      const { data: updated, error: uErr } = await db
        .from("kingdoms")
        .update({
          food: synced.kingdom.food,
          gold: synced.kingdom.gold,
          soldiers: synced.kingdom.soldiers,
          tiles: synced.kingdom.tiles,
          last_sync_at: synced.kingdom.last_sync_at,
          daily_date: daily.daily_date,
          daily_progress: daily.daily_progress,
          updated_at: nowIso,
        })
        .eq("account_id", session.account_id)
        .select("*")
        .single();
      if (uErr) throw uErr;
      return updated as KingdomRow;
    }
    return synced.kingdom;
  }

  const { data: allKingdoms, error: allErr } = await db
    .from("kingdoms")
    .select("capital_q, capital_r, tiles");
  if (allErr) throw allErr;

  const occupied = new Set<string>();
  const capitals: Array<{ q: number; r: number }> = [];
  for (const row of allKingdoms || []) {
    capitals.push({ q: Number(row.capital_q), r: Number(row.capital_r) });
    const tilesObj = (row.tiles || {}) as Record<string, unknown>;
    for (const key of Object.keys(tilesObj)) {
      occupied.add(key);
    }
  }

  const spiral = getSpiralCoords(72);
  let spawn: [number, number] | null = null;

  for (const minCapDist of [8, 5, 3, 0]) {
    for (const [cq, cr] of spiral) {
      if (getTerrain(cq, cr) === "water") continue;
      if (occupied.has(`${cq}_${cr}`)) continue;

      let ok = true;
      for (const [dq, dr] of HEX_DIRS) {
        const nq = cq + dq;
        const nr = cr + dr;
        if (getTerrain(nq, nr) === "water" || occupied.has(`${nq}_${nr}`)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;

      if (minCapDist > 0) {
        for (const cap of capitals) {
          if (hexDist(cq, cr, cap.q, cap.r) < minCapDist) {
            ok = false;
            break;
          }
        }
      }
      if (ok) {
        spawn = [cq, cr];
        break;
      }
    }
    if (spawn) break;
  }

  if (!spawn) {
    throw new Error("無法在世界地圖上找到合適的開國座標");
  }

  const [cq, cr] = spawn;
  const starterTiles: Record<string, TileData> = {
    [`${cq}_${cr}`]: { type: "capital", lv: 1 },
  };
  for (let i = 0; i < HEX_DIRS.length; i++) {
    const [dq, dr] = HEX_DIRS[i];
    starterTiles[`${cq + dq}_${cr + dr}`] = {
      type: STARTER_NEIGHBOR_TYPES[i],
      lv: 1,
    };
  }

  const baseName = `${session.display_name || session.username}的王國`.slice(0, 30);
  const nowIso = new Date(nowMs).toISOString();

  const { data: created, error: insErr } = await db
    .from("kingdoms")
    .insert({
      account_id: session.account_id,
      name: baseName,
      banner_color: pickBannerColor(session.account_id),
      capital_q: cq,
      capital_r: cr,
      food: 200,
      gold: 280,
      soldiers: 15,
      trophies: 0,
      streak: 0,
      tiles: starterTiles,
      last_sync_at: nowIso,
      shield_until: null,
      title: "",
      unlocked_titles: [],
      daily_date: getTodayTW(),
      daily_progress: { quiz: 0, expand: 0, build_upg: 0, claimed: [] },
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (insErr) {
    if (insErr.code === "23505") {
      const { data: retry, error: retryErr } = await db
        .from("kingdoms")
        .select("*")
        .eq("account_id", session.account_id)
        .single();
      if (retryErr) throw retryErr;
      return retry as KingdomRow;
    }
    throw insErr;
  }

  return created as KingdomRow;
}


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  db,
  corsHeaders,
  response,
  normalizeDaily,
  findSession,
  type TileType,
  type TileData,
  type DailyProgress,
  type KingdomRow,
} from "./core.ts";
import {
  HEX_DIRS,
  type ResourceCost,
  BUILD_COSTS,
  CAPITAL_UPGRADE_COSTS,
  EXPAND_TIME_SEC,
  BUILD_TIME_SEC,
  UPGRADE_TIME_SEC,
  CAPITAL_UPGRADE_TIME_SEC,
  QUIZ_SPEEDUP_SEC,
  hexDist,
  inWorldBounds,
  getTerrain,
  parseTileKey,
  parseCoordsFromBody,
  applyTileCompletion,
  syncKingdomResources,
  formatKingdomResponse,
  ensureKingdom,
} from "./kingdom.ts";

// ============================================================
// 六角王國 HEX REALM — game-world Edge Function
// 負責：領地同步、建築建造/升級/拆除、擴張、答題加速、徵兵、內政答題、世界地圖、攻城結算、戰報
// ============================================================

async function syncKingdom(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  const kingdom = await ensureKingdom(session);
  return response({ ok: true, kingdom: formatKingdomResponse(kingdom) });
}

async function renameKingdom(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const kingdom = await ensureKingdom(session);
  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 24) {
    return response({ error: "王國名稱需為 2～24 個字元" }, 400);
  }

  const patch: Record<string, unknown> = {
    name,
    updated_at: new Date().toISOString(),
  };
  if (typeof body.banner_color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.banner_color)) {
    patch.banner_color = body.banner_color;
  }

  const { data: updated, error } = await db
    .from("kingdoms")
    .update(patch)
    .eq("account_id", kingdom.account_id)
    .select("*")
    .single();
  if (error) throw error;

  return response({ ok: true, kingdom: formatKingdomResponse(updated as KingdomRow) });
}

async function buildFacility(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const coords = parseCoordsFromBody(body);
  if (!coords) return response({ error: "無效的領地座標" }, 400);

  const buildingType = String(body.type ?? body.building ?? "").trim() as TileType;
  const cost = BUILD_COSTS[buildingType];
  if (!cost) {
    return response({ error: "無效的建築類型（支援 house / farm / mine / barracks / wall / tower）" }, 400);
  }

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  const tiles = { ...(kingdom.tiles || {}) };
  const tile = tiles[coords.key];

  if (!tile) return response({ error: "只能於自己擁有的領地上建造建築" }, 403);
  if (tile.busy_until && Date.parse(tile.busy_until) > nowMs) {
    return response({ error: "此地塊正在施工中，請等待或答題加速" }, 409);
  }
  if (tile.type !== "empty" || tile.lv > 0) {
    return response({ error: "此領地已有建築，請先拆除或直接升級" }, 409);
  }
  if (kingdom.gold < cost.gold || kingdom.food < cost.food) {
    return response(
      { error: `資源不足！建造需要 ${cost.gold} 金幣、${cost.food} 糧食` },
      400,
    );
  }

  tiles[coords.key] = {
    type: "empty",
    lv: 0,
    pending_type: buildingType,
    pending_lv: 1,
    busy_action: "build",
    busy_until: new Date(nowMs + BUILD_TIME_SEC * 1000).toISOString(),
  };
  const nowIso = new Date(nowMs).toISOString();
  const daily = normalizeDaily(kingdom);
  const nextDailyProgress: DailyProgress = {
    ...daily.daily_progress,
    build_upg: daily.daily_progress.build_upg + 1,
  };

  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      gold: kingdom.gold - cost.gold,
      food: kingdom.food - cost.food,
      soldiers: kingdom.soldiers,
      tiles,
      daily_date: daily.daily_date,
      daily_progress: nextDailyProgress,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  return response({ ok: true, kingdom: formatKingdomResponse(updated as KingdomRow) });
}

async function upgradeFacility(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const coords = parseCoordsFromBody(body);
  if (!coords) return response({ error: "無效的領地座標" }, 400);

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  const tiles = { ...(kingdom.tiles || {}) };
  const tile = tiles[coords.key];

  if (!tile) return response({ error: "找不到該領地" }, 404);
  if (tile.busy_until && Date.parse(tile.busy_until) > nowMs) {
    return response({ error: "此地塊正在施工中，請等待或答題加速" }, 409);
  }
  if (tile.type === "empty" || tile.type === "expanding" || tile.lv < 1) {
    return response({ error: "此領地尚未建造建築" }, 400);
  }
  if (tile.lv >= 5) {
    return response({ error: "此建築已達最高等級（Lv.5）" }, 409);
  }

  const nextLv = tile.lv + 1;
  let cost: ResourceCost;
  if (tile.type === "capital") {
    cost = CAPITAL_UPGRADE_COSTS[nextLv];
  } else {
    const base = BUILD_COSTS[tile.type];
    if (!base) return response({ error: "此建築無法升級" }, 400);
    const multMap: Record<number, number> = { 2: 2.8, 3: 6.5, 4: 16, 5: 38 };
    const mult = multMap[nextLv] ?? 38;
    cost = {
      gold: Math.round(base.gold * mult),
      food: Math.round(base.food * mult),
    };
  }

  if (kingdom.gold < cost.gold || kingdom.food < cost.food) {
    return response(
      { error: `資源不足！升級至 Lv.${nextLv} 需要 ${cost.gold} 金幣、${cost.food} 糧食` },
      400,
    );
  }

  const durSec = tile.type === "capital"
    ? (CAPITAL_UPGRADE_TIME_SEC[nextLv] ?? 600)
    : (UPGRADE_TIME_SEC[nextLv] ?? 360);
  tiles[coords.key] = {
    type: tile.type,
    lv: tile.lv,
    pending_lv: nextLv,
    busy_action: "upgrade",
    busy_until: new Date(nowMs + durSec * 1000).toISOString(),
  };
  const nowIso = new Date(nowMs).toISOString();
  const daily = normalizeDaily(kingdom);
  const nextDailyProgress: DailyProgress = {
    ...daily.daily_progress,
    build_upg: daily.daily_progress.build_upg + 1,
  };

  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      gold: kingdom.gold - cost.gold,
      food: kingdom.food - cost.food,
      soldiers: kingdom.soldiers,
      tiles,
      daily_date: daily.daily_date,
      daily_progress: nextDailyProgress,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  return response({ ok: true, kingdom: formatKingdomResponse(updated as KingdomRow) });
}

async function demolishFacility(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const coords = parseCoordsFromBody(body);
  if (!coords) return response({ error: "無效的領地座標" }, 400);

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  const tiles = { ...(kingdom.tiles || {}) };
  const tile = tiles[coords.key];

  if (!tile) return response({ error: "找不到該領地" }, 404);
  if (tile.type === "capital") {
    return response({ error: "無法拆除王國主城" }, 400);
  }
  if (tile.type === "expanding") {
    return response({ error: "開墾中的領地無法拆除" }, 400);
  }
  const isBuildingInProgress = tile.type === "empty" && Boolean(tile.busy_until);
  if (!isBuildingInProgress && (tile.type === "empty" || tile.lv < 1)) {
    return response({ error: "此領地目前沒有建築" }, 400);
  }

  const costKey = isBuildingInProgress ? (tile.pending_type || "") : tile.type;
  const base = BUILD_COSTS[costKey] || { gold: 0, food: 0 };
  const refundGold = Math.floor(base.gold * 0.5);
  const refundFood = Math.floor(base.food * 0.5);

  tiles[coords.key] = { type: "empty", lv: 0 };
  const nowIso = new Date(nowMs).toISOString();

  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      gold: kingdom.gold + refundGold,
      food: kingdom.food + refundFood,
      soldiers: kingdom.soldiers,
      tiles,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  return response({
    ok: true,
    refund: { gold: refundGold, food: refundFood },
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
}

async function expandTile(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const coords = parseCoordsFromBody(body);
  if (!coords) return response({ error: "無效的座標" }, 400);

  const { q, r, key } = coords;
  if (!inWorldBounds(q, r)) {
    return response({ error: "座標超出世界疆界" }, 400);
  }
  if (getTerrain(q, r) === "water") {
    return response({ error: "水域無法開墾為王國領地" }, 400);
  }

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  const myTiles = { ...(kingdom.tiles || {}) };

  if (myTiles[key]) {
    return response({ error: "此座標已經是你的領地" }, 409);
  }

  let adjacent = false;
  for (const [dq, dr] of HEX_DIRS) {
    if (myTiles[`${q + dq}_${r + dr}`]) {
      adjacent = true;
      break;
    }
  }
  if (!adjacent) {
    return response({ error: "只能擴張與自己王國相鄰的空地" }, 400);
  }

  const { data: allKingdoms, error: allErr } = await db
    .from("kingdoms")
    .select("account_id, tiles");
  if (allErr) throw allErr;

  for (const row of allKingdoms || []) {
    const tObj = (row.tiles || {}) as Record<string, unknown>;
    if (tObj[key]) {
      return response({ error: "此領地已被其他王國佔領" }, 409);
    }
  }

  const n = Object.keys(myTiles).length;
  const baseGold = 50 + Math.max(0, n - 7) * 15;
  const baseFood = 30 + Math.max(0, n - 7) * 10;
  const discount = body.quiz_discount === true;
  const goldCost = discount ? Math.floor(baseGold * 0.5) : baseGold;
  const foodCost = discount ? Math.floor(baseFood * 0.5) : baseFood;

  if (kingdom.gold < goldCost || kingdom.food < foodCost) {
    return response(
      { error: `資源不足！擴張需要 ${goldCost} 金幣、${foodCost} 糧食` },
      400,
    );
  }

  myTiles[key] = {
    type: "expanding",
    lv: 0,
    pending_type: "empty",
    pending_lv: 0,
    busy_action: "expand",
    busy_until: new Date(nowMs + EXPAND_TIME_SEC * 1000).toISOString(),
  };
  const nowIso = new Date(nowMs).toISOString();
  const daily = normalizeDaily(kingdom);
  const nextDailyProgress: DailyProgress = {
    ...daily.daily_progress,
    expand: daily.daily_progress.expand + 1,
  };

  const { data: updated, error: uErr } = await db
    .from("kingdoms")
    .update({
      gold: kingdom.gold - goldCost,
      food: kingdom.food - foodCost,
      soldiers: kingdom.soldiers,
      tiles: myTiles,
      daily_date: daily.daily_date,
      daily_progress: nextDailyProgress,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (uErr) throw uErr;
  return response({
    ok: true,
    cost: { gold: goldCost, food: foodCost },
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
}

async function speedupTile(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const coords = parseCoordsFromBody(body);
  if (!coords) return response({ error: "無效的領地座標" }, 400);

  const rawCorrect = Math.floor(Number(body.correct_count ?? 1));
  const correct = Number.isFinite(rawCorrect) ? Math.min(5, Math.max(1, rawCorrect)) : 1;

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  const tiles = { ...(kingdom.tiles || {}) };
  const tile = tiles[coords.key];

  if (!tile || !tile.busy_until) {
    return response({
      ok: true,
      completed: true,
      remaining_sec: 0,
      kingdom: formatKingdomResponse(kingdom),
    });
  }

  const currentEndMs = Date.parse(tile.busy_until);
  const newEndMs =
    (Number.isFinite(currentEndMs) ? currentEndMs : nowMs) -
    correct * QUIZ_SPEEDUP_SEC * 1000;

  let completed = false;
  if (newEndMs <= nowMs) {
    tiles[coords.key] = applyTileCompletion(tile);
    completed = true;
  } else {
    tiles[coords.key] = {
      ...tile,
      busy_until: new Date(newEndMs).toISOString(),
    };
    completed = false;
  }

  const nowIso = new Date(nowMs).toISOString();
  const nextStreak = kingdom.streak + correct;
  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      tiles,
      streak: nextStreak,
      food: kingdom.food,
      gold: kingdom.gold,
      soldiers: kingdom.soldiers,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  return response({
    ok: true,
    completed,
    remaining_sec: Math.max(0, Math.ceil((newEndMs - nowMs) / 1000)),
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
}

async function recruitSoldiers(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const reqCount = Math.floor(Number(body.count ?? 0));
  if (!Number.isFinite(reqCount) || reqCount < 1 || reqCount > 50) {
    return response({ error: "單次徵兵數量需為 1～50 名" }, 400);
  }

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom, stats } = syncKingdomResources(rawKingdom, nowMs, true);

  if (stats.barracksCount < 1) {
    return response({ error: "需要先建造至少 1 座兵營才能徵兵" }, 400);
  }

  const room = Math.max(0, stats.popCap - kingdom.soldiers);
  if (room <= 0) {
    return response({ error: `兵力已達人口上限（${stats.popCap}），請建造或升級民房` }, 400);
  }

  const count = Math.min(reqCount, room);
  const foodCost = count * 12;
  const goldCost = count * 8;

  if (kingdom.food < foodCost || kingdom.gold < goldCost) {
    return response(
      { error: `資源不足！徵召 ${count} 名士兵需要 ${foodCost} 糧食、${goldCost} 金幣` },
      400,
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      food: kingdom.food - foodCost,
      gold: kingdom.gold - goldCost,
      soldiers: kingdom.soldiers + count,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  return response({
    ok: true,
    recruited: count,
    cost: { food: foodCost, gold: goldCost },
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
}

async function quizReward(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const rawCorrect = Math.floor(Number(body.correct_count ?? 0));
  if (!Number.isFinite(rawCorrect) || rawCorrect < 1 || rawCorrect > 10) {
    return response({ error: "答對題數無效" }, 400);
  }
  const correct = Math.min(5, Math.max(1, rawCorrect));

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom, stats } = syncKingdomResources(rawKingdom, nowMs, true);

  const soldiersPerCorrect = stats.quizSoldiersPerCorrect;
  const wantSoldiers = correct * soldiersPerCorrect;
  const room = Math.max(0, stats.popCap - kingdom.soldiers);
  const actualSoldiersAdded = Math.min(wantSoldiers, room);
  const overflow = wantSoldiers - actualSoldiersAdded;

  const rawFoodGain = correct * 45 + overflow * 15;
  const nextFood = Math.min(Math.max(kingdom.food, stats.foodCap), kingdom.food + rawFoodGain);
  const actualFoodAdded = nextFood - kingdom.food;

  const rawGoldGain = correct * 40;
  const nextGold = Math.min(Math.max(kingdom.gold, stats.goldCap), kingdom.gold + rawGoldGain);
  const actualGoldAdded = nextGold - kingdom.gold;

  const nowIso = new Date(nowMs).toISOString();
  const nextStreak = kingdom.streak + correct;
  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      soldiers: kingdom.soldiers + actualSoldiersAdded,
      food: nextFood,
      gold: nextGold,
      streak: nextStreak,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();

  if (error) throw error;
  const updatedKingdom = formatKingdomResponse(updated as KingdomRow);
  return response({
    ok: true,
    kingdom: updatedKingdom,
    gained: {
      soldiers: actualSoldiersAdded,
      food: actualFoodAdded,
      gold: actualGoldAdded,
      soldiers_per_correct: soldiersPerCorrect,
    },
    reward: {
      soldiers: actualSoldiersAdded,
      food: actualFoodAdded,
      gold: actualGoldAdded,
      overflow_soldiers: overflow,
      soldiers_per_correct: soldiersPerCorrect,
    },
  });
}

async function getWorldKingdoms(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const [
    { data: kingdoms, error: kErr },
    { data: accounts, error: aErr },
    { data: activePacts, error: pErr },
    { data: guildMembers, error: gmErr },
  ] = await Promise.all([
    db.from("kingdoms").select("*"),
    db
      .from("game_accounts")
      .select("id, username, display_name, class_name, is_active"),
    db
      .from("guild_proposals")
      .select("guild_id, expires_at")
      .eq("kind", "defense_pact")
      .eq("status", "active"),
    db.from("custom_guild_members").select("guild_id, account_id"),
  ]);

  if (kErr) throw kErr;
  if (aErr) throw aErr;
  if (pErr) throw pErr;
  if (gmErr) throw gmErr;

  const accMap = new Map<string, Record<string, unknown>>();
  for (const a of accounts || []) accMap.set(a.id, a);

  const nowMs = Date.now();
  const activePactGuildIds = new Set<string>();
  for (const p of activePacts || []) {
    if (p.expires_at && Date.parse(String(p.expires_at)) < nowMs) continue;
    activePactGuildIds.add(p.guild_id);
  }

  const accountPactGuilds = new Map<string, string[]>();
  const pactGuildMembers = new Map<string, string[]>();
  for (const gm of guildMembers || []) {
    if (!activePactGuildIds.has(gm.guild_id)) continue;
    const gArr = accountPactGuilds.get(gm.account_id) || [];
    gArr.push(gm.guild_id);
    accountPactGuilds.set(gm.account_id, gArr);

    const mArr = pactGuildMembers.get(gm.guild_id) || [];
    mArr.push(gm.account_id);
    pactGuildMembers.set(gm.guild_id, mArr);
  }

  const syncedByAccount = new Map<
    string,
    ReturnType<typeof formatKingdomResponse> & {
      username: string;
      display_name: string;
      class_name: string;
    }
  >();

  for (const row of kingdoms || []) {
    const acc = accMap.get(row.account_id);
    if (!acc || acc.is_active === false) continue;
    const synced = syncKingdomResources(row as KingdomRow, nowMs, false);
    const formatted = formatKingdomResponse(synced.kingdom);
    syncedByAccount.set(row.account_id, {
      ...formatted,
      username: String(acc.username || ""),
      display_name: String(acc.display_name || acc.username || ""),
      class_name: String(acc.class_name || ""),
    });
  }

  const list = [];
  for (const [accId, item] of syncedByAccount.entries()) {
    const pactGuilds = accountPactGuilds.get(accId) || [];
    const allyIds = new Set<string>();
    for (const gid of pactGuilds) {
      for (const mid of pactGuildMembers.get(gid) || []) {
        if (mid !== accId) allyIds.add(mid);
      }
    }

    let allyDefenseBonus = 0;
    const allyDefenders: Array<{ id: string; name: string; soldiers: number }> = [];
    for (const allyId of allyIds) {
      const allyKingdom = syncedByAccount.get(allyId);
      if (!allyKingdom) continue;
      const contrib = Math.max(0, Math.floor((allyKingdom.soldiers || 0) * 0.35));
      allyDefenseBonus += contrib;
      if (contrib > 0) {
        allyDefenders.push({
          id: allyId,
          name: allyKingdom.name || allyKingdom.display_name || "盟友王國",
          soldiers: contrib,
        });
      }
    }
    allyDefenders.sort((a, b) => b.soldiers - a.soldiers);

    list.push({
      ...item,
      ally_defense_bonus: allyDefenseBonus,
      ally_defenders: allyDefenders.slice(0, 5),
    });
  }

  list.sort((a, b) => b.trophies - a.trophies || b.tile_count - a.tile_count);
  return response({ ok: true, kingdoms: list });
}

async function finishSiege(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const defenderId = String(body.defender_id ?? "").trim();
  const result = String(body.result ?? "").trim();

  if (!defenderId) return response({ error: "缺少目標王國 ID" }, 400);
  if (defenderId === session.account_id) {
    return response({ error: "無法攻打自己的王國" }, 400);
  }
  if (!["victory", "partial", "defeat"].includes(result)) {
    return response({ error: "無效的戰役結果" }, 400);
  }

  const [{ data: myGuilds, error: mgErr }, { data: defGuilds, error: dgErr }] =
    await Promise.all([
      db.from("custom_guild_members").select("guild_id").eq("account_id", session.account_id),
      db.from("custom_guild_members").select("guild_id").eq("account_id", defenderId),
    ]);
  if (mgErr) throw mgErr;
  if (dgErr) throw dgErr;

  const myGuildSet = new Set((myGuilds || []).map((g) => g.guild_id));
  const isAlly = (defGuilds || []).some((g) => myGuildSet.has(g.guild_id));
  if (isAlly) {
    return response({ error: "無法攻打同公會的盟友王國" }, 409);
  }

  const [attackerRaw, { data: defenderRow, error: defErr }] = await Promise.all([
    ensureKingdom(session),
    db.from("kingdoms").select("*").eq("account_id", defenderId).maybeSingle(),
  ]);
  if (defErr) throw defErr;
  if (!defenderRow) return response({ error: "找不到目標王國" }, 404);

  const nowMs = Date.now();
  const defenderRaw = defenderRow as KingdomRow;

  if (defenderRaw.shield_until && Date.parse(defenderRaw.shield_until) > nowMs) {
    return response({ error: "目標王國目前處於護盾保護中，暫時無法攻打" }, 409);
  }

  const coalitionId = String(body.coalition_id ?? "").trim();
  let completedCoalitionId: string | null = null;
  let coalitionBonusSoldiers = 0;
  if (coalitionId) {
    const { data: coalitionRow, error: coalErr } = await db
      .from("guild_proposals")
      .select("id, guild_id, kind, target_account_id, status, contributions, expires_at")
      .eq("id", coalitionId)
      .maybeSingle();
    if (coalErr) throw coalErr;
    if (
      coalitionRow &&
      coalitionRow.kind === "coalition_war" &&
      coalitionRow.status === "active" &&
      coalitionRow.target_account_id === defenderId &&
      myGuildSet.has(coalitionRow.guild_id) &&
      (!coalitionRow.expires_at || Date.parse(String(coalitionRow.expires_at)) >= nowMs)
    ) {
      completedCoalitionId = coalitionRow.id;
      const contribObj =
        coalitionRow.contributions && typeof coalitionRow.contributions === "object"
          ? (coalitionRow.contributions as Record<string, unknown>)
          : {};
      for (const [accId, val] of Object.entries(contribObj)) {
        if (accId !== session.account_id) {
          coalitionBonusSoldiers += Math.max(0, Math.floor(Number(val) || 0));
        }
      }
    }
  }

  const { kingdom: attacker, stats: attackerStats } = syncKingdomResources(attackerRaw, nowMs, true);
  const { kingdom: defender } = syncKingdomResources(defenderRaw, nowMs, true);

  const defTilesObj = (defender.tiles || {}) as Record<string, TileData>;
  const defenderTileCount = Object.keys(defTilesObj).length;
  const rawBrokenKeys = Array.isArray(body.broken_keys)
    ? body.broken_keys.filter((k): k is string => typeof k === "string")
    : [];
  const validBroken = Array.from(new Set(rawBrokenKeys)).filter((k) =>
    Object.prototype.hasOwnProperty.call(defTilesObj, k),
  );

  const soldiersSent = Math.max(
    0,
    Math.min(attacker.soldiers + coalitionBonusSoldiers, Math.floor(Number(body.soldiers_sent ?? 0))),
  );
  const soldiersLost = Math.max(
    0,
    Math.min(attacker.soldiers, Math.floor(Number(body.soldiers_lost ?? 0))),
  );
  const buildingsBroken = Math.max(
    0,
    Math.min(defenderTileCount, Math.floor(Number(body.buildings_broken ?? 0))),
  );
  const quizCorrect = Math.max(
    0,
    Math.min(20, Math.floor(Number(body.quiz_correct ?? 0))),
  );

  const nowIso = new Date(nowMs).toISOString();

  if (completedCoalitionId) {
    const { error: compErr } = await db
      .from("guild_proposals")
      .update({ status: "completed", updated_at: nowIso })
      .eq("id", completedCoalitionId);
    if (compErr) throw compErr;
  }

  const nextAttTiles: Record<string, TileData> = {};
  for (const [k, v] of Object.entries((attacker.tiles || {}) as Record<string, TileData>)) {
    nextAttTiles[k] = v ? { ...v } : { type: "empty", lv: 0 };
  }

  if (result === "victory") {
    const defKeys = Object.keys(defTilesObj).sort((a, b) => {
      const pa = parseTileKey(a);
      const pb = parseTileKey(b);
      const da = pa ? hexDist(pa[0], pa[1], defender.capital_q, defender.capital_r) : Number.MAX_SAFE_INTEGER;
      const dbDist = pb ? hexDist(pb[0], pb[1], defender.capital_q, defender.capital_r) : Number.MAX_SAFE_INTEGER;
      return da - dbDist;
    });
    const annexLimit = Math.min(6, Math.max(3, Math.ceil(defKeys.length * 0.5)));
    const annexedKeys: string[] = [];
    for (const k of defKeys) {
      if (annexedKeys.length >= annexLimit) break;
      if (!Object.prototype.hasOwnProperty.call(nextAttTiles, k)) {
        nextAttTiles[k] = { type: "empty", lv: 0 };
        annexedKeys.push(k);
      }
    }

    const finalLootFood = Math.min(
      800,
      Math.max(150, Math.floor(defender.food * 0.65) + 150 + validBroken.length * 25),
    );
    const finalLootGold = Math.min(
      800,
      Math.max(200, Math.floor(defender.gold * 0.65) + 200 + validBroken.length * 25),
    );
    const trophiesDelta = 50;
    const attackerNextTrophies = Math.max(0, attacker.trophies + trophiesDelta);
    const attackerNextStreak = attacker.streak + quizCorrect;
    const demolishedCount = defKeys.length;

    const [
      { data: updatedAttacker, error: updAtkErr },
      { error: delDefErr },
      { data: battleLog, error: logErr },
    ] = await Promise.all([
      db
        .from("kingdoms")
        .update({
          tiles: nextAttTiles,
          soldiers: Math.max(0, attacker.soldiers - soldiersLost),
          food: Math.min(Math.max(attacker.food, attackerStats.foodCap), attacker.food + finalLootFood),
          gold: Math.min(Math.max(attacker.gold, attackerStats.goldCap), attacker.gold + finalLootGold),
          trophies: attackerNextTrophies,
          streak: attackerNextStreak,
          last_sync_at: nowIso,
          updated_at: nowIso,
        })
        .eq("account_id", session.account_id)
        .select("*")
        .single(),
      db.from("kingdoms").delete().eq("account_id", defenderId),
      db
        .from("battle_logs")
        .insert({
          attacker_id: session.account_id,
          defender_id: defenderId,
          attacker_name: attacker.name || session.display_name,
          defender_name: defender.name || "未知王國",
          result,
          loot_food: finalLootFood,
          loot_gold: finalLootGold,
          trophies_delta: trophiesDelta,
          soldiers_sent: soldiersSent,
          soldiers_lost: soldiersLost,
          buildings_broken: demolishedCount,
          quiz_correct: quizCorrect,
        })
        .select("*")
        .single(),
    ]);

    if (updAtkErr) throw updAtkErr;
    if (delDefErr) throw delDefErr;
    if (logErr) throw logErr;

    return response({
      ok: true,
      kingdom: formatKingdomResponse(updatedAttacker as KingdomRow),
      battle_log: battleLog,
      defender_wiped: true,
      demolished_count: defKeys.length,
      annexed_count: annexedKeys.length,
      annexed_keys: annexedKeys,
    });
  }

  const nextDefTiles: Record<string, TileData> = {};
  for (const [k, v] of Object.entries(defTilesObj)) {
    nextDefTiles[k] = v ? { ...v } : { type: "empty", lv: 0 };
  }

  const brokenNonCapital = validBroken.filter(
    (k) => nextDefTiles[k] && nextDefTiles[k].type !== "capital",
  );
  const annexedKeys: string[] = [];
  const annexedSet = new Set<string>();
  for (const k of brokenNonCapital) {
    if (annexedKeys.length >= 3) break;
    if (Object.keys(nextDefTiles).length <= 1) break;
    if (!Object.prototype.hasOwnProperty.call(nextAttTiles, k)) {
      delete nextDefTiles[k];
      nextAttTiles[k] = { type: "empty", lv: 0 };
      annexedKeys.push(k);
      annexedSet.add(k);
    }
  }

  let demolishedCount = 0;
  for (const k of validBroken) {
    if (annexedSet.has(k)) continue;
    const t = nextDefTiles[k];
    if (t && t.type !== "capital" && t.type !== "empty") {
      nextDefTiles[k] = { type: "empty", lv: 0 };
      demolishedCount++;
    }
  }

  const brokenForLoot = Math.max(demolishedCount + annexedKeys.length, buildingsBroken);
  const maxLootFood = Math.min(500, Math.floor(defender.food * 0.25) + brokenForLoot * 35);
  const maxLootGold = Math.min(500, Math.floor(defender.gold * 0.25) + brokenForLoot * 35);
  const finalLootFood = Math.max(0, Math.min(maxLootFood, Math.floor(Number(body.loot_food ?? 0))));
  const finalLootGold = Math.max(0, Math.min(maxLootGold, Math.floor(Number(body.loot_gold ?? 0))));

  const trophiesDelta = result === "partial" ? (annexedKeys.length > 0 ? 15 : 10) : -5;
  const attackerNextTrophies = Math.max(0, attacker.trophies + trophiesDelta);
  const attackerNextStreak = attacker.streak + quizCorrect;
  const shieldUntil = new Date(nowMs + 10 * 60 * 1000).toISOString();
  // 被動防守方防車輪戰保護：戰鬥結束後完整恢復打鬥前的士兵數量，絕不扣損守軍
  const restoredDefenderSoldiers = Math.max(
    Math.floor(Number(defender.soldiers || 0)),
    Math.floor(Number(defenderRaw.soldiers || 0)),
  );

  const [
    { data: updatedAttacker, error: updAtkErr },
    { error: updDefErr },
    { data: battleLog, error: logErr },
  ] = await Promise.all([
    db
      .from("kingdoms")
      .update({
        tiles: nextAttTiles,
        soldiers: Math.max(0, attacker.soldiers - soldiersLost),
        food: Math.min(Math.max(attacker.food, attackerStats.foodCap), attacker.food + finalLootFood),
        gold: Math.min(Math.max(attacker.gold, attackerStats.goldCap), attacker.gold + finalLootGold),
        trophies: attackerNextTrophies,
        streak: attackerNextStreak,
        last_sync_at: nowIso,
        updated_at: nowIso,
      })
      .eq("account_id", session.account_id)
      .select("*")
      .single(),
    db
      .from("kingdoms")
      .update({
        tiles: nextDefTiles,
        food: Math.max(0, defender.food - Math.floor(finalLootFood * 0.5)),
        gold: Math.max(0, defender.gold - Math.floor(finalLootGold * 0.5)),
        soldiers: restoredDefenderSoldiers,
        shield_until: shieldUntil,
        last_sync_at: nowIso,
        updated_at: nowIso,
      })
      .eq("account_id", defenderId),
    db
      .from("battle_logs")
      .insert({
        attacker_id: session.account_id,
        defender_id: defenderId,
        attacker_name: attacker.name || session.display_name,
        defender_name: defender.name || "未知王國",
        result,
        loot_food: finalLootFood,
        loot_gold: finalLootGold,
        trophies_delta: trophiesDelta,
        soldiers_sent: soldiersSent,
        soldiers_lost: soldiersLost,
        buildings_broken: rawBrokenKeys.length > 0 ? demolishedCount + annexedKeys.length : buildingsBroken,
        quiz_correct: quizCorrect,
      })
      .select("*")
      .single(),
  ]);

  if (updAtkErr) throw updAtkErr;
  if (updDefErr) throw updDefErr;
  if (logErr) throw logErr;

  return response({
    ok: true,
    kingdom: formatKingdomResponse(updatedAttacker as KingdomRow),
    battle_log: battleLog,
    defender_wiped: false,
    demolished_count: demolishedCount,
    annexed_count: annexedKeys.length,
    annexed_keys: annexedKeys,
  });
}

async function getBattleLogs(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const { data: logs, error } = await db
    .from("battle_logs")
    .select("*")
    .or(`attacker_id.eq.${session.account_id},defender_id.eq.${session.account_id}`)
    .order("created_at", { ascending: false })
    .limit(30);

  if (error) throw error;
  return response({ ok: true, logs: logs || [] });
}


Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "只允許 POST 請求" }, 405);
  try {
    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return response({ error: "請求資料格式錯誤" }, 400);
    }
    const action = String(body.action ?? "");
    switch (action) {
      case "sync_kingdom": return await syncKingdom(req);
      case "rename_kingdom": return await renameKingdom(req, body);
      case "build_facility": return await buildFacility(req, body);
      case "upgrade_facility": return await upgradeFacility(req, body);
      case "demolish_facility": return await demolishFacility(req, body);
      case "expand_tile": return await expandTile(req, body);
      case "speedup_tile": return await speedupTile(req, body);
      case "recruit_soldiers": return await recruitSoldiers(req, body);
      case "quiz_reward": return await quizReward(req, body);
      case "get_world_kingdoms": return await getWorldKingdoms(req);
      case "finish_siege": return await finishSiege(req, body);
      case "get_battle_logs": return await getBattleLogs(req);
      default: return response({ error: `未知的操作：${action}` }, 400);
    }
  } catch (error) {
    console.error("game-world error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

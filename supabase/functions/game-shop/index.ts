import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  db,
  corsHeaders,
  response,
  normalizeDaily,
  findSession,
  type DailyProgress,
  type KingdomRow,
} from "./core.ts";
import {
  syncKingdomResources,
  formatKingdomResponse,
  ensureKingdom,
} from "./kingdom.ts";

// ============================================================
// 六角王國 HEX REALM — game-shop Edge Function
// 負責：商城城堡造型購買與裝備、稱號裝備、每日任務領獎
// ============================================================

const SHOP_SKINS: Record<string, { id: string; target: "capital"; name: string; price_gold: number; requires?: string; admin_only?: boolean }> = {
  cosmic_void_citadel: {
    id: "cosmic_void_citadel",
    target: "capital",
    name: "虛空星核・宇宙能源塔",
    price_gold: 12345,
  },
  cosmic_void_citadel_awakened: {
    id: "cosmic_void_citadel_awakened",
    target: "capital",
    name: "虛空星核・超新星覺醒",
    price_gold: 100000,
    requires: "cosmic_void_citadel",
  },
  meme_67_projector: {
    id: "meme_67_projector",
    target: "capital",
    name: "67 迷因全息投影儀",
    price_gold: 67677,
  },
  admin_hacker_fortress: {
    id: "admin_hacker_fortress",
    target: "capital",
    name: "ROOT://矩陣駭客要塞",
    price_gold: 0,
    admin_only: true,
  },
};

const DAILY_QUESTS: Record<
  string,
  { field: "quiz" | "expand" | "build_upg"; target: number; food: number; gold: number; soldiers: number }
> = {
  quiz_10: { field: "quiz", target: 10, food: 150, gold: 150, soldiers: 10 },
  expand_1: { field: "expand", target: 1, food: 120, gold: 120, soldiers: 6 },
  build_1: { field: "build_upg", target: 1, food: 120, gold: 120, soldiers: 6 },
};

async function claimDailyQuest(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const questId = String(body.quest_id ?? "").trim();
  const quest = DAILY_QUESTS[questId];
  if (!quest) {
    return response({ error: "無效的每日任務 ID" }, 400);
  }

  const rawKingdom = await ensureKingdom(session);
  const nowMs = Date.now();
  const { kingdom, stats } = syncKingdomResources(rawKingdom, nowMs, true);
  const daily = normalizeDaily(kingdom);

  if (daily.daily_progress[quest.field] < quest.target) {
    return response({ error: "尚未達成此每日任務目標" }, 400);
  }
  if (daily.daily_progress.claimed.includes(questId)) {
    return response({ error: "今日已領取過此任務獎勵" }, 409);
  }

  const nextDailyProgress: DailyProgress = {
    ...daily.daily_progress,
    claimed: [...daily.daily_progress.claimed, questId],
  };

  const nextFood = Math.min(Math.max(kingdom.food, stats.foodCap), kingdom.food + quest.food);
  const nextGold = Math.min(Math.max(kingdom.gold, stats.goldCap), kingdom.gold + quest.gold);
  const nextSoldiers = Math.min(
    Math.max(kingdom.soldiers, stats.popCap),
    kingdom.soldiers + quest.soldiers,
  );
  const nowIso = new Date(nowMs).toISOString();

  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      food: nextFood,
      gold: nextGold,
      soldiers: nextSoldiers,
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

async function equipTitle(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const nextTitle = String(body.title ?? "").trim().slice(0, 24);
  await ensureKingdom(session);

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      title: nextTitle,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();
  if (error) throw error;

  return response({ ok: true, kingdom: formatKingdomResponse(updated as KingdomRow) });
}


async function buySkin(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const skinId = String(body.skin_id ?? "").trim();
  const skin = SHOP_SKINS[skinId];
  if (!skin) return response({ error: "找不到此商城皮膚" }, 404);
  if (skin.admin_only && session.role !== "admin") {
    return response({ error: "權限不足：此皮膚為系統管理員限定外觀" }, 403);
  }

  const raw = await ensureKingdom(session);
  const nowMs = Date.now();
  const synced = syncKingdomResources(raw, nowMs, false);
  const k = synced.kingdom;

  const owned = Array.isArray(k.owned_skins) ? k.owned_skins.map(String) : [];
  if (skin.requires && !owned.includes(skin.requires)) {
    return response({ error: "請先購買「虛空星核・宇宙能源塔」再進行覺醒！" }, 400);
  }
  if (owned.includes(skinId)) {
    return response({ error: "你已經擁有此皮膚，直接裝備即可！" }, 400);
  }
  if (k.gold < skin.price_gold) {
    return response({ error: `金幣不足！需要 🪙 ${skin.price_gold.toLocaleString()} 金幣（目前 ${k.gold.toLocaleString()}）` }, 400);
  }

  const nextOwned = [...owned, skinId];
  const nowIso = new Date(nowMs).toISOString();
  const { data: updated, error } = await db
    .from("kingdoms")
    .update({
      food: k.food,
      gold: k.gold - skin.price_gold,
      soldiers: k.soldiers,
      tiles: k.tiles,
      last_sync_at: k.last_sync_at,
      owned_skins: nextOwned,
      equipped_capital_skin: skin.target === "capital" ? skinId : (k.equipped_capital_skin || ""),
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();
  if (error) throw error;

  return response({
    ok: true,
    skin_id: skinId,
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
}

async function equipSkin(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const skinId = String(body.skin_id ?? "").trim();
  const raw = await ensureKingdom(session);
  const owned = Array.isArray(raw.owned_skins) ? raw.owned_skins.map(String) : [];
  let nextOwned = owned;

  if (skinId !== "") {
    const skin = SHOP_SKINS[skinId];
    if (!skin) return response({ error: "無效的皮膚編號" }, 400);
    if (skin.admin_only) {
      if (session.role !== "admin") {
        return response({ error: "權限不足：此皮膚為系統管理員限定外觀" }, 403);
      }
      if (!owned.includes(skinId)) {
        nextOwned = [...owned, skinId];
      }
    } else if (!owned.includes(skinId)) {
      return response({ error: "尚未購買此皮膚" }, 403);
    }
  }

  const nowIso = new Date().toISOString();
  const updateFields: Record<string, unknown> = {
    equipped_capital_skin: skinId,
    updated_at: nowIso,
  };
  if (nextOwned !== owned) {
    updateFields.owned_skins = nextOwned;
  }
  const { data: updated, error } = await db
    .from("kingdoms")
    .update(updateFields)
    .eq("account_id", session.account_id)
    .select("*")
    .single();
  if (error) throw error;

  return response({
    ok: true,
    skin_id: skinId,
    kingdom: formatKingdomResponse(updated as KingdomRow),
  });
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
      case "buy_skin": return await buySkin(req, body);
      case "equip_skin": return await equipSkin(req, body);
      case "equip_title": return await equipTitle(req, body);
      case "claim_daily_quest": return await claimDailyQuest(req, body);
      default: return response({ error: `未知的操作：${action}` }, 400);
    }
  } catch (error) {
    console.error("game-shop error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  db,
  corsHeaders,
  response,
  generateInviteCode,
  findSession,
  type KingdomRow,
} from "./core.ts";
import {
  syncKingdomResources,
  formatKingdomResponse,
  ensureKingdom,
} from "./kingdom.ts";
import {
  MAX_CUSTOM_GUILDS_PER_USER,
  GUILD_CREATE_COST,
  buildGuildSummary,
} from "./guilds.ts";

// ============================================================
// 六角王國 HEX REALM — game-guilds Edge Function
// 負責：公會總覽、建立/加入/退出公會、共同防守條約、聯軍遠征提案、戰術留言板
// ============================================================

async function getGuildsOverview(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  const guilds = await buildGuildSummary(session.account_id);
  return response({ ok: true, guilds });
}

async function createGuild(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const name = String(body.name ?? "").trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(String(body.color ?? "")) ? String(body.color) : "#2563eb";

  if (name.length < 2 || name.length > 24) {
    return response({ error: "公會名稱需為 2～24 個字元" }, 400);
  }

  const [{ count: myCount, error: cErr }, rawKingdom] = await Promise.all([
    db
      .from("custom_guild_members")
      .select("guild_id", { count: "exact", head: true })
      .eq("account_id", session.account_id),
    ensureKingdom(session),
  ]);

  if (cErr) throw cErr;
  if ((myCount || 0) >= MAX_CUSTOM_GUILDS_PER_USER) {
    return response({ error: `每人最多只能同時加入 ${MAX_CUSTOM_GUILDS_PER_USER} 個自訂公會` }, 409);
  }

  const nowMs = Date.now();
  const { kingdom } = syncKingdomResources(rawKingdom, nowMs, true);
  if (kingdom.gold < GUILD_CREATE_COST) {
    return response(
      { error: `建立公會需要 ${GUILD_CREATE_COST} 金幣，目前只有 ${kingdom.gold}` },
      400,
    );
  }

  let guild: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const inviteCode = generateInviteCode();
    const { data, error } = await db
      .from("custom_guilds")
      .insert({ name, color, invite_code: inviteCode, created_by: session.account_id })
      .select("id, name, color, invite_code, created_at")
      .single();
    if (!error && data) {
      guild = data;
      break;
    }
    if (error?.code !== "23505") throw error;
  }

  if (!guild) return response({ error: "產生分享碼失敗，請重試" }, 500);

  const nextGold = kingdom.gold - GUILD_CREATE_COST;
  const nowIso = new Date(nowMs).toISOString();
  const [{ error: mErr }, { data: updatedKingdom, error: uErr }] = await Promise.all([
    db.from("custom_guild_members").insert({
      guild_id: guild.id,
      account_id: session.account_id,
      role: "leader",
    }),
    db
      .from("kingdoms")
      .update({
        gold: nextGold,
        food: kingdom.food,
        soldiers: kingdom.soldiers,
        last_sync_at: nowIso,
        updated_at: nowIso,
      })
      .eq("account_id", session.account_id)
      .select("*")
      .single(),
  ]);
  if (mErr) throw mErr;
  if (uErr) throw uErr;

  const guilds = await buildGuildSummary(session.account_id);
  return response({
    ok: true,
    guild,
    gold: nextGold,
    kingdom: formatKingdomResponse(updatedKingdom as KingdomRow),
    guilds,
  });
}

async function joinGuild(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const inviteCode = String(body.invite_code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(inviteCode)) {
    return response({ error: "請輸入正確的 6 碼公會分享碼" }, 400);
  }

  const [{ data: guild, error: gErr }, { data: myRows, error: mErr }] = await Promise.all([
    db.from("custom_guilds").select("id, name").eq("invite_code", inviteCode).maybeSingle(),
    db.from("custom_guild_members").select("guild_id").eq("account_id", session.account_id),
  ]);

  if (gErr) throw gErr;
  if (mErr) throw mErr;
  if (!guild) return response({ error: "找不到此分享碼對應的公會，請確認拼字" }, 404);

  const already = (myRows || []).some((r) => r.guild_id === guild.id);
  if (already) return response({ error: `您已經是「${guild.name}」的成員了` }, 409);

  if ((myRows || []).length >= MAX_CUSTOM_GUILDS_PER_USER) {
    return response(
      { error: `每人最多只能同時加入 ${MAX_CUSTOM_GUILDS_PER_USER} 個自訂公會，請先退出一個再加入` },
      409,
    );
  }

  const { error: insErr } = await db.from("custom_guild_members").insert({
    guild_id: guild.id,
    account_id: session.account_id,
    role: "member",
  });
  if (insErr) throw insErr;

  const guilds = await buildGuildSummary(session.account_id);
  return response({ ok: true, joined_guild: guild.name, guilds });
}

async function leaveGuild(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const guildId = String(body.guild_id ?? "").trim();
  if (!guildId) return response({ error: "缺少 guild_id" }, 400);

  const { error: delErr } = await db
    .from("custom_guild_members")
    .delete()
    .eq("guild_id", guildId)
    .eq("account_id", session.account_id);
  if (delErr) throw delErr;

  const { data: remain } = await db
    .from("custom_guild_members")
    .select("account_id, role, joined_at")
    .eq("guild_id", guildId)
    .order("joined_at", { ascending: true });

  if (!remain || remain.length === 0) {
    await db.from("custom_guilds").delete().eq("id", guildId);
  } else if (!remain.some((r) => r.role === "leader")) {
    await db
      .from("custom_guild_members")
      .update({ role: "leader" })
      .eq("guild_id", guildId)
      .eq("account_id", remain[0].account_id);
  }

  const guilds = await buildGuildSummary(session.account_id);
  return response({ ok: true, guilds });
}

async function proposeDefensePact(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const guildId = String(body.guild_id ?? "").trim();
  if (!guildId) return response({ error: "缺少 guild_id" }, 400);

  const [{ data: members, error: mErr }, { data: existing, error: eErr }] = await Promise.all([
    db.from("custom_guild_members").select("account_id").eq("guild_id", guildId),
    db
      .from("guild_proposals")
      .select("id, status, expires_at")
      .eq("guild_id", guildId)
      .eq("kind", "defense_pact")
      .in("status", ["pending", "active"]),
  ]);
  if (mErr) throw mErr;
  if (eErr) throw eErr;

  const memberIds = (members || []).map((m) => m.account_id);
  if (!memberIds.includes(session.account_id)) {
    return response({ error: "您不是此公會的成員" }, 403);
  }
  if (memberIds.length < 2) {
    return response({ error: "公會至少需要 2 位成員才能簽訂共同防守條約" }, 400);
  }

  const nowMs = Date.now();
  const hasLive = (existing || []).some(
    (p) => !p.expires_at || Date.parse(String(p.expires_at)) >= nowMs,
  );
  if (hasLive) {
    return response({ error: "此公會已有進行中或已生效的共同防守條約" }, 409);
  }

  const { error: insErr } = await db.from("guild_proposals").insert({
    guild_id: guildId,
    kind: "defense_pact",
    initiator_id: session.account_id,
    status: "pending",
    approvals: [session.account_id],
    contributions: {},
  });
  if (insErr) throw insErr;

  return response({ ok: true, guilds: await buildGuildSummary(session.account_id) });
}

async function proposeCoalitionWar(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const guildId = String(body.guild_id ?? "").trim();
  const targetAccountId = String(body.target_account_id ?? "").trim();
  if (!guildId || !targetAccountId) {
    return response({ error: "缺少公會或目標王國資訊" }, 400);
  }
  if (targetAccountId === session.account_id) {
    return response({ error: "無法對自己的王國發起聯軍遠征" }, 400);
  }

  const [
    { data: guildMembers, error: gmErr },
    { data: myGuilds, error: mgErr },
    { data: targetGuilds, error: tgErr },
    { data: targetKingdom, error: tkErr },
    { data: existing, error: exErr },
    rawMyKingdom,
  ] = await Promise.all([
    db.from("custom_guild_members").select("account_id").eq("guild_id", guildId),
    db.from("custom_guild_members").select("guild_id").eq("account_id", session.account_id),
    db.from("custom_guild_members").select("guild_id").eq("account_id", targetAccountId),
    db.from("kingdoms").select("account_id").eq("account_id", targetAccountId).maybeSingle(),
    db
      .from("guild_proposals")
      .select("id, status, expires_at")
      .eq("guild_id", guildId)
      .eq("kind", "coalition_war")
      .in("status", ["pending", "active"]),
    ensureKingdom(session),
  ]);

  if (gmErr) throw gmErr;
  if (mgErr) throw mgErr;
  if (tgErr) throw tgErr;
  if (tkErr) throw tkErr;
  if (exErr) throw exErr;

  const guildMemberIds = (guildMembers || []).map((m) => m.account_id);
  if (!guildMemberIds.includes(session.account_id)) {
    return response({ error: "您不是此公會的成員" }, 403);
  }
  if (guildMemberIds.length < 2) {
    return response({ error: "公會至少需要 2 位成員才能發起聯軍遠征" }, 400);
  }
  if (!targetKingdom) {
    return response({ error: "找不到目標王國" }, 404);
  }

  const myGuildSet = new Set((myGuilds || []).map((g) => g.guild_id));
  const isAlly =
    guildMemberIds.includes(targetAccountId) ||
    (targetGuilds || []).some((g) => myGuildSet.has(g.guild_id));
  if (isAlly) {
    return response({ error: "無法對同公會或盟友王國發起聯軍遠征" }, 409);
  }

  const nowMs = Date.now();
  const hasLive = (existing || []).some(
    (p) => !p.expires_at || Date.parse(String(p.expires_at)) >= nowMs,
  );
  if (hasLive) {
    return response({ error: "此公會已有進行中的聯軍遠征提案" }, 409);
  }

  const { kingdom: myKingdom } = syncKingdomResources(rawMyKingdom, nowMs, false);
  if ((myKingdom.soldiers || 0) < 5) {
    return response({ error: "發起聯軍遠征至少需要 5 名士兵" }, 400);
  }

  const pledge = Math.min(30, Math.max(5, Math.floor((myKingdom.soldiers || 0) * 0.5)));
  const expiresAt = new Date(nowMs + 2 * 3600 * 1000).toISOString();

  const { error: insErr } = await db.from("guild_proposals").insert({
    guild_id: guildId,
    kind: "coalition_war",
    initiator_id: session.account_id,
    target_account_id: targetAccountId,
    status: "pending",
    approvals: [session.account_id],
    contributions: { [session.account_id]: pledge },
    expires_at: expiresAt,
  });
  if (insErr) throw insErr;

  return response({ ok: true, guilds: await buildGuildSummary(session.account_id) });
}

async function respondGuildProposal(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const proposalId = String(body.proposal_id ?? "").trim();
  const decision = String(body.decision ?? "").trim();
  if (!proposalId || !["approve", "reject"].includes(decision)) {
    return response({ error: "缺少提案 ID 或無效的表決選項" }, 400);
  }

  const { data: proposal, error: pErr } = await db
    .from("guild_proposals")
    .select("id, guild_id, kind, status, approvals, contributions, expires_at")
    .eq("id", proposalId)
    .maybeSingle();
  if (pErr) throw pErr;
  if (!proposal) return response({ error: "找不到此公會提案" }, 404);
  if (proposal.status !== "pending") {
    return response({ error: "此提案已結束或不再處於表決中" }, 409);
  }

  const nowMs = Date.now();
  if (proposal.expires_at && Date.parse(String(proposal.expires_at)) < nowMs) {
    return response({ error: "此提案已過期" }, 409);
  }

  const { data: members, error: mErr } = await db
    .from("custom_guild_members")
    .select("account_id")
    .eq("guild_id", proposal.guild_id);
  if (mErr) throw mErr;

  const allMemberIds = (members || []).map((m) => m.account_id);
  if (!allMemberIds.includes(session.account_id)) {
    return response({ error: "您不是此公會的成員" }, 403);
  }

  const nowIso = new Date(nowMs).toISOString();

  if (decision === "reject") {
    const { error: rejErr } = await db
      .from("guild_proposals")
      .update({ status: "rejected", updated_at: nowIso })
      .eq("id", proposalId);
    if (rejErr) throw rejErr;

    const guilds = await buildGuildSummary(session.account_id);
    return response({ ok: true, status: "rejected", guilds });
  }

  const prevApprovals = Array.isArray(proposal.approvals) ? proposal.approvals.map(String) : [];
  const approvals = Array.from(new Set([...prevApprovals, session.account_id]));

  const contributions: Record<string, number> = {};
  if (
    proposal.contributions &&
    typeof proposal.contributions === "object" &&
    !Array.isArray(proposal.contributions)
  ) {
    for (const [k, v] of Object.entries(proposal.contributions as Record<string, unknown>)) {
      contributions[k] = Math.max(0, Math.floor(Number(v) || 0));
    }
  }

  if (proposal.kind === "coalition_war") {
    const rawMyKingdom = await ensureKingdom(session);
    const { kingdom: myKingdom } = syncKingdomResources(rawMyKingdom, nowMs, false);
    const pledge = Math.min(30, Math.max(5, Math.floor((myKingdom.soldiers || 0) * 0.5)));
    contributions[session.account_id] = pledge;
  }

  const isUnanimous =
    allMemberIds.length > 0 && allMemberIds.every((mid) => approvals.includes(mid));
  const nextStatus = isUnanimous ? "active" : "pending";

  const updatePayload: Record<string, unknown> = {
    approvals,
    contributions,
    status: nextStatus,
    updated_at: nowIso,
  };
  if (isUnanimous && proposal.kind === "coalition_war") {
    updatePayload.expires_at = new Date(nowMs + 2 * 3600 * 1000).toISOString();
  }

  const { error: updErr } = await db
    .from("guild_proposals")
    .update(updatePayload)
    .eq("id", proposalId);
  if (updErr) throw updErr;

  const guilds = await buildGuildSummary(session.account_id);
  return response({ ok: true, status: nextStatus, guilds });
}


async function getGuildMessages(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const guildId = String(body.guild_id ?? "").trim();
  if (!guildId) return response({ error: "缺少 guild_id" }, 400);

  const { data: member, error: mErr } = await db
    .from("custom_guild_members")
    .select("guild_id")
    .eq("guild_id", guildId)
    .eq("account_id", session.account_id)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!member) return response({ error: "您不是此公會的成員" }, 403);

  const { data: rows, error: msgErr } = await db
    .from("guild_messages")
    .select("id, guild_id, account_id, sender_name, message, created_at")
    .eq("guild_id", guildId)
    .order("id", { ascending: false })
    .limit(30);
  if (msgErr) throw msgErr;

  const messages = (rows || []).slice().reverse();
  return response({ ok: true, messages });
}

async function postGuildMessage(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const guildId = String(body.guild_id ?? "").trim();
  if (!guildId) return response({ error: "缺少 guild_id" }, 400);

  const { data: member, error: mErr } = await db
    .from("custom_guild_members")
    .select("guild_id")
    .eq("guild_id", guildId)
    .eq("account_id", session.account_id)
    .maybeSingle();
  if (mErr) throw mErr;
  if (!member) return response({ error: "您不是此公會的成員" }, 403);

  const message = String(body.message ?? "").trim();
  if (message.length < 1 || message.length > 200) {
    return response({ error: "訊息長度必須為 1～200 個字元" }, 400);
  }

  const { error: insErr } = await db.from("guild_messages").insert({
    guild_id: guildId,
    account_id: session.account_id,
    sender_name: session.display_name || session.username,
    message,
  });
  if (insErr) throw insErr;

  const { data: oldRows, error: oldErr } = await db
    .from("guild_messages")
    .select("id")
    .eq("guild_id", guildId)
    .order("id", { ascending: false })
    .range(30, 100);
  if (!oldErr && oldRows && oldRows.length > 0) {
    const idsToDelete = oldRows.map((r) => r.id);
    await db.from("guild_messages").delete().in("id", idsToDelete);
  }

  const { data: rows, error: msgErr } = await db
    .from("guild_messages")
    .select("id, guild_id, account_id, sender_name, message, created_at")
    .eq("guild_id", guildId)
    .order("id", { ascending: false })
    .limit(30);
  if (msgErr) throw msgErr;

  const messages = (rows || []).slice().reverse();
  return response({ ok: true, messages });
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
      case "get_guilds_overview": return await getGuildsOverview(req);
      case "create_guild": return await createGuild(req, body);
      case "join_guild": return await joinGuild(req, body);
      case "leave_guild": return await leaveGuild(req, body);
      case "propose_defense_pact": return await proposeDefensePact(req, body);
      case "propose_coalition_war": return await proposeCoalitionWar(req, body);
      case "respond_guild_proposal": return await respondGuildProposal(req, body);
      case "get_guild_messages": return await getGuildMessages(req, body);
      case "post_guild_message": return await postGuildMessage(req, body);
      default: return response({ error: `未知的操作：${action}` }, 400);
    }
  } catch (error) {
    console.error("game-guilds error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

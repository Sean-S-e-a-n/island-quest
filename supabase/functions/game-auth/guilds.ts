import { db } from "./core.ts";

// ============================================================
// 六角王國 HEX REALM — 共用公會摘要計算
// 原始檔位於 supabase/functions/_shared/guilds.ts
// ============================================================

export const MAX_CUSTOM_GUILDS_PER_USER = 3;
export const GUILD_CREATE_COST = 200;

export async function buildGuildSummary(accountId: string) {
  const [
    { data: guilds, error: gErr },
    { data: memberships, error: mErr },
    { data: accounts, error: aErr },
    { data: kingdoms, error: kErr },
    { data: proposals, error: pErr },
  ] = await Promise.all([
    db.from("custom_guilds").select("id, name, color, invite_code, created_by, created_at"),
    db.from("custom_guild_members").select("guild_id, account_id, role, joined_at"),
    db.from("game_accounts").select("id, username, display_name, class_name, role, is_active"),
    db.from("kingdoms").select("account_id, name, trophies, tiles, gold"),
    db
      .from("guild_proposals")
      .select("id, guild_id, kind, initiator_id, target_account_id, status, approvals, contributions, expires_at, created_at")
      .in("status", ["pending", "active"])
      .order("created_at", { ascending: false }),
  ]);

  if (gErr) throw gErr;
  if (mErr) throw mErr;
  if (aErr) throw aErr;
  if (kErr) throw kErr;
  if (pErr) throw pErr;

  const nowMs = Date.now();
  const accMap = new Map<string, Record<string, unknown>>();
  for (const a of accounts || []) accMap.set(a.id, a);

  const kingdomMap = new Map<string, { name: string; trophies: number; tile_count: number; gold: number }>();
  for (const k of kingdoms || []) {
    const tilesObj = (k.tiles || {}) as Record<string, unknown>;
    kingdomMap.set(k.account_id, {
      name: String(k.name || ""),
      trophies: Number(k.trophies ?? 0),
      tile_count: Object.keys(tilesObj).length,
      gold: Number(k.gold ?? 0),
    });
  }

  const guildMembersMap = new Map<string, Array<{ account_id: string; role: string; joined_at: string }>>();
  for (const m of memberships || []) {
    const arr = guildMembersMap.get(m.guild_id) || [];
    arr.push(m);
    guildMembersMap.set(m.guild_id, arr);
  }

  const guildProposalsMap = new Map<string, Array<Record<string, unknown>>>();
  for (const p of proposals || []) {
    if (p.expires_at && Date.parse(String(p.expires_at)) < nowMs) continue;
    const arr = guildProposalsMap.get(p.guild_id) || [];
    arr.push(p);
    guildProposalsMap.set(p.guild_id, arr);
  }

  const myGuildIds = new Set(
    (memberships || []).filter((m) => m.account_id === accountId).map((m) => m.guild_id),
  );

  const allyGuildMap: Record<string, string[]> = {};
  const myGuilds: Array<Record<string, unknown>> = [];
  const guildLeaderboard: Array<Record<string, unknown>> = [];

  for (const g of guilds || []) {
    const mList = guildMembersMap.get(g.id) || [];
    let totalTrophies = 0;
    let totalTiles = 0;

    const membersDetail = mList.map((m) => {
      const a = accMap.get(m.account_id) || {};
      const k = kingdomMap.get(m.account_id) || { name: "", trophies: 0, tile_count: 0, gold: 0 };
      totalTrophies += k.trophies;
      totalTiles += k.tile_count;
      return {
        id: m.account_id,
        username: String(a.username || ""),
        display_name: String(a.display_name || a.username || "領主"),
        kingdom_name: k.name || String(a.display_name || a.username || "王國"),
        class_name: String(a.class_name || ""),
        role: m.role,
        trophies: k.trophies,
        tile_count: k.tile_count,
        territories: k.tile_count,
      };
    });

    guildLeaderboard.push({
      id: g.id,
      name: g.name,
      color: g.color,
      member_count: mList.length,
      trophies: totalTrophies,
      tile_count: totalTiles,
      territories: totalTiles,
    });

    if (myGuildIds.has(g.id)) {
      const myMembership = mList.find((m) => m.account_id === accountId);
      const rawProps = guildProposalsMap.get(g.id) || [];
      const defensePactActive = rawProps.some(
        (p) => p.kind === "defense_pact" && p.status === "active",
      );
      const enrichedProposals = rawProps.map((p) => {
        const initAcc = accMap.get(String(p.initiator_id || "")) || {};
        const initKingdom = kingdomMap.get(String(p.initiator_id || ""));
        const targetId = p.target_account_id ? String(p.target_account_id) : null;
        const targetAcc = targetId ? accMap.get(targetId) || {} : null;
        const targetKingdom = targetId ? kingdomMap.get(targetId) : null;
        const approvals = Array.isArray(p.approvals) ? p.approvals.map(String) : [];
        const contributionsRaw =
          p.contributions && typeof p.contributions === "object" && !Array.isArray(p.contributions)
            ? (p.contributions as Record<string, unknown>)
            : {};
        const contributions: Record<string, number> = {};
        let totalCoalitionSoldiers = 0;
        for (const [kId, val] of Object.entries(contributionsRaw)) {
          const n = Math.max(0, Math.floor(Number(val) || 0));
          contributions[kId] = n;
          totalCoalitionSoldiers += n;
        }
        return {
          id: p.id,
          guild_id: p.guild_id,
          kind: p.kind,
          status: p.status,
          initiator_id: p.initiator_id,
          initiator_name: String(initAcc.display_name || initAcc.username || initKingdom?.name || "領主"),
          target_account_id: targetId,
          target_name: targetId
            ? String(targetKingdom?.name || targetAcc?.display_name || targetAcc?.username || "目標王國")
            : null,
          approvals,
          approved_count: approvals.length,
          required_count: mList.length,
          my_approved: approvals.includes(accountId),
          contributions,
          total_coalition_soldiers: totalCoalitionSoldiers,
          expires_at: p.expires_at ?? null,
          created_at: p.created_at,
        };
      });

      myGuilds.push({
        id: g.id,
        name: g.name,
        color: g.color,
        invite_code: g.invite_code,
        my_role: myMembership?.role || "member",
        member_count: mList.length,
        trophies: totalTrophies,
        tile_count: totalTiles,
        territories: totalTiles,
        members: membersDetail,
        defense_pact_active: defensePactActive,
        proposals: enrichedProposals,
      });

      for (const m of mList) {
        if (m.account_id !== accountId) {
          if (!allyGuildMap[m.account_id]) allyGuildMap[m.account_id] = [];
          allyGuildMap[m.account_id].push(g.name);
        }
      }
    }
  }

  guildLeaderboard.sort(
    (a, b) => Number(b.trophies) - Number(a.trophies) || Number(b.tile_count) - Number(a.tile_count),
  );

  const classAgg = new Map<
    string,
    { class_name: string; members: number; trophies: number; tile_count: number; territories: number }
  >();
  for (const a of accounts || []) {
    if (!a.is_active) continue;
    const cls = String(a.class_name || "").trim() || "未分班";
    const k = kingdomMap.get(a.id) || { name: "", trophies: 0, tile_count: 0, gold: 0 };
    const cur = classAgg.get(cls) || {
      class_name: cls,
      members: 0,
      trophies: 0,
      tile_count: 0,
      territories: 0,
    };
    cur.members += 1;
    cur.trophies += k.trophies;
    cur.tile_count += k.tile_count;
    cur.territories += k.tile_count;
    classAgg.set(cls, cur);
  }

  const classLeaderboard = Array.from(classAgg.values()).sort(
    (a, b) => b.trophies - a.trophies || b.tile_count - a.tile_count,
  );

  return {
    my_guilds: myGuilds,
    ally_ids: Object.keys(allyGuildMap),
    ally_guild_map: allyGuildMap,
    guild_leaderboard: guildLeaderboard.slice(0, 50),
    class_leaderboard: classLeaderboard.slice(0, 50),
  };
}


import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  SUPABASE_URL,
  db,
  corsHeaders,
  response,
  PASSWORD_ITERATIONS,
  hex,
  randomBytes,
  sha256,
  safeEqual,
  hashPassword,
  parseRole,
  getSessionToken,
  findSession,
  createSession,
  getStudentAssignments,
  getRecentAttacksAgainst,
  getActiveAnnouncements,
  countPendingGuildProposals,
  getActiveQuizMeta,
  type SessionInfo,
} from "./core.ts";
import {
  formatKingdomResponse,
  ensureKingdom,
} from "./kingdom.ts";
import { buildGuildSummary } from "./guilds.ts";

// ============================================================
// 六角王國 HEX REALM — game-auth Edge Function (模組化精簡版)
// 負責：帳號驗證、首次設密碼、登入/登出、Session 檢查、修改密碼、公告讀取
// 並內建舊版 action 透明轉發，確保快取未更新的瀏覽器零停機
// ============================================================

async function checkAccount(body: Record<string, unknown>) {
  const username = String(body.username ?? "").trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return response({ error: "帳號格式為 3～20 個英文、數字或底線" }, 400);
  }

  const { data: account, error } = await db
    .from("game_accounts")
    .select("username, display_name, role, must_set_password, is_active")
    .eq("username", username)
    .maybeSingle();

  if (error) throw error;
  if (!account) return response({ ok: true, status: "not_found" });
  if (!account.is_active) return response({ ok: true, status: "disabled" });

  return response({
    ok: true,
    status: account.must_set_password ? "needs_password" : "ready",
    display_name: account.display_name || account.username,
    role: account.role,
  });
}

async function setupPassword(body: Record<string, unknown>) {
  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return response({ error: "帳號格式不正確" }, 400);
  }
  if (password.length < 6 || password.length > 128) {
    return response({ error: "密碼長度必須為 6～128 個字元" }, 400);
  }

  const { data: account, error } = await db
    .from("game_accounts")
    .select("id, username, display_name, class_name, role, must_set_password, is_active")
    .eq("username", username)
    .maybeSingle();

  if (error) throw error;
  if (!account) return response({ error: "找不到此帳號，請聯絡管理員" }, 404);
  if (!account.is_active) return response({ error: "此帳號已被停用，請聯絡管理員" }, 403);
  if (!account.must_set_password) {
    return response({ error: "此帳號已設定過密碼，請直接登入或請管理員重設" }, 409);
  }

  const salt = hex(randomBytes(16));
  const passwordHash = await hashPassword(password, salt, PASSWORD_ITERATIONS);

  const { error: updateErr } = await db
    .from("game_accounts")
    .update({
      password_salt: salt,
      password_hash: passwordHash,
      password_iterations: PASSWORD_ITERATIONS,
      must_set_password: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", account.id)
    .eq("must_set_password", true);

  if (updateErr) throw updateErr;

  const session = await createSession(account.id);
  const sessionInfo: SessionInfo = {
    account_id: account.id,
    username: account.username,
    display_name: account.display_name || account.username,
    class_name: account.class_name || "",
    role: parseRole(account.role),
    session_id: "",
  };
  const [kingdom, quizMeta, guilds, assignments, recentAttacks, announcements] = await Promise.all([
    ensureKingdom(sessionInfo),
    getActiveQuizMeta(),
    buildGuildSummary(account.id),
    getStudentAssignments(account.id, sessionInfo.class_name),
    getRecentAttacksAgainst(account.id),
    getActiveAnnouncements(),
  ]);

  return response({
    ok: true,
    token: session.token,
    expires_at: session.expires_at,
    player: {
      id: account.id,
      username: account.username,
      display_name: sessionInfo.display_name,
      class_name: sessionInfo.class_name,
      role: sessionInfo.role,
    },
    kingdom: formatKingdomResponse(kingdom),
    categories: quizMeta.categories,
    quiz_version: quizMeta.quiz_version,
    guilds,
    assignments,
    pending_guild_proposals_count: countPendingGuildProposals(guilds),
    recent_attacks: recentAttacks,
    announcements,
  });
}

async function login(body: Record<string, unknown>) {
  const username = String(body.username ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");

  if (!username || !password) return response({ error: "請輸入帳號與密碼" }, 400);

  const { data: account, error } = await db
    .from("game_accounts")
    .select(
      "id, username, display_name, class_name, role, password_salt, password_hash, password_iterations, must_set_password, is_active",
    )
    .eq("username", username)
    .maybeSingle();

  if (error) throw error;
  if (!account) return response({ error: "帳號或密碼錯誤" }, 401);
  if (!account.is_active) return response({ error: "此帳號已被停用，請聯絡管理員" }, 403);
  if (account.must_set_password || !account.password_salt || !account.password_hash) {
    return response({ code: "MUST_SET_PASSWORD", error: "首次登入請先設定密碼" }, 409);
  }

  const iterations = Number(account.password_iterations);
  const calculatedHash = await hashPassword(password, account.password_salt, iterations);
  if (!safeEqual(calculatedHash, account.password_hash)) {
    return response({ error: "帳號或密碼錯誤" }, 401);
  }

  const session = await createSession(account.id);
  const sessionInfo: SessionInfo = {
    account_id: account.id,
    username: account.username,
    display_name: account.display_name || account.username,
    class_name: account.class_name || "",
    role: parseRole(account.role),
    session_id: "",
  };
  const [kingdom, quizMeta, guilds, assignments, recentAttacks, announcements] = await Promise.all([
    ensureKingdom(sessionInfo),
    getActiveQuizMeta(),
    buildGuildSummary(account.id),
    getStudentAssignments(account.id, sessionInfo.class_name),
    getRecentAttacksAgainst(account.id),
    getActiveAnnouncements(),
  ]);

  return response({
    ok: true,
    token: session.token,
    expires_at: session.expires_at,
    player: {
      id: account.id,
      username: account.username,
      display_name: sessionInfo.display_name,
      class_name: sessionInfo.class_name,
      role: sessionInfo.role,
    },
    kingdom: formatKingdomResponse(kingdom),
    categories: quizMeta.categories,
    quiz_version: quizMeta.quiz_version,
    guilds,
    assignments,
    pending_guild_proposals_count: countPendingGuildProposals(guilds),
    recent_attacks: recentAttacks,
    announcements,
  });
}

async function me(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const [kingdom, quizMeta, guilds, assignments, recentAttacks, announcements] = await Promise.all([
    ensureKingdom(session),
    getActiveQuizMeta(),
    buildGuildSummary(session.account_id),
    getStudentAssignments(session.account_id, session.class_name),
    getRecentAttacksAgainst(session.account_id),
    getActiveAnnouncements(),
  ]);

  return response({
    ok: true,
    player: {
      id: session.account_id,
      username: session.username,
      display_name: session.display_name,
      class_name: session.class_name,
      role: session.role,
    },
    kingdom: formatKingdomResponse(kingdom),
    categories: quizMeta.categories,
    quiz_version: quizMeta.quiz_version,
    guilds,
    assignments,
    pending_guild_proposals_count: countPendingGuildProposals(guilds),
    recent_attacks: recentAttacks,
    announcements,
  });
}

async function logout(req: Request) {
  const token = getSessionToken(req);
  if (token) {
    const tokenHash = await sha256(token);
    await db
      .from("game_sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("token_hash", tokenHash)
      .is("revoked_at", null);
  }
  return response({ ok: true, message: "已登出" });
}

async function changeOwnPassword(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  const currentPassword = String(body.current_password ?? "");
  const newPassword = String(body.new_password ?? "");

  if (newPassword.length < 6 || newPassword.length > 128) {
    return response({ error: "新密碼長度必須為 6～128 個字元" }, 400);
  }

  const { data: account, error } = await db
    .from("game_accounts")
    .select("password_salt, password_hash, password_iterations")
    .eq("id", session.account_id)
    .single();

  if (error) throw error;
  if (!account.password_salt || !account.password_hash) {
    return response({ error: "帳號狀態異常" }, 400);
  }

  const checkHash = await hashPassword(
    currentPassword,
    account.password_salt,
    Number(account.password_iterations),
  );
  if (!safeEqual(checkHash, account.password_hash)) {
    return response({ error: "目前密碼不正確" }, 401);
  }

  const salt = hex(randomBytes(16));
  const passwordHash = await hashPassword(newPassword, salt, PASSWORD_ITERATIONS);

  const { error: updErr } = await db
    .from("game_accounts")
    .update({
      password_salt: salt,
      password_hash: passwordHash,
      password_iterations: PASSWORD_ITERATIONS,
      must_set_password: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", session.account_id);

  if (updErr) throw updErr;
  return response({ ok: true, message: "密碼已更新" });
}


async function getAnnouncements(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  const announcements = await getActiveAnnouncements();
  return response({ ok: true, announcements });
}


const PROXY_ROUTES: Record<string, string> = {
  // game-world
  sync_kingdom: "game-world",
  rename_kingdom: "game-world",
  build_facility: "game-world",
  upgrade_facility: "game-world",
  demolish_facility: "game-world",
  expand_tile: "game-world",
  speedup_tile: "game-world",
  recruit_soldiers: "game-world",
  quiz_reward: "game-world",
  get_world_kingdoms: "game-world",
  finish_siege: "game-world",
  get_battle_logs: "game-world",
  // game-shop
  buy_skin: "game-shop",
  equip_skin: "game-shop",
  equip_title: "game-shop",
  claim_daily_quest: "game-shop",
  // game-guilds
  get_guilds_overview: "game-guilds",
  create_guild: "game-guilds",
  join_guild: "game-guilds",
  leave_guild: "game-guilds",
  propose_defense_pact: "game-guilds",
  propose_coalition_war: "game-guilds",
  respond_guild_proposal: "game-guilds",
  get_guild_messages: "game-guilds",
  post_guild_message: "game-guilds",
  // game-quiz
  get_questions: "game-quiz",
  get_quiz_bundle: "game-quiz",
  record_quiz_attempt: "game-quiz",
  record_quiz_attempts_batch: "game-quiz",
  get_quiz_stats: "game-quiz",
  get_my_assignments: "game-quiz",
  claim_assignment_reward: "game-quiz",
  teacher_list_assignments: "game-quiz",
  teacher_create_assignment: "game-quiz",
  teacher_delete_assignment: "game-quiz",
  // game-admin
  admin_system_usage: "game-admin",
  admin_quiz_leaderboard: "game-admin",
  admin_list_accounts: "game-admin",
  admin_create_account: "game-admin",
  admin_bulk_create_accounts: "game-admin",
  admin_update_account: "game-admin",
  admin_set_password: "game-admin",
  admin_delete_account: "game-admin",
  admin_bulk_delete_accounts: "game-admin",
  admin_list_questions: "game-admin",
  admin_import_questions: "game-admin",
  admin_delete_question: "game-admin",
  admin_clear_questions: "game-admin",
  admin_list_announcements: "game-admin",
  admin_save_announcement: "game-admin",
  admin_delete_announcement: "game-admin",
  admin_god_update_kingdom: "game-admin",
  admin_god_edit_tile: "game-admin",
};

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
      case "check_account": return await checkAccount(body);
      case "setup_password": return await setupPassword(body);
      case "login": return await login(body);
      case "me": return await me(req);
      case "logout": return await logout(req);
      case "change_own_password": return await changeOwnPassword(req, body);
      case "get_announcements": return await getAnnouncements(req);
      default: {
        const targetFn = PROXY_ROUTES[action];
        if (targetFn) {
          const fwdHeaders: Record<string, string> = { "Content-Type": "application/json" };
          const sess = req.headers.get("x-game-session");
          if (sess) fwdHeaders["x-game-session"] = sess;
          const apikey = req.headers.get("apikey");
          if (apikey) fwdHeaders["apikey"] = apikey;
          const auth = req.headers.get("authorization");
          if (auth) fwdHeaders["authorization"] = auth;
          const proxied = await fetch(`${SUPABASE_URL}/functions/v1/${targetFn}`, {
            method: "POST",
            headers: fwdHeaders,
            body: JSON.stringify(body),
          });
          const text = await proxied.text();
          return new Response(text, {
            status: proxied.status,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        return response({ error: `未知的操作：${action}` }, 400);
      }
    }
  } catch (error) {
    console.error("game-auth error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

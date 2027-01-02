import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  db,
  corsHeaders,
  response,
  PASSWORD_ITERATIONS,
  getTodayTW,
  hex,
  randomBytes,
  hashPassword,
  parseRole,
  revokeAllSessions,
  requireAdmin,
  requireTeacherOrAdmin,
  getActiveCategories,
  type TileType,
  type TileData,
  type KingdomRow,
  type AccountRole,
} from "./core.ts";
import {
  inWorldBounds,
  applyTileCompletion,
  formatKingdomResponse,
} from "./kingdom.ts";

// ============================================================
// 六角王國 HEX REALM — game-admin Edge Function
// 負責：系統用量、全校答題排行、帳號管理、題庫匯入與管理、公告管理、上帝外掛終端
// ============================================================

async function adminSystemUsage(req: Request) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const { data, error } = await db.rpc("get_system_usage");
  if (error) throw error;
  return response({ ok: true, usage: data });
}

async function adminListAccounts(req: Request) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const [{ data: accounts, error: aErr }, { data: kingdoms, error: kErr }] =
    await Promise.all([
      db
        .from("game_accounts")
        .select(
          "id, username, display_name, class_name, role, must_set_password, is_active, quiz_total_correct, quiz_total_attempts, last_quiz_at, created_at, updated_at",
        )
        .order("role", { ascending: true })
        .order("created_at", { ascending: false }),
      db
        .from("kingdoms")
        .select("account_id, name, trophies, gold, food, soldiers, streak, tiles"),
    ]);

  if (aErr) throw aErr;
  if (kErr) throw kErr;

  const kingdomMap = new Map<string, Record<string, unknown>>();
  for (const row of kingdoms || []) {
    kingdomMap.set(row.account_id, row);
  }

  const enriched = (accounts || []).map((acc) => {
    const k = kingdomMap.get(acc.id);
    const tilesObj = (k?.tiles || {}) as Record<string, unknown>;
    return {
      ...acc,
      kingdom_name: k ? String(k.name || "") : "",
      territories: Object.keys(tilesObj).length,
      trophies: Number(k?.trophies ?? 0),
      gold: Number(k?.gold ?? 0),
      food: Number(k?.food ?? 0),
      soldiers: Number(k?.soldiers ?? 0),
      streak: Number(k?.streak ?? 0),
    };
  });

  return response({ ok: true, accounts: enriched });
}

async function adminQuizLeaderboard(req: Request) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const [{ data: accounts, error: aErr }, { data: kingdoms, error: kErr }] =
    await Promise.all([
      db
        .from("game_accounts")
        .select(
          "id, username, display_name, class_name, role, is_active, quiz_total_correct, quiz_total_attempts, last_quiz_at",
        )
        .order("quiz_total_correct", { ascending: false })
        .order("quiz_total_attempts", { ascending: true }),
      db
        .from("kingdoms")
        .select("account_id, name, daily_date, daily_progress, streak, trophies"),
    ]);

  if (aErr) throw aErr;
  if (kErr) throw kErr;

  const today = getTodayTW();
  const kMap = new Map<string, Record<string, unknown>>();
  for (const row of kingdoms || []) {
    kMap.set(String(row.account_id), row);
  }

  const rows = (accounts || []).map((acc) => {
    const k = kMap.get(String(acc.id));
    const totalCorrect = Math.max(0, Math.floor(Number(acc.quiz_total_correct || 0)));
    const totalAttempts = Math.max(
      totalCorrect,
      Math.floor(Number(acc.quiz_total_attempts || 0)),
    );
    const accuracy = totalAttempts > 0
      ? Math.round((totalCorrect / totalAttempts) * 1000) / 10
      : 0;
    const dp = (k?.daily_progress || {}) as Record<string, unknown>;
    const todayCorrect = k && String(k.daily_date || "") === today
      ? Math.max(0, Math.floor(Number(dp.quiz || 0)))
      : 0;
    return {
      id: acc.id,
      username: acc.username,
      display_name: acc.display_name || acc.username,
      class_name: (acc.class_name || "").trim() || "未分班",
      role: acc.role || "student",
      is_active: acc.is_active !== false,
      kingdom_name: k ? String(k.name || "") : "",
      trophies: Number(k?.trophies ?? 0),
      quiz_total_correct: totalCorrect,
      quiz_total_attempts: totalAttempts,
      accuracy,
      today_correct: todayCorrect,
      last_quiz_at: acc.last_quiz_at || null,
    };
  });

  rows.sort((a, b) => {
    if (b.quiz_total_correct !== a.quiz_total_correct) {
      return b.quiz_total_correct - a.quiz_total_correct;
    }
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    return String(a.username).localeCompare(String(b.username));
  });

  return response({
    ok: true,
    today,
    rows,
  });
}


async function adminCreateAccount(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const username = String(body.username ?? "").trim().toLowerCase();
  const displayName = String(body.display_name ?? "").trim().slice(0, 30) || username;
  const className = String(body.class_name ?? "").trim().slice(0, 30);
  const role = parseRole(body.role);
  const initialPassword = String(body.initial_password ?? "");

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return response({ error: "帳號必須為 3～20 個小寫英文、數字或底線" }, 400);
  }

  let salt: string | null = null;
  let passwordHash: string | null = null;
  let mustSetPassword = true;

  if (initialPassword.length > 0) {
    if (initialPassword.length < 6 || initialPassword.length > 128) {
      return response(
        { error: "初始密碼長度必須為 6～128 個字元（或留空讓學生首次登入自行設定）" },
        400,
      );
    }
    salt = hex(randomBytes(16));
    passwordHash = await hashPassword(initialPassword, salt, PASSWORD_ITERATIONS);
    mustSetPassword = false;
  }

  const { data: created, error } = await db
    .from("game_accounts")
    .insert({
      username,
      display_name: displayName,
      class_name: className,
      role,
      password_salt: salt,
      password_hash: passwordHash,
      password_iterations: PASSWORD_ITERATIONS,
      must_set_password: mustSetPassword,
      is_active: true,
    })
    .select(
      "id, username, display_name, class_name, role, must_set_password, is_active, created_at",
    )
    .single();

  if (error) {
    if (error.code === "23505") return response({ error: `帳號「${username}」已存在` }, 409);
    throw error;
  }

  return response({ ok: true, account: created });
}

async function adminBulkCreateAccounts(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const list = body.accounts;
  if (!Array.isArray(list) || list.length === 0) {
    return response({ error: "請提供要建立的帳號清單" }, 400);
  }
  if (list.length > 300) {
    return response({ error: "單次最多批量建立 300 個帳號" }, 400);
  }

  const created: Array<Record<string, unknown>> = [];
  const skipped: Array<{ username: string; reason: string }> = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const username = String(rec.username ?? "").trim().toLowerCase();
    const displayName = String(rec.display_name ?? rec.name ?? "").trim().slice(0, 30) || username;
    const className = String(rec.class_name ?? rec.className ?? "").trim().slice(0, 30);
    const rawRole = String(rec.role ?? "student").trim().toLowerCase();
    const role: AccountRole =
      rawRole === "admin" || rawRole === "管理員"
        ? "admin"
        : rawRole === "teacher" || rawRole === "教師" || rawRole === "老師"
          ? "teacher"
          : "student";
    const initialPassword = String(rec.initial_password ?? rec.password ?? "");

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      skipped.push({ username: username || "(空)", reason: "格式不符（需 3～20 字小寫英文、數字或底線）" });
      continue;
    }
    if (seen.has(username)) {
      skipped.push({ username, reason: "清單內重複帳號" });
      continue;
    }
    seen.add(username);

    let salt: string | null = null;
    let passwordHash: string | null = null;
    let mustSetPassword = true;

    if (initialPassword.length > 0) {
      if (initialPassword.length < 6 || initialPassword.length > 128) {
        skipped.push({ username, reason: "初始密碼長度需為 6～128 字元" });
        continue;
      }
      salt = hex(randomBytes(16));
      passwordHash = await hashPassword(initialPassword, salt, PASSWORD_ITERATIONS);
      mustSetPassword = false;
    }

    const { error } = await db.from("game_accounts").insert({
      username,
      display_name: displayName,
      class_name: className,
      role,
      password_salt: salt,
      password_hash: passwordHash,
      password_iterations: PASSWORD_ITERATIONS,
      must_set_password: mustSetPassword,
      is_active: true,
    });

    if (error) {
      skipped.push({ username, reason: error.code === "23505" ? "帳號已存在" : error.message });
    } else {
      created.push({
        username,
        display_name: displayName,
        class_name: className,
        role,
        must_set_password: mustSetPassword,
      });
    }
  }

  return response({
    ok: true,
    created_count: created.length,
    skipped_count: skipped.length,
    created,
    skipped,
  });
}

async function adminUpdateAccount(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const accountId = String(body.account_id ?? "").trim();
  if (!accountId) return response({ error: "缺少 account_id" }, 400);

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (typeof body.display_name === "string") patch.display_name = body.display_name.trim().slice(0, 30);
  if (typeof body.class_name === "string") patch.class_name = body.class_name.trim().slice(0, 30);
  if (body.role === "admin" || body.role === "teacher" || body.role === "student") {
    if (accountId === admin.account_id && body.role !== "admin") {
      return response({ error: "無法降級自己目前的管理員權限" }, 400);
    }
    patch.role = body.role;
  }
  if (typeof body.is_active === "boolean") {
    if (accountId === admin.account_id && !body.is_active) {
      return response({ error: "無法停用自己目前的管理員帳號" }, 400);
    }
    patch.is_active = body.is_active;
  }

  const { data: updated, error } = await db
    .from("game_accounts")
    .update(patch)
    .eq("id", accountId)
    .select("id, username, display_name, class_name, role, must_set_password, is_active")
    .single();

  if (error) throw error;
  if (patch.is_active === false) await revokeAllSessions(accountId);
  return response({ ok: true, account: updated });
}

async function adminSetPassword(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const accountId = String(body.account_id ?? "").trim();
  const forceFirstLogin = body.force_first_login === true;
  const newPassword = String(body.new_password ?? "");

  if (!accountId) return response({ error: "缺少 account_id" }, 400);

  if (forceFirstLogin) {
    if (accountId === admin.account_id) {
      return response({ error: "請使用「修改密碼」而非清除自己的密碼" }, 400);
    }
    const { error } = await db
      .from("game_accounts")
      .update({
        password_salt: null,
        password_hash: null,
        must_set_password: true,
        updated_at: new Date().toISOString(),
      })
      .eq("id", accountId);
    if (error) throw error;
    await revokeAllSessions(accountId);
    return response({ ok: true, message: "已重設密碼，該帳號下次登入時需重新設定密碼" });
  }

  if (newPassword.length < 6 || newPassword.length > 128) {
    return response({ error: "新密碼長度必須為 6～128 個字元" }, 400);
  }

  const salt = hex(randomBytes(16));
  const passwordHash = await hashPassword(newPassword, salt, PASSWORD_ITERATIONS);

  const { error } = await db
    .from("game_accounts")
    .update({
      password_salt: salt,
      password_hash: passwordHash,
      password_iterations: PASSWORD_ITERATIONS,
      must_set_password: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", accountId);

  if (error) throw error;
  if (accountId !== admin.account_id) await revokeAllSessions(accountId);

  return response({ ok: true, message: "密碼已由管理員修改完成" });
}

async function adminDeleteAccount(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const accountId = String(body.account_id ?? "").trim();
  if (!accountId) return response({ error: "缺少 account_id" }, 400);
  if (accountId === admin.account_id) {
    return response({ error: "無法刪除自己目前的管理員帳號" }, 400);
  }

  await db.from("kingdoms").delete().eq("account_id", accountId);
  const { error } = await db.from("game_accounts").delete().eq("id", accountId);
  if (error) throw error;

  return response({ ok: true, message: "帳號已刪除" });
}

async function adminBulkDeleteAccounts(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  if (!Array.isArray(body.account_ids) || body.account_ids.length === 0) {
    return response({ error: "請選擇要刪除的帳號" }, 400);
  }
  if (body.account_ids.length > 300) {
    return response({ error: "單次最多批量刪除 300 個帳號" }, 400);
  }

  const raw = Array.from(
    new Set(
      body.account_ids
        .map((id) => String(id ?? "").trim())
        .filter(Boolean),
    ),
  );
  const skippedSelf = raw.includes(admin.account_id);
  const ids = raw.filter((id) => id !== admin.account_id);

  if (ids.length === 0) {
    return response({ error: "沒有可刪除的帳號（無法刪除自己的管理員帳號）" }, 400);
  }

  await db.from("kingdoms").delete().in("account_id", ids);
  await db.from("world_players").delete().in("user_id", ids);
  const { data: deleted, error } = await db
    .from("game_accounts")
    .delete()
    .in("id", ids)
    .select("id");
  if (error) throw error;

  return response({
    ok: true,
    deleted_count: (deleted || []).length,
    skipped_self: skippedSelf,
  });
}

async function adminListQuestions(req: Request, body: Record<string, unknown>) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const category = String(body.category ?? "").trim();
  let query = db
    .from("quiz_questions")
    .select("id, category, difficulty, question, options, correct_index, explanation, audio_url, is_active, created_at")
    .order("id", { ascending: false })
    .limit(500);

  if (category && category !== "all") query = query.eq("category", category);

  const [{ data: questions, error }, categories] = await Promise.all([query, getActiveCategories()]);
  if (error) throw error;

  return response({ ok: true, questions: questions || [], categories, total: (questions || []).length });
}

function parseCorrectIndex(raw: unknown, optLen: number): number {
  if (typeof raw === "number" && Number.isInteger(raw)) {
    return raw >= 0 && raw < optLen ? raw : -1;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toUpperCase();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return n >= 0 && n < optLen ? n : -1;
    }
    const letterIdx = "ABCDEF".indexOf(trimmed);
    if (letterIdx >= 0 && letterIdx < optLen) return letterIdx;
  }
  return -1;
}

async function adminImportQuestions(req: Request, body: Record<string, unknown>) {
  const admin = await requireTeacherOrAdmin(req);
  if (admin instanceof Response) return admin;

  const mode = body.mode === "replace" ? "replace" : "append";
  const defaultCategory = String(body.default_category ?? "一般題庫").trim().slice(0, 40) || "一般題庫";
  let rawItems: Array<Record<string, unknown>> = [];

  const payload = body.questions;
  if (Array.isArray(payload)) {
    rawItems = payload.filter((x) => x && typeof x === "object") as Array<Record<string, unknown>>;
  } else if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.questions)) {
      rawItems = obj.questions.filter((x) => x && typeof x === "object") as Array<Record<string, unknown>>;
    } else {
      for (const [catKey, arr] of Object.entries(obj)) {
        if (Array.isArray(arr)) {
          for (const item of arr) {
            if (item && typeof item === "object") {
              rawItems.push({ category: catKey, ...(item as Record<string, unknown>) });
            }
          }
        }
      }
    }
  }

  if (rawItems.length === 0) return response({ error: "找不到可匯入的題目陣列，請確認 JSON 格式" }, 400);
  if (rawItems.length > 2000) return response({ error: "單次最多匯入 2,000 題" }, 400);

  const validRows: Array<Record<string, unknown>> = [];
  const errors: Array<{ index: number; reason: string }> = [];

  rawItems.forEach((item, idx) => {
    const qText = String(item.question ?? item.q ?? "").trim();
    const rawOpts = item.options ?? item.a;
    const opts = Array.isArray(rawOpts) ? rawOpts.map((o) => String(o ?? "").trim()).filter(Boolean) : [];
    const correctIdx = parseCorrectIndex(item.correct_index ?? item.c ?? item.answer, opts.length);
    const explanation = String(item.explanation ?? item.e ?? "").trim();
    const rawAudio = String(item.audio_url ?? item.audio ?? "").trim().slice(0, 300);
    const audioUrl = /^(?:https:\/\/[^\s"'<>]+|audio\/[a-zA-Z0-9._\/-]+)$/.test(rawAudio) ? rawAudio : "";
    const category = String(item.category ?? item.subject ?? defaultCategory).trim().slice(0, 40) || defaultCategory;
    const rawDiff = String(item.difficulty ?? "normal").trim().toLowerCase();
    const difficulty = ["easy", "normal", "hard"].includes(rawDiff) ? rawDiff : "normal";

    if (!qText) {
      errors.push({ index: idx + 1, reason: "缺少題目文字 (question / q)" });
      return;
    }
    if (opts.length < 2 || opts.length > 6) {
      errors.push({ index: idx + 1, reason: "選項數量需為 2～6 個 (options / a)" });
      return;
    }
    if (correctIdx < 0) {
      errors.push({ index: idx + 1, reason: "正確答案索引無效 (correct_index / c / answer)" });
      return;
    }

    validRows.push({
      category,
      difficulty,
      question: qText,
      options: opts,
      correct_index: correctIdx,
      explanation,
      audio_url: audioUrl,
      is_active: true,
      created_by: admin.account_id,
    });
  });

  if (validRows.length === 0) {
    return response({ error: "所有題目格式皆有誤，未匯入任何題目", errors: errors.slice(0, 20) }, 400);
  }

  if (mode === "replace") {
    const { error: delErr } = await db.from("quiz_questions").delete().gte("id", 0);
    if (delErr) throw delErr;
  }

  for (let i = 0; i < validRows.length; i += 200) {
    const { error: insErr } = await db.from("quiz_questions").insert(validRows.slice(i, i + 200));
    if (insErr) throw insErr;
  }

  const categories = await getActiveCategories();
  return response({
    ok: true,
    imported_count: validRows.length,
    skipped_count: errors.length,
    errors: errors.slice(0, 20),
    categories,
  });
}

async function adminDeleteQuestion(req: Request, body: Record<string, unknown>) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const questionId = Number(body.question_id);
  if (!Number.isInteger(questionId) || questionId <= 0) return response({ error: "無效的題目編號" }, 400);

  const { error } = await db.from("quiz_questions").delete().eq("id", questionId);
  if (error) throw error;
  return response({ ok: true });
}

async function adminClearQuestions(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const category = String(body.category ?? "").trim();
  let query = db.from("quiz_questions").delete();
  if (category && category !== "all") query = query.eq("category", category);
  else query = query.gte("id", 0);

  const { error } = await query;
  if (error) throw error;
  return response({ ok: true });
}


async function adminListAnnouncements(req: Request) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const { data, error } = await db
    .from("announcements")
    .select("*")
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return response({ ok: true, announcements: data || [] });
}

async function adminSaveAnnouncement(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const title = String(body.title ?? "").trim();
  if (title.length < 1 || title.length > 80) {
    return response({ error: "公告標題長度必須為 1～80 個字元" }, 400);
  }
  const contentMd = String(body.content_md ?? "").trim();
  if (contentMd.length < 1 || contentMd.length > 10000) {
    return response({ error: "公告內容長度必須為 1～10000 個字元" }, 400);
  }

  const isActive = body.is_active !== false;
  const isPinned = body.is_pinned === true;
  const id = typeof body.id === "string" ? body.id.trim() : "";

  if (id) {
    const nowIso = new Date().toISOString();
    const { data: announcement, error } = await db
      .from("announcements")
      .update({
        title,
        content_md: contentMd,
        is_active: isActive,
        is_pinned: isPinned,
        updated_at: nowIso,
      })
      .eq("id", id)
      .select("*")
      .maybeSingle();
    if (error) throw error;
    if (!announcement) return response({ error: "找不到此公告" }, 404);
    return response({ ok: true, announcement });
  }

  const { data: announcement, error } = await db
    .from("announcements")
    .insert({
      title,
      content_md: contentMd,
      is_active: isActive,
      is_pinned: isPinned,
      created_by: admin.account_id,
    })
    .select("*")
    .single();
  if (error) throw error;
  return response({ ok: true, announcement });
}

async function adminDeleteAnnouncement(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return response({ error: "缺少公告 ID" }, 400);

  const { error } = await db.from("announcements").delete().eq("id", id);
  if (error) throw error;
  return response({ ok: true });
}

async function adminGodUpdateKingdom(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const accountId = typeof body.account_id === "string" ? body.account_id.trim() : "";
  if (!accountId) return response({ error: "缺少 account_id" }, 400);

  if (body.wipe_kingdom === true) {
    const { error: delErr } = await db
      .from("kingdoms")
      .delete()
      .eq("account_id", accountId);
    if (delErr) throw delErr;
    return response({ ok: true, wiped: true });
  }

  const { data: existing, error: kErr } = await db
    .from("kingdoms")
    .select("*")
    .eq("account_id", accountId)
    .maybeSingle();
  if (kErr) throw kErr;
  if (!existing) return response({ error: "該帳號尚未建立王國" }, 404);

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const updates: Record<string, unknown> = {
    last_sync_at: nowIso,
    updated_at: nowIso,
  };

  for (const field of ["food", "gold", "soldiers", "trophies", "streak"] as const) {
    const raw = body[field];
    if (raw !== undefined && raw !== null && raw !== "") {
      const num = Number(raw);
      if (Number.isFinite(num)) {
        updates[field] = Math.max(0, Math.floor(num));
      }
    }
  }

  if (typeof body.shield_minutes === "number" && Number.isFinite(body.shield_minutes)) {
    updates.shield_until =
      body.shield_minutes <= 0
        ? null
        : new Date(nowMs + body.shield_minutes * 60000).toISOString();
  }

  if (body.instant_finish_all === true) {
    const origTiles = ((existing as KingdomRow).tiles || {}) as Record<string, TileData>;
    const nextTiles: Record<string, TileData> = { ...origTiles };
    let changed = false;
    for (const [key, tile] of Object.entries(origTiles)) {
      if (
        tile &&
        typeof tile === "object" &&
        (tile.busy_until || tile.pending_type || tile.pending_lv !== undefined || tile.busy_action)
      ) {
        nextTiles[key] = applyTileCompletion(tile);
        changed = true;
      }
    }
    if (changed) {
      updates.tiles = nextTiles;
    }
  }

  const { data: updated, error: uErr } = await db
    .from("kingdoms")
    .update(updates)
    .eq("account_id", accountId)
    .select("*")
    .single();
  if (uErr) throw uErr;

  return response({ ok: true, kingdom: formatKingdomResponse(updated as KingdomRow) });
}

const VALID_GOD_TILE_TYPES = new Set<TileType>([
  "empty",
  "capital",
  "house",
  "farm",
  "mine",
  "barracks",
  "wall",
  "tower",
]);

async function adminGodEditTile(req: Request, body: Record<string, unknown>) {
  const admin = await requireAdmin(req);
  if (admin instanceof Response) return admin;

  const q = Number(body.q);
  const r = Number(body.r);
  if (!Number.isSafeInteger(q) || !Number.isSafeInteger(r) || !inWorldBounds(q, r)) {
    return response({ error: "無效的六角座標或超出世界邊界" }, 400);
  }
  const tileKey = `${q}_${r}`;

  const rawOwnerId = typeof body.owner_id === "string" ? body.owner_id.trim() : "";
  const isNeutral = rawOwnerId === "" || rawOwnerId === "neutral";
  const ownerId = isNeutral ? null : rawOwnerId;

  let validType: TileType = "empty";
  let clampedLv = 1;
  if (!isNeutral) {
    const rawType = String(body.type ?? "empty").trim() as TileType;
    if (!VALID_GOD_TILE_TYPES.has(rawType)) {
      return response({ error: "無效的建築類型" }, 400);
    }
    validType = rawType;
    const rawLv = Number(body.lv ?? 1);
    clampedLv = Number.isFinite(rawLv) ? Math.max(1, Math.min(5, Math.floor(rawLv))) : 1;
  }

  let targetKingdom: KingdomRow | null = null;
  if (ownerId) {
    const { data: found, error: tErr } = await db
      .from("kingdoms")
      .select("*")
      .eq("account_id", ownerId)
      .maybeSingle();
    if (tErr) throw tErr;
    if (!found) return response({ error: "找不到目標王國" }, 404);
    targetKingdom = found as KingdomRow;
  }

  const { data: allKingdoms, error: allErr } = await db
    .from("kingdoms")
    .select("account_id, tiles");
  if (allErr) throw allErr;

  const nowIso = new Date().toISOString();
  for (const row of allKingdoms || []) {
    const rowAccountId = String(row.account_id);
    if (ownerId && rowAccountId === ownerId) continue;
    const rowTiles = (row.tiles || {}) as Record<string, TileData>;
    if (Object.prototype.hasOwnProperty.call(rowTiles, tileKey)) {
      const nextOwnerTiles = { ...rowTiles };
      delete nextOwnerTiles[tileKey];
      const { error: delErr } = await db
        .from("kingdoms")
        .update({
          tiles: nextOwnerTiles,
          updated_at: nowIso,
        })
        .eq("account_id", rowAccountId);
      if (delErr) throw delErr;
    }
  }

  if (!ownerId) {
    return response({ ok: true, tile_key: tileKey, owner_id: null });
  }

  const nextTiles: Record<string, TileData> = {
    ...((targetKingdom!.tiles || {}) as Record<string, TileData>),
    [tileKey]: {
      type: validType,
      lv: validType === "empty" ? 0 : clampedLv,
    },
  };
  const targetUpdate: Record<string, unknown> = {
    tiles: nextTiles,
    updated_at: nowIso,
  };
  if (validType === "capital") {
    targetUpdate.capital_q = q;
    targetUpdate.capital_r = r;
  }

  const { data: updated, error: uErr } = await db
    .from("kingdoms")
    .update(targetUpdate)
    .eq("account_id", ownerId)
    .select("*")
    .single();
  if (uErr) throw uErr;

  return response({
    ok: true,
    tile_key: tileKey,
    owner_id: ownerId,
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
      case "admin_system_usage": return await adminSystemUsage(req);
      case "admin_quiz_leaderboard": return await adminQuizLeaderboard(req);
      case "admin_list_accounts": return await adminListAccounts(req);
      case "admin_create_account": return await adminCreateAccount(req, body);
      case "admin_bulk_create_accounts": return await adminBulkCreateAccounts(req, body);
      case "admin_update_account": return await adminUpdateAccount(req, body);
      case "admin_set_password": return await adminSetPassword(req, body);
      case "admin_delete_account": return await adminDeleteAccount(req, body);
      case "admin_bulk_delete_accounts": return await adminBulkDeleteAccounts(req, body);
      case "admin_list_questions": return await adminListQuestions(req, body);
      case "admin_import_questions": return await adminImportQuestions(req, body);
      case "admin_delete_question": return await adminDeleteQuestion(req, body);
      case "admin_clear_questions": return await adminClearQuestions(req, body);
      case "admin_list_announcements": return await adminListAnnouncements(req);
      case "admin_save_announcement": return await adminSaveAnnouncement(req, body);
      case "admin_delete_announcement": return await adminDeleteAnnouncement(req, body);
      case "admin_god_update_kingdom": return await adminGodUpdateKingdom(req, body);
      case "admin_god_edit_tile": return await adminGodEditTile(req, body);
      default: return response({ error: `未知的操作：${action}` }, 400);
    }
  } catch (error) {
    console.error("game-admin error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

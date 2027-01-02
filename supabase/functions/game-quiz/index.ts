import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  db,
  corsHeaders,
  response,
  normalizeDaily,
  findSession,
  requireTeacherOrAdmin,
  getStudentAssignments,
  getActiveQuizMeta,
  getActiveCategories,
  type DailyProgress,
  type KingdomRow,
} from "./core.ts";
import {
  syncKingdomResources,
  formatKingdomResponse,
  ensureKingdom,
} from "./kingdom.ts";

// ============================================================
// 六角王國 HEX REALM — game-quiz Edge Function
// 負責：題庫抽題/離線打包、答題記錄與批次上傳、錯題統計、班級作業與獎勵、教師派題
// ============================================================

async function incrementAccountQuizStats(
  accountId: string,
  addAttempts: number,
  addCorrect: number,
  nowIso: string,
) {
  if (addAttempts <= 0 && addCorrect <= 0) return;
  const { data: acc, error: selErr } = await db
    .from("game_accounts")
    .select("quiz_total_attempts, quiz_total_correct")
    .eq("id", accountId)
    .maybeSingle();
  if (selErr || !acc) return;

  const prevAttempts = Math.max(0, Math.floor(Number(acc.quiz_total_attempts || 0)));
  const prevCorrect = Math.max(0, Math.floor(Number(acc.quiz_total_correct || 0)));
  const nextCorrect = prevCorrect + Math.max(0, Math.floor(addCorrect));
  const nextAttempts = Math.max(
    nextCorrect,
    prevAttempts + Math.max(0, Math.floor(addAttempts)),
  );
  await db
    .from("game_accounts")
    .update({
      quiz_total_correct: nextCorrect,
      quiz_total_attempts: nextAttempts,
      last_quiz_at: nowIso,
    })
    .eq("id", accountId);
}


async function getQuestions(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const category = String(body.category ?? "").trim();
  const count = Math.min(20, Math.max(1, Math.floor(Number(body.count ?? 3))));

  let query = db
    .from("quiz_questions")
    .select("id, category, difficulty, question, options, correct_index, explanation, audio_url")
    .eq("is_active", true);

  if (category && category !== "all") {
    query = query.eq("category", category);
  }

  let { data: rows, error } = await query;
  if (error) throw error;

  if ((!rows || rows.length === 0) && category && category !== "all") {
    const fallback = await db
      .from("quiz_questions")
      .select("id, category, difficulty, question, options, correct_index, explanation, audio_url")
      .eq("is_active", true);
    if (fallback.error) throw fallback.error;
    rows = fallback.data;
  }

  if (!rows || rows.length === 0) {
    return response(
      { error: "目前題庫中沒有任何題目，請管理員先於後台匯入題庫 JSON。" },
      404,
    );
  }

  const pool = rows.slice();
  const selected = [];
  while (selected.length < count) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    selected.push(...pool.slice(0, Math.min(pool.length, count - selected.length)));
  }

  const categories = await getActiveCategories();
  return response({ ok: true, questions: selected, categories });
}

async function getQuizBundle(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const clientVer = String(body.client_version ?? "").trim();
  const meta = await getActiveQuizMeta();
  if (clientVer && clientVer === meta.quiz_version) {
    return response({
      ok: true,
      up_to_date: true,
      quiz_version: meta.quiz_version,
      categories: meta.categories,
    });
  }

  const { data: rows, error } = await db
    .from("quiz_questions")
    .select("id, category, difficulty, question, options, correct_index, explanation, audio_url")
    .eq("is_active", true)
    .order("id", { ascending: true });
  if (error) throw error;

  return response({
    ok: true,
    up_to_date: false,
    quiz_version: meta.quiz_version,
    categories: meta.categories,
    questions: rows || [],
  });
}


async function recordQuizAttempt(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const questionId = Number(body.question_id);
  const correct = body.correct === true;

  if (Number.isInteger(questionId) && questionId > 0) {
    const { data: q, error: qErr } = await db
      .from("quiz_questions")
      .select("id, category, attempts, correct_count")
      .eq("id", questionId)
      .maybeSingle();

    if (qErr) throw qErr;

    if (q) {
      const nextAttempts = Math.max(0, Math.floor(Number(q.attempts || 0))) + 1;
      const nextCorrect = Math.max(0, Math.floor(Number(q.correct_count || 0))) + (correct ? 1 : 0);

      const { error: uErr } = await db
        .from("quiz_questions")
        .update({ attempts: nextAttempts, correct_count: nextCorrect })
        .eq("id", q.id);
      if (uErr) throw uErr;

      if (correct && session.class_name) {
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();
        const { data: classAssignments, error: caErr } = await db
          .from("class_assignments")
          .select("id, category, due_at")
          .eq("class_name", session.class_name)
          .eq("is_active", true);
        if (caErr) throw caErr;

        const matching = (classAssignments || []).filter((a) => {
          const notExpired = !a.due_at || Date.parse(String(a.due_at)) > nowMs;
          const catMatch = a.category === "all" || a.category === q.category;
          return notExpired && catMatch;
        });

        if (matching.length > 0) {
          const matchingIds = matching.map((a) => String(a.id));
          const { data: existingProg, error: epErr } = await db
            .from("assignment_progress")
            .select("assignment_id, correct_count, claimed_at")
            .eq("account_id", session.account_id)
            .in("assignment_id", matchingIds);
          if (epErr) throw epErr;

          const progMap = new Map<string, { correct_count: number; claimed_at: string | null }>();
          for (const p of existingProg || []) {
            progMap.set(String(p.assignment_id), {
              correct_count: Math.max(0, Math.floor(Number(p.correct_count || 0))),
              claimed_at: p.claimed_at ? String(p.claimed_at) : null,
            });
          }

          const upsertRows = matching.map((a) => {
            const existing = progMap.get(String(a.id));
            return {
              assignment_id: a.id,
              account_id: session.account_id,
              correct_count: (existing?.correct_count ?? 0) + 1,
              claimed_at: existing?.claimed_at ?? null,
              updated_at: nowIso,
            };
          });

          const { error: upErr } = await db
            .from("assignment_progress")
            .upsert(upsertRows, { onConflict: "assignment_id,account_id" });
          if (upErr) throw upErr;
        }
      }
    }
  }

  const nowIsoAttempt = new Date().toISOString();
  await incrementAccountQuizStats(session.account_id, 1, correct ? 1 : 0, nowIsoAttempt);

  let updatedKingdom: KingdomRow | null = null;
  if (correct) {
    const rawKingdom = await ensureKingdom(session);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const daily = normalizeDaily(rawKingdom);
    const nextDailyProgress: DailyProgress = {
      ...daily.daily_progress,
      quiz: daily.daily_progress.quiz + 1,
    };
    const { data: kUpd, error: kErr } = await db
      .from("kingdoms")
      .update({
        daily_date: daily.daily_date,
        daily_progress: nextDailyProgress,
        updated_at: nowIso,
      })
      .eq("account_id", session.account_id)
      .select("*")
      .single();
    if (kErr) throw kErr;
    updatedKingdom = kUpd as KingdomRow;
  }

  const assignments = await getStudentAssignments(session.account_id, session.class_name);
  return response({
    ok: true,
    assignments,
    ...(updatedKingdom ? { kingdom: formatKingdomResponse(updatedKingdom) } : {}),
  });
}

async function recordQuizAttemptsBatch(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const rawAttempts = Array.isArray(body.attempts) ? body.attempts.slice(0, 50) : [];
  if (rawAttempts.length === 0) {
    return response({ ok: true, recorded: 0 });
  }

  // 依題目 ID 彙總作答次數與答對次數
  const statsById = new Map<number, { total: number; correct: number }>();
  let totalCorrect = 0;
  for (const item of rawAttempts) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const qid = Number(obj.question_id);
    const ok = obj.correct === true;
    if (ok) totalCorrect++;
    if (Number.isInteger(qid) && qid > 0) {
      const prev = statsById.get(qid) || { total: 0, correct: 0 };
      prev.total++;
      if (ok) prev.correct++;
      statsById.set(qid, prev);
    }
  }

  const qids = Array.from(statsById.keys());
  const correctByCategory = new Map<string, number>();

  if (qids.length > 0) {
    const { data: qRows, error: qErr } = await db
      .from("quiz_questions")
      .select("id, category, attempts, correct_count")
      .in("id", qids);
    if (qErr) throw qErr;

    const updates = [];
    for (const q of qRows || []) {
      const s = statsById.get(Number(q.id));
      if (!s) continue;
      const nextAttempts = Math.max(0, Math.floor(Number(q.attempts || 0))) + s.total;
      const nextCorrect = Math.max(0, Math.floor(Number(q.correct_count || 0))) + s.correct;
      updates.push(
        db
          .from("quiz_questions")
          .update({ attempts: nextAttempts, correct_count: nextCorrect })
          .eq("id", q.id),
      );
      if (s.correct > 0) {
        const cat = String(q.category || "all");
        correctByCategory.set(cat, (correctByCategory.get(cat) || 0) + s.correct);
      }
    }
    if (updates.length > 0) {
      await Promise.all(updates);
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  await incrementAccountQuizStats(
    session.account_id,
    rawAttempts.length,
    totalCorrect,
    nowIso,
  );

  // 一次批次更新符合的班級作業進度
  if (totalCorrect > 0 && session.class_name) {
    const { data: classAssignments, error: caErr } = await db
      .from("class_assignments")
      .select("id, category, due_at")
      .eq("class_name", session.class_name)
      .eq("is_active", true);
    if (caErr) throw caErr;

    const matchedDelta = new Map<string, number>();
    for (const a of classAssignments || []) {
      if (a.due_at && Date.parse(String(a.due_at)) <= nowMs) continue;
      const delta = a.category === "all"
        ? totalCorrect
        : (correctByCategory.get(String(a.category)) || 0);
      if (delta > 0) {
        matchedDelta.set(String(a.id), delta);
      }
    }

    if (matchedDelta.size > 0) {
      const matchingIds = Array.from(matchedDelta.keys());
      const { data: existingProg, error: epErr } = await db
        .from("assignment_progress")
        .select("assignment_id, correct_count, claimed_at")
        .eq("account_id", session.account_id)
        .in("assignment_id", matchingIds);
      if (epErr) throw epErr;

      const progMap = new Map<string, { correct_count: number; claimed_at: string | null }>();
      for (const p of existingProg || []) {
        progMap.set(String(p.assignment_id), {
          correct_count: Math.max(0, Math.floor(Number(p.correct_count || 0))),
          claimed_at: p.claimed_at ? String(p.claimed_at) : null,
        });
      }

      const upsertRows = matchingIds.map((aid) => {
        const existing = progMap.get(aid);
        return {
          assignment_id: aid,
          account_id: session.account_id,
          correct_count: (existing?.correct_count ?? 0) + (matchedDelta.get(aid) || 0),
          claimed_at: existing?.claimed_at ?? null,
          updated_at: nowIso,
        };
      });

      const { error: upErr } = await db
        .from("assignment_progress")
        .upsert(upsertRows, { onConflict: "assignment_id,account_id" });
      if (upErr) throw upErr;
    }
  }

  // 一次批次累加每日答題任務進度
  let updatedKingdom: KingdomRow | null = null;
  if (totalCorrect > 0) {
    const rawKingdom = await ensureKingdom(session);
    const daily = normalizeDaily(rawKingdom);
    const nextDailyProgress: DailyProgress = {
      ...daily.daily_progress,
      quiz: daily.daily_progress.quiz + totalCorrect,
    };
    const { data: kUpd, error: kErr } = await db
      .from("kingdoms")
      .update({
        daily_date: daily.daily_date,
        daily_progress: nextDailyProgress,
        updated_at: nowIso,
      })
      .eq("account_id", session.account_id)
      .select("*")
      .single();
    if (kErr) throw kErr;
    updatedKingdom = kUpd as KingdomRow;
  }

  const assignments = await getStudentAssignments(session.account_id, session.class_name);
  return response({
    ok: true,
    recorded: rawAttempts.length,
    assignments,
    ...(updatedKingdom ? { kingdom: formatKingdomResponse(updatedKingdom) } : {}),
  });
}


async function getQuizStats(req: Request) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const { data: questions, error } = await db
    .from("quiz_questions")
    .select("id, category, difficulty, question, attempts, correct_count")
    .eq("is_active", true);
  if (error) throw error;

  const rows = questions || [];
  let totalAttempts = 0;
  let totalCorrect = 0;

  const attempted: Array<{
    id: number;
    category: string;
    difficulty: string;
    question: string;
    attempts: number;
    correct_count: number;
    accuracy: number;
  }> = [];

  for (const q of rows) {
    const attempts = Math.max(0, Math.floor(Number(q.attempts || 0)));
    const correctCount = Math.max(0, Math.floor(Number(q.correct_count || 0)));
    totalAttempts += attempts;
    totalCorrect += correctCount;
    if (attempts > 0) {
      attempted.push({
        id: Number(q.id),
        category: String(q.category || ""),
        difficulty: String(q.difficulty || "normal"),
        question: String(q.question || ""),
        attempts,
        correct_count: correctCount,
        accuracy: Math.round((correctCount / attempts) * 10000) / 10000,
      });
    }
  }

  attempted.sort((a, b) => a.accuracy - b.accuracy || b.attempts - a.attempts);

  return response({
    ok: true,
    total_questions: rows.length,
    total_attempts: totalAttempts,
    total_correct: totalCorrect,
    overall_accuracy:
      totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 10000) / 10000 : 0,
    hardest_questions: attempted.slice(0, 30),
  });
}

async function getMyAssignments(req: Request) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const assignments = await getStudentAssignments(session.account_id, session.class_name);
  return response({ ok: true, assignments });
}

async function claimAssignmentReward(req: Request, body: Record<string, unknown>) {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);

  const assignmentId = String(body.assignment_id ?? "").trim();
  if (!assignmentId) return response({ error: "缺少 assignment_id" }, 400);

  const { data: assignment, error: aErr } = await db
    .from("class_assignments")
    .select(
      "id, class_name, title, target_correct, reward_food, reward_gold, reward_soldiers, is_active",
    )
    .eq("id", assignmentId)
    .maybeSingle();
  if (aErr) throw aErr;
  if (!assignment || !assignment.is_active) {
    return response({ error: "找不到此進行中的作業" }, 404);
  }
  if (assignment.class_name !== session.class_name) {
    return response({ error: "此作業不屬於您的班級" }, 403);
  }

  const { data: progress, error: pErr } = await db
    .from("assignment_progress")
    .select("assignment_id, account_id, correct_count, claimed_at")
    .eq("assignment_id", assignmentId)
    .eq("account_id", session.account_id)
    .maybeSingle();
  if (pErr) throw pErr;

  const targetCorrect = Math.max(1, Math.floor(Number(assignment.target_correct || 1)));
  const currentCorrect = Math.max(0, Math.floor(Number(progress?.correct_count || 0)));
  if (!progress || currentCorrect < targetCorrect) {
    return response({ error: "尚未達成作業目標題數，無法領取獎勵" }, 400);
  }
  if (progress.claimed_at) {
    return response({ error: "此作業獎勵已領取過" }, 409);
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const { data: claimedRows, error: claimErr } = await db
    .from("assignment_progress")
    .update({ claimed_at: nowIso, updated_at: nowIso })
    .eq("assignment_id", assignmentId)
    .eq("account_id", session.account_id)
    .is("claimed_at", null)
    .select("assignment_id");
  if (claimErr) throw claimErr;
  if (!claimedRows || claimedRows.length === 0) {
    return response({ error: "此作業獎勵已領取過" }, 409);
  }

  const rawKingdom = await ensureKingdom(session);
  const { kingdom, stats } = syncKingdomResources(rawKingdom, nowMs, true);

  const rewardFood = Math.max(0, Math.floor(Number(assignment.reward_food || 0)));
  const rewardGold = Math.max(0, Math.floor(Number(assignment.reward_gold || 0)));
  const rewardSoldiers = Math.max(0, Math.floor(Number(assignment.reward_soldiers || 0)));

  const nextFood = Math.min(Math.max(kingdom.food, stats.foodCap), kingdom.food + rewardFood);
  const nextGold = Math.min(Math.max(kingdom.gold, stats.goldCap), kingdom.gold + rewardGold);
  const nextSoldiers = Math.min(
    Math.max(kingdom.soldiers, stats.popCap),
    kingdom.soldiers + rewardSoldiers,
  );

  const { data: updatedKingdom, error: kErr } = await db
    .from("kingdoms")
    .update({
      food: nextFood,
      gold: nextGold,
      soldiers: nextSoldiers,
      last_sync_at: nowIso,
      updated_at: nowIso,
    })
    .eq("account_id", session.account_id)
    .select("*")
    .single();
  if (kErr) throw kErr;

  const assignments = await getStudentAssignments(session.account_id, session.class_name);
  return response({
    ok: true,
    kingdom: formatKingdomResponse(updatedKingdom as KingdomRow),
    assignments,
  });
}

async function teacherListAssignments(req: Request, body: Record<string, unknown>) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const isTeacher = actor.role === "teacher";
  const requestedClass = String(body.class_name ?? "").trim();
  const scopedClass = isTeacher
    ? actor.class_name
    : requestedClass && requestedClass !== "all"
      ? requestedClass
      : "";

  if (isTeacher && !scopedClass) {
    return response({ ok: true, assignments: [], available_classes: [] });
  }

  let assignQuery = db
    .from("class_assignments")
    .select(
      "id, class_name, title, category, target_correct, reward_food, reward_gold, reward_soldiers, due_at, is_active, created_by, created_at",
    )
    .eq("is_active", true)
    .order("created_at", { ascending: false });
  if (scopedClass) assignQuery = assignQuery.eq("class_name", scopedClass);

  let studentsQuery = db
    .from("game_accounts")
    .select("id, username, display_name, class_name")
    .eq("role", "student")
    .eq("is_active", true)
    .order("username", { ascending: true });
  if (isTeacher) studentsQuery = studentsQuery.eq("class_name", scopedClass);

  const [{ data: assignments, error: aErr }, { data: allStudents, error: sErr }] = await Promise.all([
    assignQuery,
    studentsQuery,
  ]);
  if (aErr) throw aErr;
  if (sErr) throw sErr;

  const classSet = new Set<string>();
  const studentsByClass = new Map<
    string,
    Array<{ id: string; username: string; display_name: string }>
  >();

  for (const s of allStudents || []) {
    const cls = String(s.class_name || "").trim();
    if (!cls) continue;
    classSet.add(cls);
    const list = studentsByClass.get(cls) || [];
    list.push({
      id: String(s.id),
      username: String(s.username || ""),
      display_name: String(s.display_name || s.username || ""),
    });
    studentsByClass.set(cls, list);
  }
  for (const a of assignments || []) {
    const cls = String(a.class_name || "").trim();
    if (cls) classSet.add(cls);
  }

  const assignmentIds = (assignments || []).map((a) => String(a.id));
  const progressByKey = new Map<string, { correct_count: number; claimed_at: string | null }>();

  if (assignmentIds.length > 0) {
    const { data: progRows, error: pErr } = await db
      .from("assignment_progress")
      .select("assignment_id, account_id, correct_count, claimed_at")
      .in("assignment_id", assignmentIds);
    if (pErr) throw pErr;
    for (const p of progRows || []) {
      progressByKey.set(`${p.assignment_id}:${p.account_id}`, {
        correct_count: Math.max(0, Math.floor(Number(p.correct_count || 0))),
        claimed_at: p.claimed_at ? String(p.claimed_at) : null,
      });
    }
  }

  const enriched = (assignments || []).map((a) => {
    const cls = String(a.class_name || "").trim();
    const targetCorrect = Math.max(1, Math.floor(Number(a.target_correct || 1)));
    const classStudents = studentsByClass.get(cls) || [];
    let completedCount = 0;

    const students = classStudents
      .map((s) => {
        const prog = progressByKey.get(`${a.id}:${s.id}`);
        const correctCount = prog?.correct_count ?? 0;
        const completed = correctCount >= targetCorrect;
        if (completed) completedCount += 1;
        return {
          id: s.id,
          username: s.username,
          display_name: s.display_name,
          correct_count: correctCount,
          completed,
          claimed: Boolean(prog?.claimed_at),
        };
      })
      .sort(
        (x, y) =>
          Number(y.completed) - Number(x.completed) ||
          y.correct_count - x.correct_count ||
          x.username.localeCompare(y.username),
      );

    return {
      ...a,
      target_correct: targetCorrect,
      reward_food: Math.max(0, Math.floor(Number(a.reward_food || 0))),
      reward_gold: Math.max(0, Math.floor(Number(a.reward_gold || 0))),
      reward_soldiers: Math.max(0, Math.floor(Number(a.reward_soldiers || 0))),
      students,
      completed_count: completedCount,
      total_students: students.length,
    };
  });

  const availableClasses = isTeacher
    ? [scopedClass]
    : Array.from(classSet).sort((a, b) => a.localeCompare(b));

  return response({
    ok: true,
    assignments: enriched,
    available_classes: availableClasses,
  });
}

async function teacherCreateAssignment(req: Request, body: Record<string, unknown>) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const title = String(body.title ?? "").trim();
  if (title.length < 1 || title.length > 60) {
    return response({ error: "作業標題長度必須為 1～60 個字元" }, 400);
  }

  const className =
    actor.role === "teacher"
      ? actor.class_name.trim()
      : String(body.class_name ?? "").trim().slice(0, 30);
  if (!className) {
    return response({ error: "請指定班級名稱（class_name）" }, 400);
  }

  const category = String(body.category ?? "all").trim().slice(0, 40) || "all";

  const targetCorrect = Math.floor(Number(body.target_correct));
  if (!Number.isFinite(targetCorrect) || targetCorrect < 1 || targetCorrect > 200) {
    return response({ error: "目標答對題數必須為 1～200 的整數" }, 400);
  }

  const rewardFood =
    body.reward_food === undefined || body.reward_food === ""
      ? 0
      : Math.floor(Number(body.reward_food));
  if (!Number.isFinite(rewardFood) || rewardFood < 0 || rewardFood > 2000) {
    return response({ error: "糧食獎勵必須為 0～2000 的整數" }, 400);
  }

  const rewardGold =
    body.reward_gold === undefined || body.reward_gold === ""
      ? 0
      : Math.floor(Number(body.reward_gold));
  if (!Number.isFinite(rewardGold) || rewardGold < 0 || rewardGold > 2000) {
    return response({ error: "金幣獎勵必須為 0～2000 的整數" }, 400);
  }

  const rewardSoldiers =
    body.reward_soldiers === undefined || body.reward_soldiers === ""
      ? 0
      : Math.floor(Number(body.reward_soldiers));
  if (!Number.isFinite(rewardSoldiers) || rewardSoldiers < 0 || rewardSoldiers > 100) {
    return response({ error: "士兵獎勵必須為 0～100 的整數" }, 400);
  }

  let dueAt: string | null = null;
  if (body.due_at !== undefined && body.due_at !== null && String(body.due_at).trim() !== "") {
    const parsedMs = Date.parse(String(body.due_at).trim());
    if (!Number.isFinite(parsedMs)) {
      return response({ error: "截止時間格式無效" }, 400);
    }
    dueAt = new Date(parsedMs).toISOString();
  }

  const { data: assignment, error } = await db
    .from("class_assignments")
    .insert({
      class_name: className,
      title,
      category,
      target_correct: targetCorrect,
      reward_food: rewardFood,
      reward_gold: rewardGold,
      reward_soldiers: rewardSoldiers,
      due_at: dueAt,
      is_active: true,
      created_by: actor.account_id,
    })
    .select("*")
    .single();
  if (error) throw error;

  return response({ ok: true, assignment });
}

async function teacherDeleteAssignment(req: Request, body: Record<string, unknown>) {
  const actor = await requireTeacherOrAdmin(req);
  if (actor instanceof Response) return actor;

  const assignmentId = String(body.assignment_id ?? "").trim();
  if (!assignmentId) return response({ error: "缺少 assignment_id" }, 400);

  const { data: existing, error: fErr } = await db
    .from("class_assignments")
    .select("id, class_name")
    .eq("id", assignmentId)
    .maybeSingle();
  if (fErr) throw fErr;
  if (!existing) return response({ error: "找不到此作業" }, 404);

  if (actor.role === "teacher" && existing.class_name !== actor.class_name) {
    return response({ error: "權限不足，僅能刪除自己班級的作業" }, 403);
  }

  const { error } = await db.from("class_assignments").delete().eq("id", assignmentId);
  if (error) throw error;

  return response({ ok: true });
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
      case "get_questions": return await getQuestions(req, body);
      case "get_quiz_bundle": return await getQuizBundle(req, body);
      case "record_quiz_attempt": return await recordQuizAttempt(req, body);
      case "record_quiz_attempts_batch": return await recordQuizAttemptsBatch(req, body);
      case "get_quiz_stats": return await getQuizStats(req);
      case "get_my_assignments": return await getMyAssignments(req);
      case "claim_assignment_reward": return await claimAssignmentReward(req, body);
      case "teacher_list_assignments": return await teacherListAssignments(req, body);
      case "teacher_create_assignment": return await teacherCreateAssignment(req, body);
      case "teacher_delete_assignment": return await teacherDeleteAssignment(req, body);
      default: return response({ error: `未知的操作：${action}` }, 400);
    }
  } catch (error) {
    console.error("game-quiz error:", error);
    return response({ error: "伺服器發生錯誤，請稍後再試" }, 500);
  }
});

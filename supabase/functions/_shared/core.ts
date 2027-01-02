import { createClient } from "npm:@supabase/supabase-js@2";

// ============================================================
// 六角王國 HEX REALM — 共用核心模組 (DB / CORS / 認證 / 雜湊 / 基礎查詢)
// 原始檔位於 supabase/functions/_shared/core.ts
// ============================================================

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

if (!SUPABASE_URL || !SERVICE_KEY) {
  throw new Error("Missing Supabase environment variables");
}

export const db = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-game-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const PASSWORD_ITERATIONS = 310000;
export const SESSION_DAYS = 30;

export type TerrainType = "water" | "wheat" | "gold_vein" | "forest" | "grass";
export type TileType =
  | "capital"
  | "house"
  | "farm"
  | "mine"
  | "barracks"
  | "wall"
  | "tower"
  | "empty"
  | "expanding";

export interface TileData {
  type: TileType;
  lv: number;
  busy_until?: string;
  pending_type?: TileType;
  pending_lv?: number;
  busy_action?: "expand" | "build" | "upgrade";
}

export interface DailyProgress {
  quiz: number;
  expand: number;
  build_upg: number;
  claimed: string[];
}

export interface KingdomRow {
  account_id: string;
  name: string;
  banner_color: string;
  capital_q: number;
  capital_r: number;
  food: number;
  gold: number;
  soldiers: number;
  trophies: number;
  streak: number;
  tiles: Record<string, TileData>;
  last_sync_at: string;
  shield_until: string | null;
  title?: string | null;
  unlocked_titles?: string[] | null;
  owned_skins?: string[] | null;
  equipped_capital_skin?: string | null;
  daily_date?: string | null;
  daily_progress?: DailyProgress | null;
  created_at?: string;
  updated_at?: string;
}

export function getTodayTW(): string {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
}

export function normalizeDaily(kingdom: KingdomRow): {
  daily_date: string;
  daily_progress: DailyProgress;
  changed: boolean;
} {
  const today = getTodayTW();
  if (kingdom.daily_date !== today) {
    return {
      daily_date: today,
      daily_progress: { quiz: 0, expand: 0, build_upg: 0, claimed: [] },
      changed: true,
    };
  }
  const raw =
    kingdom.daily_progress && typeof kingdom.daily_progress === "object"
      ? kingdom.daily_progress
      : ({} as Partial<DailyProgress>);
  return {
    daily_date: today,
    daily_progress: {
      quiz: Math.max(0, Math.floor(Number(raw.quiz || 0))),
      expand: Math.max(0, Math.floor(Number(raw.expand || 0))),
      build_upg: Math.max(0, Math.floor(Number(raw.build_upg || 0))),
      claimed: Array.isArray(raw.claimed) ? raw.claimed.map(String) : [],
    },
    changed: false,
  };
}

// Legacy titles replaced by dynamic rank tier system

export function response(data: unknown, status = 200) {
  const body = JSON.stringify(data);
  const byteLen = new TextEncoder().encode(body).byteLength;
  db.rpc("record_api_usage", { p_bytes: byteLen }).then(() => {}, () => {});
  return new Response(body, {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function fromHex(value: string): Uint8Array {
  if (!/^(?:[a-f0-9]{2})+$/i.test(value)) {
    throw new Error("Invalid hexadecimal value");
  }
  return new Uint8Array(
    value.match(/.{2}/g)!.map((x) => parseInt(x, 16)),
  );
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function generateInviteCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hex(new Uint8Array(digest));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

export async function hashPassword(
  password: string,
  saltHex: string,
  iterations: number,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: fromHex(saltHex),
      iterations,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}


export type AccountRole = "admin" | "teacher" | "student";

export function parseRole(raw: unknown): AccountRole {
  return raw === "admin" ? "admin" : raw === "teacher" ? "teacher" : "student";
}

export interface SessionInfo {
  account_id: string;
  username: string;
  display_name: string;
  class_name: string;
  role: AccountRole;
  session_id: string;
}

export function getSessionToken(req: Request): string | null {
  const token = req.headers.get("x-game-session");
  if (!token || !/^[a-f0-9]{64}$/i.test(token)) return null;
  return token;
}

export async function findSession(req: Request): Promise<SessionInfo | null> {
  const token = getSessionToken(req);
  if (!token) return null;

  const tokenHash = await sha256(token);
  const { data: session, error } = await db
    .from("game_sessions")
    .select("id, account_id, expires_at, revoked_at")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) throw error;
  if (!session) return null;

  const { data: account, error: accountError } = await db
    .from("game_accounts")
    .select("id, username, display_name, class_name, role, is_active, must_set_password")
    .eq("id", session.account_id)
    .maybeSingle();

  if (accountError) throw accountError;
  if (!account || !account.is_active || account.must_set_password) return null;

  return {
    account_id: account.id,
    username: account.username,
    display_name: account.display_name || account.username,
    class_name: account.class_name || "",
    role: parseRole(account.role),
    session_id: session.id,
  };
}

export async function createSession(accountId: string) {
  const token = hex(randomBytes(32));
  const tokenHash = await sha256(token);
  const expiresAt = new Date(
    Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const { error } = await db.from("game_sessions").insert({
    account_id: accountId,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  if (error) throw error;
  return { token, expires_at: expiresAt };
}

export async function revokeAllSessions(accountId: string) {
  const { error } = await db
    .from("game_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("account_id", accountId)
    .is("revoked_at", null);
  if (error) throw error;
}

export async function requireAdmin(req: Request): Promise<SessionInfo | Response> {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  if (session.role !== "admin") {
    return response({ error: "權限不足，僅管理員可執行此操作" }, 403);
  }
  return session;
}

export async function requireTeacherOrAdmin(req: Request): Promise<SessionInfo | Response> {
  const session = await findSession(req);
  if (!session) return response({ error: "登入已失效，請重新登入" }, 401);
  if (session.role !== "admin" && session.role !== "teacher") {
    return response({ error: "權限不足，僅教師或管理員可執行此操作" }, 403);
  }
  return session;
}

export async function getStudentAssignments(accountId: string, className: string) {
  const cls = String(className || "").trim();
  if (!cls) return [];

  const [{ data: assignments, error: aErr }, { data: progressRows, error: pErr }] = await Promise.all([
    db
      .from("class_assignments")
      .select(
        "id, class_name, title, category, target_correct, reward_food, reward_gold, reward_soldiers, due_at, created_at",
      )
      .eq("class_name", cls)
      .eq("is_active", true)
      .order("created_at", { ascending: false }),
    db
      .from("assignment_progress")
      .select("assignment_id, correct_count, claimed_at")
      .eq("account_id", accountId),
  ]);

  if (aErr) throw aErr;
  if (pErr) throw pErr;

  const progressMap = new Map<string, { correct_count: number; claimed_at: string | null }>();
  for (const p of progressRows || []) {
    progressMap.set(String(p.assignment_id), {
      correct_count: Math.max(0, Math.floor(Number(p.correct_count || 0))),
      claimed_at: p.claimed_at ? String(p.claimed_at) : null,
    });
  }

  return (assignments || []).map((a) => {
    const prog = progressMap.get(String(a.id));
    const targetCorrect = Math.max(1, Math.floor(Number(a.target_correct || 1)));
    const correctCount = prog?.correct_count ?? 0;
    const claimedAt = prog?.claimed_at ?? null;
    const completed = correctCount >= targetCorrect;
    return {
      id: a.id,
      class_name: a.class_name,
      title: a.title,
      category: a.category,
      target_correct: targetCorrect,
      reward_food: Math.max(0, Math.floor(Number(a.reward_food || 0))),
      reward_gold: Math.max(0, Math.floor(Number(a.reward_gold || 0))),
      reward_soldiers: Math.max(0, Math.floor(Number(a.reward_soldiers || 0))),
      due_at: a.due_at ?? null,
      correct_count: correctCount,
      claimed_at: claimedAt,
      completed,
      can_claim: completed && !claimedAt,
    };
  });
}

export async function getRecentAttacksAgainst(accountId: string) {
  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("battle_logs")
    .select("*")
    .eq("defender_id", accountId)
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(3);
  if (error) throw error;
  return data || [];
}

export async function getActiveAnnouncements() {
  const { data, error } = await db
    .from("announcements")
    .select("id, title, content_md, is_pinned, created_at, updated_at")
    .eq("is_active", true)
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data || [];
}

export function countPendingGuildProposals(guilds: { my_guilds?: Array<Record<string, unknown>> }): number {
  let count = 0;
  for (const g of guilds.my_guilds || []) {
    const proposals = Array.isArray(g.proposals)
      ? (g.proposals as Array<Record<string, unknown>>)
      : [];
    for (const p of proposals) {
      if (p.status === "pending" && !p.my_approved) {
        count += 1;
      }
    }
  }
  return count;
}

export async function getActiveQuizMeta(): Promise<{ categories: string[]; quiz_version: string; count: number }> {
  const { data, error } = await db
    .from("quiz_questions")
    .select("id, category")
    .eq("is_active", true);
  if (error) throw error;
  const set = new Set<string>();
  let count = 0;
  let maxId = 0;
  let idHash = 0;
  for (const row of data || []) {
    count++;
    const id = Number(row.id || 0);
    if (id > maxId) maxId = id;
    idHash = (idHash + id * 31) % 2147483647;
    if (row.category) set.add(String(row.category));
  }
  const categories = Array.from(set).sort();
  return {
    categories,
    count,
    quiz_version: `v2_${count}_${maxId}_${idHash}`,
  };
}

export async function getActiveCategories(): Promise<string[]> {
  const meta = await getActiveQuizMeta();
  return meta.categories;
}


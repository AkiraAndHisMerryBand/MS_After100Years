import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export const DEVICE_IDS = ["tablet-01", "tablet-02", "tablet-03"] as const;
const COOKIE_NAME = "device_session";
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const privateHeaders = { "Cache-Control": "no-store" };

export function apiError(status: number, code: string, message: string) {
  return NextResponse.json({ success: false, data: null, error: { code, message } },
    { status, headers: privateHeaders });
}

export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data, error: null },
    { status, headers: privateHeaders });
}

function tokenHash(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export async function registerDevice(request: NextRequest) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return apiError(415, "UNSUPPORTED_MEDIA_TYPE", "JSONを送信してください");
  }
  const body = await request.json().catch(() => null);
  const token: unknown = body?.registration_token;
  if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) {
    return apiError(400, "INVALID_REGISTRATION_REQUEST", "登録トークンの形式が不正です");
  }

  const session = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_SECONDS * 1_000);

  try {
    // A conditional update consumes the token and replaces the session together.
    const { data, error } = await supabase.from("devices").update({
      registration_token_hash: null,
      session_token_hash: tokenHash(session),
      session_expires_at: expires.toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("registration_token_hash", tokenHash(token)).eq("is_enabled", true)
      .in("id", DEVICE_IDS).select("id").maybeSingle();
    if (error) return apiError(500, "DEVICE_REGISTRATION_FAILED", "端末を登録できませんでした");
    if (!data) return apiError(401, "INVALID_REGISTRATION_TOKEN", "登録トークンを使用できません");

    const response = apiSuccess({ device_id: data.id });
    response.cookies.set(COOKIE_NAME, session, {
      httpOnly: true, secure: true, sameSite: "strict", path: "/",
      maxAge: SESSION_SECONDS, expires,
    });
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  } catch {
    return apiError(500, "DEVICE_REGISTRATION_FAILED", "端末を登録できませんでした");
  }
}

export async function authenticateDevice(request: NextRequest) {
  const token = request.cookies.get(COOKIE_NAME)?.value;
  const unauthorized = () => apiError(401, "DEVICE_AUTH_REQUIRED", "端末認証が必要です");
  if (!token || !TOKEN_PATTERN.test(token)) return unauthorized();

  try {
    const { data, error } = await supabase.from("devices")
      .select("id, is_enabled, session_expires_at")
      .eq("session_token_hash", tokenHash(token)).in("id", DEVICE_IDS).maybeSingle();
    if (error) return apiError(500, "DEVICE_AUTH_FAILED", "端末を確認できませんでした");
    if (!data || !(Date.parse(data.session_expires_at) > Date.now())) return unauthorized();
    if (!data.is_enabled) return apiError(403, "DEVICE_NOT_ALLOWED", "この端末は利用できません");
    return data.id as string;
  } catch {
    return apiError(500, "DEVICE_AUTH_FAILED", "端末を確認できませんでした");
  }
}

export function wrongDevice() {
  return apiError(403, "DEVICE_MISMATCH", "この端末の体験ではありません");
}

export async function verifyExperienceOwner(experienceId: string, deviceId: string) {
  const { data, error } = await supabase.from("experiences")
    .select("device_id").eq("id", experienceId).maybeSingle();
  if (error) return apiError(500, "EXPERIENCE_LOOKUP_FAILED", "体験を確認できませんでした");
  if (!data) return apiError(404, "EXPERIENCE_NOT_FOUND", "体験が存在しません");
  return data.device_id === deviceId ? null : wrongDevice();
}

export async function verifyCreatureOwner(creatureId: string, deviceId: string) {
  const { data: creature, error: creatureError } = await supabase.from("creatures")
    .select("generation_job_id").eq("id", creatureId).maybeSingle();
  if (creatureError) return apiError(500, "CREATURE_LOOKUP_FAILED", "生物を確認できませんでした");
  if (!creature) return apiError(404, "CREATURE_NOT_FOUND", "生物が存在しません");
  const { data: job, error: jobError } = await supabase.from("generation_jobs")
    .select("experience_id").eq("id", creature.generation_job_id).maybeSingle();
  if (jobError) return apiError(500, "JOB_LOOKUP_FAILED", "生成ジョブを確認できませんでした");
  if (!job) return apiError(404, "JOB_NOT_FOUND", "生成ジョブが存在しません");
  return verifyExperienceOwner(job.experience_id, deviceId);
}

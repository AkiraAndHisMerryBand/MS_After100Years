import { NextRequest, NextResponse } from "next/server";
import { authenticateDevice } from "@/lib/deviceAuth";
import { findActiveExperience } from "@/lib/deviceExperiences";
import { supabase } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  const device = await authenticateDevice(request);
  if (typeof device !== "string") return device;

  const body = await request.json().catch(() => null);
  const environment = body?.environment;
  if (environment !== "land" && environment !== "ocean" && environment !== "cave") {
    return NextResponse.json({ error: "environmentが不正です" }, { status: 400 });
  }

  // Ignore any legacy client-supplied device_id. Authenticated identity is authoritative.
  const conflict = () => NextResponse.json({ error: "別の環境で進行中の体験があります" }, { status: 409 });
  type Experience = NonNullable<Awaited<ReturnType<typeof findActiveExperience>>["data"]>;
  function respond(experience: Experience, status: number) {
    return NextResponse.json({ success: true, data: experience, error: null, experience },
      { status, headers: { "Cache-Control": "no-store" } });
  }

  const existing = await findActiveExperience(device);
  if (existing.error) {
    return NextResponse.json({ error: "進行中の体験を確認できませんでした" }, { status: 500 });
  }
  if (existing.data) return existing.data.environment === environment ? respond(existing.data, 200) : conflict();

  const { data, error } = await supabase.from("experiences")
    .insert({ device_id: device, environment, status: "active" })
    .select("id, device_id, environment, status, started_at, ended_at").single();

  if (error?.code === "23505") {
    // The DB's partial unique index serializes concurrent starts for this tablet.
    const winner = await findActiveExperience(device);
    if (winner.error) return NextResponse.json({ error: "進行中の体験を確認できませんでした" }, { status: 500 });
    return winner.data && winner.data.environment === environment ? respond(winner.data, 200) : conflict();
  }
  if (error || !data) return NextResponse.json({ error: "体験の開始に失敗しました" }, { status: 500 });
  return respond(data, 201);
}

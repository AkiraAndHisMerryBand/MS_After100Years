import "server-only";
import { supabase } from "@/lib/supabase";

export function findActiveExperience(deviceId: string) {
  return supabase.from("experiences")
    .select("id, device_id, environment, status, started_at, ended_at")
    .eq("device_id", deviceId).eq("status", "active").maybeSingle();
}

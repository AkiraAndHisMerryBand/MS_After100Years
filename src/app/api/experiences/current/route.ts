import type { NextRequest } from "next/server";
import { apiError, apiSuccess, authenticateDevice } from "@/lib/deviceAuth";
import { findActiveExperience } from "@/lib/deviceExperiences";

export async function GET(request: NextRequest) {
  const device = await authenticateDevice(request);
  if (typeof device !== "string") return device;
  const { data, error } = await findActiveExperience(device);
  return error ? apiError(500, "EXPERIENCE_LOOKUP_FAILED", "体験を確認できませんでした")
    : apiSuccess(data);
}

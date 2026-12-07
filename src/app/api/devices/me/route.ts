import type { NextRequest } from "next/server";
import { apiSuccess, authenticateDevice } from "@/lib/deviceAuth";

export async function GET(request: NextRequest) {
  const device = await authenticateDevice(request);
  return typeof device === "string" ? apiSuccess({ device_id: device }) : device;
}

import type { NextRequest } from "next/server";
import { registerDevice } from "@/lib/deviceAuth";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return registerDevice(request);
}

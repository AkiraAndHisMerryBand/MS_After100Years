import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { readCreatureAsset } from "@/lib/assetStorage";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[A-Za-z0-9_-]{32,128}$/;
const cacheHeaders = { "Cache-Control": "no-store" };
type DisplayImageRow = {
  creature_id: string;
  generation_assets: {
    asset_type: string;
    file_format: string;
    storage_path: string;
  };
};

const digest = (value: string) => createHash("sha256").update(value).digest();

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: cacheHeaders });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ assetId: string }> },
) {
  const expected = process.env.UNITY_ASSET_API_TOKEN;
  if (!expected || !tokenPattern.test(expected)) {
    return failure("UNITY_ASSET_API_UNAVAILABLE", 503);
  }

  const provided = /^Bearer ([A-Za-z0-9_-]{32,128})$/i.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!provided || !timingSafeEqual(digest(expected), digest(provided))) {
    return NextResponse.json({ error: "UNITY_AUTH_REQUIRED" }, {
      status: 401,
      headers: { ...cacheHeaders, "WWW-Authenticate": "Bearer" },
    });
  }

  const { assetId } = await params;
  if (!uuid.test(assetId)) return failure("INVALID_ASSET_ID", 400);

  try {
    const { data, error } = await supabase
      .from("display_state")
      .select("creature_id, generation_assets!inner(asset_type, file_format, storage_path)")
      .eq("asset_id", assetId)
      .eq("is_active", true)
      .eq("generation_assets.asset_type", "image")
      .eq("generation_assets.file_format", "png")
      .limit(1)
      .maybeSingle()
      .overrideTypes<DisplayImageRow, { merge: false }>();

    if (error) {
      console.error("Unity asset lookup failed", error.code);
      return failure("UNITY_ASSET_LOOKUP_FAILED", 500);
    }

    const asset = data?.generation_assets;
    if (!data || !asset || asset.asset_type !== "image" || asset.file_format !== "png") {
      return failure("DISPLAY_IMAGE_NOT_FOUND", 404);
    }

    if (!uuid.test(data.creature_id) || asset.storage_path !== `${data.creature_id}/image.png`) {
      console.error("Unexpected Unity display image storage path");
      return failure("UNITY_ASSET_READ_FAILED", 500);
    }

    const bytes = await readCreatureAsset(asset.storage_path);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: { ...cacheHeaders, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return failure("DISPLAY_IMAGE_NOT_FOUND", 404);
    }
    console.error("Unity display image could not be read");
    return failure("UNITY_ASSET_READ_FAILED", 500);
  }
}

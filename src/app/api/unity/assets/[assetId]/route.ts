import { unityAssetAuthStatus } from "@/lib/unityAssetAuth";
import { NextRequest, NextResponse } from "next/server";
import { readCreatureAsset } from "@/lib/assetStorage";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cacheHeaders = { "Cache-Control": "no-store" };

type Asset = { asset_type: string; file_format: string; storage_path: string; file_size: number };
type DisplayRow = { creature_id: string; generation_assets: Asset };

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: cacheHeaders });
}

function assetFormat(asset: Asset) {
  if (asset.asset_type === "image" && asset.file_format === "png")
    return { file: "image.png", mime: "image/png" };
  if (asset.file_format !== "glb") return null;
  if (asset.asset_type === "model") return { file: "model.glb", mime: "model/gltf-binary" };
  if (asset.asset_type === "animated_model")
    return { file: "animated_model.glb", mime: "model/gltf-binary" };
  return null;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ assetId: string }> },
) {
  const auth = unityAssetAuthStatus(request);
  if (auth === 503) return failure("UNITY_ASSET_API_UNAVAILABLE", 503);
  if (auth === 401) {
    return NextResponse.json({ error: "UNITY_AUTH_REQUIRED" }, {
      status: 401,
      headers: { ...cacheHeaders, "WWW-Authenticate": "Bearer" },
    });
  }

  const { assetId } = await params;
  if (!uuid.test(assetId)) return failure("INVALID_ASSET_ID", 400);
  const fallback = request.nextUrl.searchParams.get("fallback");
  if (fallback !== null && fallback !== "image") return failure("INVALID_FALLBACK", 400);

  try {
    const { data, error } = await supabase
      .from("display_state")
      .select("creature_id, generation_assets!inner(asset_type, file_format, storage_path, file_size)")
      .eq("asset_id", assetId)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle()
      .overrideTypes<DisplayRow, { merge: false }>();

    if (error) {
      console.error("Unity asset lookup failed", error.code);
      return failure("UNITY_ASSET_LOOKUP_FAILED", 500);
    }
    if (!data?.generation_assets) return failure("DISPLAY_ASSET_NOT_FOUND", 404);
    const creatureId = data.creature_id;
    if (!uuid.test(creatureId)) return failure("UNITY_ASSET_READ_FAILED", 500);

    let asset = data.generation_assets;
    if (fallback === "image" && asset.asset_type !== "image") {
      const result = await supabase.from("generation_assets")
        .select("asset_type, file_format, storage_path, file_size")
        .eq("creature_id", creatureId)
        .eq("asset_type", "image")
        .eq("file_format", "png")
        .eq("storage_path", `${creatureId}/image.png`)
        .maybeSingle();
      if (result.error) {
        console.error("Unity fallback asset lookup failed", result.error.code);
        return failure("UNITY_ASSET_LOOKUP_FAILED", 500);
      }
      if (!result.data) return failure("DISPLAY_ASSET_NOT_FOUND", 404);
      asset = result.data;
    }

    const format = assetFormat(asset);
    if (!format || (fallback === "image" && format.mime !== "image/png"))
      return failure("DISPLAY_ASSET_NOT_FOUND", 404);
    if (asset.storage_path !== `${creatureId}/${format.file}`)
      return failure("UNITY_ASSET_READ_FAILED", 500);

    const bytes = await readCreatureAsset(asset.storage_path);
    if (bytes.length !== asset.file_size) return failure("UNITY_ASSET_READ_FAILED", 500);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: { ...cacheHeaders, "Content-Type": format.mime, "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT")
      return failure("DISPLAY_ASSET_NOT_FOUND", 404);
    console.error("Unity display asset could not be read");
    return failure("UNITY_ASSET_READ_FAILED", 500);
  }
}

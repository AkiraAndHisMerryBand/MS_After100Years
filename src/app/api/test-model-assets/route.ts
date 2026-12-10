import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { readCreatureAsset } from "@/lib/assetStorage";
import { supabase } from "@/lib/supabase";
import { unityAssetAuthStatus } from "@/lib/unityAssetAuth";

export const runtime = "nodejs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not Found" }, { status: 404 });
  }
  const auth = unityAssetAuthStatus(request);
  if (auth !== 200) {
    return NextResponse.json({ error: auth === 401 ? "UNITY_AUTH_REQUIRED" : "UNITY_ASSET_API_UNAVAILABLE" }, { status: auth });
  }

  const body = await request.json().catch(() => null);
  const id = body?.creature_id;
  if (typeof id !== "string" || !uuid.test(id)) {
    return NextResponse.json({ error: "INVALID_CREATURE_ID" }, { status: 400 });
  }
  const creatureId = id.toLowerCase();
  const storagePath = creatureId + "/model.glb";

  try {
    const { data: creature, error: creatureError } = await supabase
      .from("creatures").select("id, name, environment").eq("id", creatureId).maybeSingle();
    if (creatureError) throw creatureError;
    if (!creature) return NextResponse.json({ error: "CREATURE_NOT_FOUND" }, { status: 404 });

    const { data: existingAsset, error: existingError } = await supabase
      .from("generation_assets").select("id").eq("creature_id", creatureId)
      .eq("asset_type", "model").eq("storage_path", storagePath).maybeSingle();
    if (existingError) throw existingError;
    if (existingAsset) return NextResponse.json({ error: "MODEL_ALREADY_REGISTERED" }, { status: 409 });

    // Register the file already placed on the server SSD. No filesystem path is
    // accepted from the request, and the original file is never copied or overwritten.
    const fileData = await readCreatureAsset(storagePath);
    if (
      fileData.length < 20 ||
      fileData.toString("ascii", 0, 4) !== "glTF" ||
      fileData.readUInt32LE(4) !== 2 ||
      fileData.readUInt32LE(8) !== fileData.length
    ) {
      return NextResponse.json({ error: "INVALID_GLB" }, { status: 400 });
    }

    const { data: asset, error: assetError } = await supabase
      .from("generation_assets")
      .insert({
        creature_id: creatureId,
        asset_type: "model",
        storage_path: storagePath,
        file_format: "glb",
        file_size: fileData.length,
        checksum: createHash("sha256").update(fileData).digest("hex"),
      })
      .select()
      .single();

    if (assetError?.code === "23505") {
      return NextResponse.json({ error: "MODEL_ALREADY_REGISTERED" }, { status: 409 });
    }
    if (assetError) throw assetError;
    return NextResponse.json({ creature, asset }, { status: 201 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
      return NextResponse.json({ error: "MODEL_FILE_NOT_FOUND" }, { status: 404 });
    }
    console.error("Test model registration failed");
    return NextResponse.json({ error: "MODEL_REGISTRATION_FAILED" }, { status: 500 });
  }
}

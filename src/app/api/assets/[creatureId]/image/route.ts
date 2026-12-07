import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticateDevice, verifyCreatureOwner } from "@/lib/deviceAuth";
import { readCreatureAsset } from "@/lib/assetStorage";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ creatureId: string }> }
) {
  try {
    const device = await authenticateDevice(request);
    if (typeof device !== "string") return device;
    const { creatureId } = await params;

    // 生物IDのバリデーション
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(creatureId)) {
      return NextResponse.json(
        { error: "生物IDが正しくありません" },
        { status: 400 }
      );
    }

    const ownerError = await verifyCreatureOwner(creatureId, device);
    if (ownerError) return ownerError;

    // DBから画像情報を取得
    const { data, error } = await supabase
      .from("generation_assets")
      .select("storage_path, file_format")
      .eq("creature_id", creatureId)
      .eq("asset_type", "image")
      .eq("storage_path", `${creatureId}/image.png`)
      .maybeSingle();

    if (error) {
      console.error("画像情報取得エラー:", error);

      return NextResponse.json(
        { error: "画像情報の取得に失敗しました" },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "画像が見つかりません" },
        { status: 404 }
      );
    }

    // ローカルから画像を読み込む
    const fileData = await readCreatureAsset(
      data.storage_path
    );

    // 画像データを返却
    return new NextResponse(new Uint8Array(fileData), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
      },
    });

  } catch (error) {
    console.error("画像配信エラー:", error);

    return NextResponse.json(
      { error: "画像の取得に失敗しました" },
      { status: 500 }
    );
  }
}
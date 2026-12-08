import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { supabase } from "@/lib/supabase";
import { saveCreatureAsset } from "@/lib/assetStorage";

export const runtime = "nodejs";

export async function POST(request: Request) {
  // 開発環境でのみ使用可能
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Not Found" },
      { status: 404 }
    );
  }

  try {
    const body = await request.json();
    const creatureId = body?.creature_id;

    // 生物IDの検証
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      typeof creatureId !== "string" ||
      !uuidPattern.test(creatureId)
    ) {
      return NextResponse.json(
        { error: "生物IDが正しくありません" },
        { status: 400 }
      );
    }

    // 生物の存在確認
    const { data: creature, error: creatureError } =
      await supabase
        .from("creatures")
        .select("id, name, environment")
        .eq("id", creatureId)
        .maybeSingle();

    if (creatureError) {
      throw creatureError;
    }

    if (!creature) {
      return NextResponse.json(
        { error: "生物が存在しません" },
        { status: 404 }
      );
    }

    // モデルの重複登録確認
    const { data: existingAsset, error: existingError } =
      await supabase
        .from("generation_assets")
        .select("id")
        .eq("creature_id", creatureId)
        .eq("asset_type", "model")
        .eq("storage_path", `${creatureId}/model.glb`)
        .maybeSingle();

    if (existingError) {
      throw existingError;
    }

    if (existingAsset) {
      return NextResponse.json(
        { error: "モデルは既に登録されています" },
        { status: 409 }
      );
    }

    // テスト用GLBファイルの読み込み
    const fileData = await readFile(
      "C:/asset-test/sample.glb"
    );

    // GLBヘッダーの確認
    if (
      fileData.length < 12 ||
      fileData.toString("ascii", 0, 4) !== "glTF" ||
      fileData.readUInt32LE(4) !== 2 ||
      fileData.readUInt32LE(8) !== fileData.length
    ) {
      return NextResponse.json(
        { error: "GLBファイルが正しくありません" },
        { status: 400 }
      );
    }

    // ローカルストレージに保存
    const savedAsset = await saveCreatureAsset(
      creatureId,
      "model.glb",
      fileData
    );

    // アセット情報をDBに登録
    const { data: asset, error: assetError } =
      await supabase
        .from("generation_assets")
        .insert({
          creature_id: creatureId,
          asset_type: "model",
          storage_path: savedAsset.storage_path,
          file_format: savedAsset.file_format,
          file_size: savedAsset.file_size,
          checksum: savedAsset.checksum,
        })
        .select()
        .single();

    if (assetError) {
      throw assetError;
    }

    return NextResponse.json(
      {
        message: "3Dモデル登録成功",
        creature,
        asset,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("3Dモデル登録エラー:", error);

    return NextResponse.json(
      { error: "3Dモデルの登録に失敗しました" },
      { status: 500 }
    );
  }
}
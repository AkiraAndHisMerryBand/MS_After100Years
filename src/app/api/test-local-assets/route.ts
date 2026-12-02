import { NextResponse } from "next/server";
import { saveCreatureAsset } from "@/lib/assetStorage";
import { supabase } from "@/lib/supabase";
import { readFile } from "node:fs/promises";

export const runtime = "nodejs";

export async function POST() {
  // 開発環境のみ実行可能
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Not Found" },
      { status: 404 }
    );
  }

  try {
    // 既存の生物「すっごいねむい」のID
    const creatureId =
      "cfb5a707-8988-42fb-900d-55e0e4510a07";

    // テスト用画像を読み込む
    const fileData = await readFile(
      "C:/asset-test/sample.png"
    );

    // ローカルに画像を保存
    const asset = await saveCreatureAsset(
      creatureId,
      "image.png",
      fileData
    );

    // DBにアセット情報を登録
    const { data, error } = await supabase
      .from("generation_assets")
      .insert({
        creature_id: creatureId,
        asset_type: "image",
        storage_path: asset.storage_path,
        file_format: asset.file_format,
        file_size: asset.file_size,
      })
      .select()
      .single();

    if (error) {
      console.error("アセットDB登録エラー:", error);

      return NextResponse.json(
        { error: "アセット情報の登録に失敗しました" },
        { status: 500 }
      );
    }

    console.log("アセット保存・DB登録成功:", data);

    return NextResponse.json(
      {
        message: "アセット保存・DB登録成功",
        asset: data,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("アセット保存エラー:", error);

    return NextResponse.json(
      { error: "アセット保存に失敗しました" },
      { status: 500 }
    );
  }
}
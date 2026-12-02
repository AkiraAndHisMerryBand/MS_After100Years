import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { saveCreatureAsset } from "@/lib/assetStorage";
import { readFile } from "node:fs/promises";

export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // リクエストデータの確認
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "リクエストが不正です" },
        { status: 400 }
      );
    }

    const {
      experience_id,
      environment,
      temperature,
      space,
      brightness,
      food,
      predators,
    } = body;

    // 体験IDのバリデーション
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      typeof experience_id !== "string" ||
      !uuidRegex.test(experience_id)
    ) {
      return NextResponse.json(
        { error: "experience_idが不正です" },
        { status: 400 }
      );
    }

    // 環境のバリデーション
    if (!["ocean", "land", "cave"].includes(environment)) {
      return NextResponse.json(
        { error: "environmentが不正です" },
        { status: 400 }
      );
    }

    // 環境条件をまとめる
    const parameters = {
      temperature,
      space,
      brightness,
      food,
      predators,
    };

    // 環境条件のバリデーション
    if (
      !Object.values(parameters).every(
        (value) =>
          typeof value === "number" &&
          Number.isFinite(value)
      )
    ) {
      return NextResponse.json(
        { error: "環境パラメータが不正です" },
        { status: 400 }
      );
    }

    // 体験情報の存在確認
    const { data: experience, error: experienceError } =
      await supabase
        .from("experiences")
        .select("id, status")
        .eq("id", experience_id)
        .maybeSingle();

    if (experienceError) {
      console.error(experienceError);

      return NextResponse.json(
        { error: "体験情報の取得に失敗しました" },
        { status: 500 }
      );
    }

    if (!experience) {
      return NextResponse.json(
        { error: "体験が存在しません" },
        { status: 404 }
      );
    }

    if (experience.status !== "active") {
      return NextResponse.json(
        { error: "体験が有効ではありません" },
        { status: 409 }
      );
    }

    // テスト用の生物特徴
    // 将来的にAIの生成結果へ置き換える
    const features = {
      size: "M",
      mobility: "high",
      diet: "carnivore",
      aggressiveness: 7,
      defense: 5,
      lifespan: 15,
      reproduction: "oviparous",
      color: "#0088FF",
    };

    const description =
      "100年後の環境に適応したテスト生物";

    // 生物情報をDBに登録
    const { data, error } = await supabase
      .from("creatures")
      .insert({
        experience_id,
        name: null,
        environment,
        parameters,
        features,
        description,
      })
      .select()
      .single();

    if (error) {
      console.error(error);

      // 同一体験での重複登録
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "この体験の生物は既に登録されています" },
          { status: 409 }
        );
      }

      return NextResponse.json(
        { error: "生物の登録に失敗しました" },
        { status: 500 }
      );
    }

    console.log("生物登録成功:", data);
    // テスト用画像の読み込み
// 将来的にAIが生成した画像へ置き換える
const fileData = await readFile(
  "C:/asset-test/sample.png"
);

// 生物IDに紐付けて画像を保存
const asset = await saveCreatureAsset(
  data.id,
  "image.png",
  fileData
);

// アセット情報をDBに登録
const { error: assetError } = await supabase
  .from("generation_assets")
  .insert({
    creature_id: data.id,
    asset_type: "image",
    storage_path: asset.storage_path,
    file_format: asset.file_format,
    file_size: asset.file_size,
  });

if (assetError) {
  console.error("アセット登録エラー:", assetError);

  return NextResponse.json(
    { error: "アセット情報の登録に失敗しました" },
    { status: 500 }
  );
}

console.log("画像保存・アセット登録成功:", asset);
// フロントへ登録結果を返す
return NextResponse.json(
  {
    message: "生物登録成功",
    receiveData: body,
    creature_id: data.id,
    creature: data,
    imageUrl: `/api/assets/${data.id}/image`,
  },
  { status: 201 }
);
  } catch (error) {
    console.error(error);

    return NextResponse.json(
      { error: "生物登録処理に失敗しました" },
      { status: 500 }
    );
  }
}
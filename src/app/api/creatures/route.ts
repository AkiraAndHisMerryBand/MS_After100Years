import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticateDevice, wrongDevice } from "@/lib/deviceAuth";
import { saveCreatureAsset } from "@/lib/assetStorage";
import { mockProvider } from "@/lib/ai/mock";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const device = await authenticateDevice(request);
    if (typeof device !== "string") return device;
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

    // 1～10の整数のみ許可
    if (
      !Object.values(parameters).every(
        (value) =>
          typeof value === "number" &&
          Number.isInteger(value) &&
          value >= 1 &&
          value <= 10
      )
    ) {
      return NextResponse.json(
        { error: "環境パラメータが不正です" },
        { status: 400 }
      );
    }

    // 体験情報を取得
    const { data: experience, error: experienceError } =
      await supabase
        .from("experiences")
        .select("id, device_id, status, environment")
        .eq("id", experience_id)
        .maybeSingle();

    if (experienceError) {
      console.error("体験取得エラー:", experienceError);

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

    if (experience.device_id !== device) return wrongDevice();

    if (experience.status !== "active") {
      return NextResponse.json(
        { error: "体験が有効ではありません" },
        { status: 409 }
      );
    }

    // 体験開始時の環境と一致するか確認
    if (experience.environment !== environment) {
      return NextResponse.json(
        { error: "体験の環境と一致しません" },
        { status: 409 }
      );
    }

    // 既存の生成ジョブを取得
    const { data: existingJob, error: jobError } =
      await supabase
        .from("generation_jobs")
        .select("*")
        .eq("experience_id", experience_id)
        .maybeSingle();

    if (jobError) {
      console.error("生成ジョブ取得エラー:", jobError);

      return NextResponse.json(
        { error: "生成ジョブの取得に失敗しました" },
        { status: 500 }
      );
    }

    let job = existingJob;

    // 既存ジョブがある場合
    if (job) {
      // 入力パラメータの一致を確認
      const matches = Object.entries(parameters).every(
        ([key, value]) => job.parameters[key] === value
      );

      if (!matches) {
        return NextResponse.json(
          { error: "生成ジョブのパラメータと一致しません" },
          { status: 409 }
        );
      }

      if (
        job.status !== "QUEUED" &&
        job.status !== "IMAGE_GENERATING"
      ) {
        return NextResponse.json(
          { error: "現在の生成状態では登録できません" },
          { status: 409 }
        );
      }
    }

    // テスト画像を読み込む
    // 将来的にAIの生成画像へ置き換える
    const { bytes: fileData } = await mockProvider.generateImage({
      environment,
      parameters,
    });

    if (fileData.length === 0) {
      throw new Error("テスト画像が空です");
    }

    // 生成ジョブがなければ作成
    if (!job) {
      const { data: newJob, error: createJobError } =
        await supabase
          .from("generation_jobs")
          .insert({
            experience_id,
            parameters,
            status: "IMAGE_GENERATING",
            started_at: new Date().toISOString(),
          })
          .select()
          .single();

      if (createJobError) {
        console.error("生成ジョブ登録エラー:", createJobError);

        return NextResponse.json(
          {
            error:
              createJobError.code === "23505"
                ? "生成ジョブが既に存在します"
                : "生成ジョブの登録に失敗しました",
          },
          {
            status: createJobError.code === "23505" ? 409 : 500,
          }
        );
      }

      job = newJob;
    }

    // QUEUEDの場合は画像生成中へ変更
    if (job.status === "QUEUED") {
      const { data: updatedJob, error: updateError } =
        await supabase
          .from("generation_jobs")
          .update({
            status: "IMAGE_GENERATING",
            started_at: new Date().toISOString(),
          })
          .eq("id", job.id)
          .eq("status", "QUEUED")
          .select()
          .maybeSingle();

      if (updateError || !updatedJob) {
        console.error("生成状態更新エラー:", updateError);

        return NextResponse.json(
          { error: "生成状態の更新に失敗しました" },
          { status: updateError ? 500 : 409 }
        );
      }

      job = updatedJob;
    }

    // テスト用の生物特徴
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
    const { data: creature, error: creatureError } =
      await supabase
        .from("creatures")
        .insert({
          generation_job_id: job.id,
          name: null,
          environment: experience.environment,
          parameters: job.parameters,
          features,
          description,
        })
        .select()
        .single();

    if (creatureError) {
      console.error("生物登録エラー:", creatureError);

      return NextResponse.json(
        {
          error:
            creatureError.code === "23505"
              ? "生物は既に登録されています"
              : "生物の登録に失敗しました",
        },
        {
          status: creatureError.code === "23505" ? 409 : 500,
        }
      );
    }

    // 生物IDに紐づけて画像を保存
    const asset = await saveCreatureAsset(
      creature.id,
      "image.png",
      fileData
    );

    // アセット情報をDBに登録
    const { error: assetError } = await supabase
      .from("generation_assets")
      .insert({
        creature_id: creature.id,
        asset_type: "image",
        storage_path: asset.storage_path,
        file_format: asset.file_format,
        file_size: asset.file_size,
        checksum: asset.checksum,
      });

    if (assetError) {
      console.error("アセット登録エラー:", assetError);

      return NextResponse.json(
        { error: "アセット情報の登録に失敗しました" },
        { status: 500 }
      );
    }

    // 画像生成完了へ更新
    const { data: completedJob, error: statusError } =
      await supabase
        .from("generation_jobs")
        .update({
          status: "IMAGE_COMPLETED",
        })
        .eq("id", job.id)
        .eq("status", "IMAGE_GENERATING")
        .select()
        .maybeSingle();

    if (statusError || !completedJob) {
      console.error("生成状態更新エラー:", statusError);

      return NextResponse.json(
        { error: "生成状態の更新に失敗しました" },
        { status: statusError ? 500 : 409 }
      );
    }

    console.log("生物登録成功:", creature.id);
    console.log("画像保存成功:", asset);

    // フロントへ登録結果を返す
    return NextResponse.json(
      {
        message: "生物登録成功",
        receiveData: body,
        creature_id: creature.id,
        generation_job_id: job.id,
        creature: creature,
        imageUrl: `/api/assets/${creature.id}/image`,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("生物登録処理エラー:", error);

    return NextResponse.json(
      { error: "生物登録処理に失敗しました" },
      { status: error instanceof SyntaxError ? 400 : 500 }
    );
  }
}
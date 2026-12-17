import { after, NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticateDevice, wrongDevice } from "@/lib/deviceAuth";
import { saveCreatureAsset } from "@/lib/assetStorage";
import { getGenerationProvider } from "@/lib/ai/provider";
import type { GenerationProvider } from "@/lib/ai/types";
import { finishCreatureModel, toDisplayPng, transitionGenerationJob } from "@/lib/ai/exhibition";

export const runtime = "nodejs";
export const maxDuration = 600;

export async function POST(request: NextRequest) {
  let claimedJobId: string | undefined;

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
    if (environment !== "ocean" && environment !== "land" && environment !== "cave") {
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

      if (job.status !== "QUEUED") {
        return NextResponse.json(
          { error: "現在の生成状態では登録できません" },
          { status: 409 }
        );
      }
    }

    let provider: GenerationProvider;
    try {
      provider = getGenerationProvider();
    } catch {
      return NextResponse.json({ error: "生物生成が設定されていません" }, { status: 503 });
    }
    const generateModel = process.env.AI_PROVIDER === "tripo";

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

    // Claim before generation so the same experience cannot charge twice.
    claimedJobId = job.id;
    const image = await provider.generateImage({ environment, parameters });
    const fileData = await toDisplayPng(image);

    // 固定の表示用データ（画像からの推論値ではない）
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
      generateModel
        ? "100年後の環境をもとに生成した生物"
        : "100年後の環境に適応したテスト生物";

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
      throw new Error('Creature registration failed');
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
      throw new Error('Image asset registration failed');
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
      throw new Error('Image state update failed');
    }

    claimedJobId = undefined;
    if (generateModel) {
      const jobId: string = job.id;
      const creatureId: string = creature.id;
      after(() => finishCreatureModel(provider, image, jobId, creatureId));
    }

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
    if (claimedJobId) {
      await transitionGenerationJob(claimedJobId, "IMAGE_GENERATING", "FAILED").catch(() => {
        console.error("画像生成の失敗状態を記録できませんでした");
      });
    }
    console.error("生物登録処理エラー:", error instanceof Error ? error.name : "UnknownError");

    return NextResponse.json(
      { error: "生物登録処理に失敗しました" },
      { status: error instanceof SyntaxError ? 400 : 500 }
    );
  }
}
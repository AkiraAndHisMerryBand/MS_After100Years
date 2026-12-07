import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticateDevice, wrongDevice } from "@/lib/deviceAuth";
import { generationQueue } from "@/lib/generation/queue";
import { processGenerationJob } from "@/lib/generation/worker";
import type { GenerationJob } from "@/lib/generation/types";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  // 現時点では開発環境専用API
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Not Found" },
      { status: 404 }
    );
  }

  try {
    const device = await authenticateDevice(request);
    if (typeof device !== "string") return device;
    const body = await request.json();

    const experienceId = body?.experience_id;
    const parameters = body?.parameters;

    // The queue worker is for isolated tests, not the normal creature flow.
    const runQueueTest = body?.run_queue_test;
    if (runQueueTest !== undefined && typeof runQueueTest !== "boolean") {
      return NextResponse.json(
        { error: "run_queue_test must be a boolean" },
        { status: 400 }
      );
    }

    // 体験IDのバリデーション
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (
      typeof experienceId !== "string" ||
      !uuidPattern.test(experienceId)
    ) {
      return NextResponse.json(
        { error: "experience_idが不正です" },
        { status: 400 }
      );
    }

    // 必須パラメータ
    const parameterKeys = [
      "temperature",
      "space",
      "brightness",
      "food",
      "predators",
    ];

    // パラメータの形式チェック
    if (
      !parameters ||
      typeof parameters !== "object" ||
      Array.isArray(parameters) ||
      Object.keys(parameters).length !== parameterKeys.length
    ) {
      return NextResponse.json(
        { error: "parametersが不正です" },
        { status: 400 }
      );
    }

    // 各パラメータが1～10の整数か確認
    for (const key of parameterKeys) {
      const value = parameters[key];

      if (
        !Number.isInteger(value) ||
        value < 1 ||
        value > 10
      ) {
        return NextResponse.json(
          { error: `${key}は1～10の整数を指定してください` },
          { status: 400 }
        );
      }
    }

    // 体験情報を取得
    const { data: experience, error: experienceError } =
      await supabase
        .from("experiences")
        .select("id, device_id, status")
        .eq("id", experienceId)
        .maybeSingle();

    if (experienceError) {
      console.error("体験情報取得エラー:", experienceError);

      return NextResponse.json(
        { error: "体験情報の取得に失敗しました" },
        { status: 500 }
      );
    }

    // 存在しない体験を拒否
    if (!experience) {
      return NextResponse.json(
        { error: "体験が存在しません" },
        { status: 404 }
      );
    }

    // 終了済みの体験を拒否
    if (experience.device_id !== device) return wrongDevice();

    if (experience.status !== "active") {
      return NextResponse.json(
        { error: "体験が進行中ではありません" },
        { status: 409 }
      );
    }

    // 生成ジョブを登録
    const { data, error } = await supabase
      .from("generation_jobs")
      .insert({
        experience_id: experienceId,
        parameters: parameters,
        status: "QUEUED",
      })
      .select()
      .single();

    if (error) {
      // 同じ体験に生成ジョブが存在する場合
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "生成ジョブが既に存在します" },
          { status: 409 }
        );
      }

      console.error("生成ジョブ登録エラー:", error);

      return NextResponse.json(
        { error: "生成ジョブの登録に失敗しました" },
        { status: 500 }
      );
    }

    // Normal requests only reserve the job. /api/creatures owns that workflow.
    // Do not pass a queue-test job to /api/creatures.
    if (runQueueTest === true) {
      const job: GenerationJob = {
        id: data.id,
        experience_id: data.experience_id,
        status: "QUEUED",
      };

      void generationQueue
        .add(() => processGenerationJob(job))
        .catch((error) => {
          console.error(`[QUEUE ERROR] ${job.id}`, error);
        });
    }

    return NextResponse.json(
      {
        message: "生成ジョブ登録成功",
        job: data,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("生成ジョブ処理エラー:", error);

    return NextResponse.json(
      { error: "リクエストの処理に失敗しました" },
      { status: error instanceof SyntaxError ? 400 : 500 }
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { authenticateDevice, verifyExperienceOwner } from "@/lib/deviceAuth";

// 使用可能な生成ステータス
const allowedStatuses = [
  "QUEUED",
  "IMAGE_GENERATING",
  "IMAGE_COMPLETED",
  "MODEL_QUEUED",
  "MODEL_GENERATING",
  "RIGGING",
  "ANIMATION_GENERATING",
  "COMPLETED",
  "FALLBACK_2D",
  "FAILED",
  "TIMED_OUT",
];

// 終了ステータス
const terminalStatuses = [
  "COMPLETED",
  "FALLBACK_2D",
  "FAILED",
  "TIMED_OUT",
];

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  // テスト用APIなので開発環境のみ
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json(
      { error: "Not Found" },
      { status: 404 }
    );
  }

  try {
    const device = await authenticateDevice(request);
    if (typeof device !== "string") return device;
    const { id } = await context.params;

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // ジョブIDのバリデーション
    if (!uuidPattern.test(id)) {
      return NextResponse.json(
        { error: "ジョブIDが不正です" },
        { status: 400 }
      );
    }

    const body = await request.json();

    const status = body?.status;
    const errorCode = body?.error_code;
    const errorMessage = body?.error_message;

    // ステータスのバリデーション
    if (
      typeof status !== "string" ||
      !allowedStatuses.includes(status)
    ) {
      return NextResponse.json(
        { error: "statusが不正です" },
        { status: 400 }
      );
    }

    // エラーコードのバリデーション
    if (
      errorCode !== undefined &&
      errorCode !== null &&
      (
        typeof errorCode !== "string" ||
        errorCode.length > 64
      )
    ) {
      return NextResponse.json(
        { error: "error_codeが不正です" },
        { status: 400 }
      );
    }

    // エラーメッセージのバリデーション
    if (
      errorMessage !== undefined &&
      errorMessage !== null &&
      typeof errorMessage !== "string"
    ) {
      return NextResponse.json(
        { error: "error_messageが不正です" },
        { status: 400 }
      );
    }

    // 現在のジョブ情報を取得
    const { data: job, error: jobError } = await supabase
      .from("generation_jobs")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (jobError) {
      console.error("ジョブ取得エラー:", jobError);

      return NextResponse.json(
        { error: "ジョブ情報の取得に失敗しました" },
        { status: 500 }
      );
    }

    if (!job) {
      return NextResponse.json(
        { error: "ジョブが見つかりません" },
        { status: 404 }
      );
    }

    const ownerError = await verifyExperienceOwner(job.experience_id, device);
    if (ownerError) return ownerError;

    // 終了済みジョブの変更を防止
    if (terminalStatuses.includes(job.status)) {
      // 同じステータスへの再リクエストは成功扱い
      if (job.status === status) {
        return NextResponse.json({
          message: "ジョブは既に終了しています",
          job: job,
        });
      }

      return NextResponse.json(
        { error: "終了済みジョブは変更できません" },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();

    // 更新するデータ
    const updateData: {
      status: string;
      started_at?: string;
      completed_at?: string | null;
      error_code?: string | null;
      error_message?: string | null;
    } = {
      status: status,
    };

    // 初めて画像生成を開始した日時を記録
    if (
      status === "IMAGE_GENERATING" &&
      !job.started_at
    ) {
      updateData.started_at = now;
    }

    // 終了ステータスの場合は完了日時を設定
    if (terminalStatuses.includes(status)) {
      updateData.completed_at = now;
    } else {
      updateData.completed_at = null;
    }

    // エラー情報が指定された場合のみ更新
    if (errorCode !== undefined) {
      updateData.error_code = errorCode;
    }

    if (errorMessage !== undefined) {
      updateData.error_message = errorMessage;
    }

    // ジョブを更新
    const { data, error } = await supabase
      .from("generation_jobs")
      .update(updateData)
      .eq("id", id)
      .eq("status", job.status)
      .eq("updated_at", job.updated_at)
      .select()
      .maybeSingle();

    if (error) {
      console.error("ジョブ更新エラー:", error);

      return NextResponse.json(
        { error: "ジョブ更新に失敗しました" },
        { status: 500 }
      );
    }

    // 他の処理によって先に更新された場合
    if (!data) {
      return NextResponse.json(
        { error: "ジョブの状態が変更されています" },
        { status: 409 }
      );
    }

    return NextResponse.json({
      message: "ジョブ更新成功",
      job: data,
    });

  } catch (error) {
    console.error("ジョブ更新処理エラー:", error);

    return NextResponse.json(
      { error: "リクエストの処理に失敗しました" },
      { status: error instanceof SyntaxError ? 400 : 500 }
    );
  }
}
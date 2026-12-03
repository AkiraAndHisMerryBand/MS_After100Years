import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

// 共通エラーレスポンス
function errorResponse(
  code: string,
  message: string,
  status: number
) {
  return NextResponse.json(
    {
      success: false,
      data: null,
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

export async function POST(request: NextRequest) {
  try {
    // ① リクエストを取得
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return errorResponse(
        "INVALID_JSON",
        "JSON形式が不正です",
        400
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      return errorResponse(
        "INVALID_REQUEST",
        "リクエスト形式が不正です",
        400
      );
    }

<<<<<<< HEAD
    const { creature_id, name } = body as Record<string, unknown>;

    // UUIDの形式
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // ④ 生物IDの検証
=======
    const { creature_id, name } =
      body as Record<string, unknown>;

    // ② 生物IDの検証
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

>>>>>>> feature/backend
    if (
      typeof creature_id !== "string" ||
      !uuidPattern.test(creature_id)
    ) {
      return errorResponse(
        "INVALID_CREATURE_ID",
        "生物IDが不正です",
        400
      );
    }

    // ③ 名前の検証
    if (typeof name !== "string") {
      return errorResponse(
        "INVALID_NAME",
        "生物名が不正です",
        400
      );
    }

    const trimmedName = name.trim();
    const nameLength = Array.from(trimmedName).length;

    if (nameLength === 0 || nameLength > 30) {
      return errorResponse(
        "INVALID_NAME",
        "生物名は1〜30文字で入力してください",
        400
      );
    }

<<<<<<< HEAD
    // 暫定: 端末認証が実装されるまでは、開発環境で明示設定した端末だけ使う。
    // リクエスト本文や生物の所有者から端末を決めない。
    const deviceId = process.env.NODE_ENV === "development"
      ? process.env.RELEASE_DEV_DEVICE_ID?.trim()
      : undefined;

    if (!deviceId || deviceId.length > 100) {
      return NextResponse.json(
        { error: "放出には端末認証が必要です" },
        { status: 403 }
      );
    }

    const { data: creature, error: creatureError } = await supabase
      .from("creatures")
      .select("generation_job_id")
      .eq("id", creature_id)
      .maybeSingle();

    if (creatureError) {
      console.error("放出生物の取得エラー:", creatureError);
      return NextResponse.json(
        { error: "放出に必要な生物情報を取得できませんでした" },
        { status: 500 }
      );
    }

    if (!creature?.generation_job_id) {
      return NextResponse.json(
        { error: "指定された生物または生成ジョブが存在しません" },
        { status: 404 }
      );
    }

    const { data: job, error: jobError } = await supabase
      .from("generation_jobs")
      .select("experience_id")
      .eq("id", creature.generation_job_id)
      .maybeSingle();

    if (jobError) {
      console.error("放出ジョブの取得エラー:", jobError);
      return NextResponse.json(
        { error: "放出に必要な体験情報を取得できませんでした" },
        { status: 500 }
      );
    }

    if (!job?.experience_id) {
      return NextResponse.json(
        { error: "指定された体験が存在しません" },
        { status: 404 }
      );
    }

    // 4引数版RPCが端末・体験・生物の紐づきを照合する。

    const { data, error } = await supabase.rpc(
      "release_creature",
      {
        p_device_id: deviceId,
        p_experience_id: job.experience_id,
        p_creature_id: creature_id,
=======
    // ④ 生物IDから生成ジョブIDを取得
    const { data: creature, error: creatureError } =
      await supabase
        .from("creatures")
        .select("id, generation_job_id")
        .eq("id", creature_id)
        .maybeSingle();

    if (creatureError) {
      throw creatureError;
    }

    if (!creature) {
      return errorResponse(
        "CREATURE_NOT_FOUND",
        "指定された生物が存在しません",
        404
      );
    }

    // ⑤ 生成ジョブIDから体験IDを取得
    const { data: job, error: jobError } =
      await supabase
        .from("generation_jobs")
        .select("id, experience_id")
        .eq("id", creature.generation_job_id)
        .maybeSingle();

    if (jobError) {
      throw jobError;
    }

    if (!job) {
      return errorResponse(
        "GENERATION_JOB_NOT_FOUND",
        "生成ジョブが存在しません",
        404
      );
    }

    // ⑥ 体験IDから端末IDを取得
    const { data: experience, error: experienceError } =
      await supabase
        .from("experiences")
        .select("id, device_id")
        .eq("id", job.experience_id)
        .maybeSingle();

    if (experienceError) {
      throw experienceError;
    }

    if (!experience) {
      return errorResponse(
        "EXPERIENCE_NOT_FOUND",
        "指定された体験が存在しません",
        404
      );
    }

    // ⑦ PostgreSQL関数を実行
    // 放出・展示登録・イベント発行・体験終了を
    // 同一トランザクションで処理する
    const { data, error } = await supabase.rpc(
      "release_creature",
      {
        p_device_id: experience.device_id,
        p_experience_id: experience.id,
        p_creature_id: creature.id,
>>>>>>> feature/backend
        p_name: trimmedName,
      }
    );

    // ⑧ DBエラーの処理
    if (error) {
      console.error("放出登録エラー:", error);

      if (error.message.includes("INVALID_NAME")) {
        return errorResponse(
          "INVALID_NAME",
          "生物名が不正です",
          400
        );
      }

      if (error.message.includes("DEVICE_NOT_ALLOWED")) {
        return errorResponse(
          "DEVICE_NOT_ALLOWED",
          "この端末は利用できません",
          403
        );
      }

      if (error.message.includes("EXPERIENCE_NOT_FOUND")) {
        return errorResponse(
          "EXPERIENCE_NOT_FOUND",
          "指定された体験が存在しません",
          404
        );
      }

      if (
        error.message.includes("GENERATION_JOB_NOT_FOUND")
      ) {
        return errorResponse(
          "GENERATION_JOB_NOT_FOUND",
          "生成ジョブが存在しません",
          404
        );
      }

      if (error.message.includes("CREATURE_NOT_FOUND")) {
        return errorResponse(
          "CREATURE_NOT_FOUND",
          "指定された生物が存在しません",
          404
        );
      }

      if (error.message.includes("ALREADY_RELEASED")) {
        return errorResponse(
          "ALREADY_RELEASED",
          "この生物はすでに別の名前で放出されています",
          409
        );
      }

      if (
        error.message.includes("EXPERIENCE_NOT_ACTIVE")
      ) {
        return errorResponse(
          "EXPERIENCE_NOT_ACTIVE",
          "体験が有効ではありません",
          409
        );
      }

      if (error.message.includes("IMAGE_NOT_FOUND")) {
        return errorResponse(
          "IMAGE_NOT_FOUND",
          "生物の画像がまだ登録されていません",
          409
        );
      }

      return errorResponse(
        "RELEASE_FAILED",
        "放出登録に失敗しました",
        500
      );
    }

    // ⑨ RPCの戻り値を確認
    if (
      !data ||
      typeof data.already_released !== "boolean" ||
      data.creature_id !== creature.id
    ) {
      console.error("放出RPCの戻り値が不正です:", data);

      return errorResponse(
        "INVALID_RELEASE_RESULT",
        "放出結果の取得に失敗しました",
        500
      );
    }

    // ⑩ API仕様書に準拠した成功レスポンス
    return NextResponse.json(
      {
        success: true,
        data: {
          creature_id: data.creature_id,
          experience_status: "completed",
        },
        error: null,
      },
      {
        status: data.already_released ? 200 : 201,
      }
    );

  } catch (error) {
    console.error("予期しないエラー:", error);

    return errorResponse(
      "INTERNAL_SERVER_ERROR",
      "サーバーエラーが発生しました",
      500
    );
  }
}
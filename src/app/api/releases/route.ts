import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    // ① リクエストを取得
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "JSON形式が不正です" },
        { status: 400 }
      );
    }

    if (
      typeof body !== "object" ||
      body === null ||
      Array.isArray(body)
    ) {
      return NextResponse.json(
        { error: "リクエスト形式が不正です" },
        { status: 400 }
      );
    }

    const {
      device_id,
      experience_id,
      creature_id,
      name,
    } = body as Record<string, unknown>;

    // ② 端末IDの検証
    if (
      typeof device_id !== "string" ||
      device_id.trim().length === 0 ||
      device_id.length > 100
    ) {
      return NextResponse.json(
        { error: "端末IDが不正です" },
        { status: 400 }
      );
    }

    // UUIDの形式
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    // ③ 体験IDの検証
    if (
      typeof experience_id !== "string" ||
      !uuidPattern.test(experience_id)
    ) {
      return NextResponse.json(
        { error: "体験IDが不正です" },
        { status: 400 }
      );
    }

    // ④ 生物IDの検証
    if (
      typeof creature_id !== "string" ||
      !uuidPattern.test(creature_id)
    ) {
      return NextResponse.json(
        { error: "生物IDが不正です" },
        { status: 400 }
      );
    }

    // ⑤ 名前の検証
    if (typeof name !== "string") {
      return NextResponse.json(
        { error: "生物名が不正です" },
        { status: 400 }
      );
    }

    const trimmedName = name.trim();
    const nameLength = Array.from(trimmedName).length;

    if (nameLength === 0 || nameLength > 30) {
      return NextResponse.json(
        { error: "生物名は1〜30文字で入力してください" },
        { status: 400 }
      );
    }

    // ⑥ PostgreSQL関数を実行
    const { data, error } = await supabase.rpc(
      "release_creature",
      {
        p_device_id: device_id,
        p_experience_id: experience_id,
        p_creature_id: creature_id,
        p_name: trimmedName,
      }
    );

    // ⑦ DBエラーの処理
    if (error) {
      console.error("放出登録エラー:", error);

      if (error.message.includes("INVALID_NAME")) {
        return NextResponse.json(
          { error: "生物名が不正です" },
          { status: 400 }
        );
      }

      if (error.message.includes("DEVICE_NOT_ALLOWED")) {
        return NextResponse.json(
          { error: "この端末は利用できません" },
          { status: 403 }
        );
      }

      if (error.message.includes("EXPERIENCE_NOT_FOUND")) {
        return NextResponse.json(
          { error: "指定された体験が存在しません" },
          { status: 404 }
        );
      }

      if (
        error.message.includes("GENERATION_JOB_NOT_FOUND")
      ) {
        return NextResponse.json(
          { error: "生成ジョブが存在しません" },
          { status: 404 }
        );
      }

      if (error.message.includes("CREATURE_NOT_FOUND")) {
        return NextResponse.json(
          { error: "指定された生物が存在しません" },
          { status: 404 }
        );
      }

      if (error.message.includes("ALREADY_RELEASED")) {
        return NextResponse.json(
          { error: "この生物はすでに別の名前で放出されています" },
          { status: 409 }
        );
      }

      if (
        error.message.includes("EXPERIENCE_NOT_ACTIVE")
      ) {
        return NextResponse.json(
          { error: "体験が有効ではありません" },
          { status: 409 }
        );
      }

      if (error.message.includes("IMAGE_NOT_FOUND")) {
        return NextResponse.json(
          { error: "生物の画像がまだ登録されていません" },
          { status: 409 }
        );
      }

      return NextResponse.json(
        { error: "放出登録に失敗しました" },
        { status: 500 }
      );
    }

    // RPCの戻り値を確認
    if (
      !data ||
      typeof data.already_released !== "boolean"
    ) {
      console.error("放出RPCの戻り値が不正です:", data);

      return NextResponse.json(
        { error: "放出結果の取得に失敗しました" },
        { status: 500 }
      );
    }

    // ⑧ 成功レスポンス
    const alreadyReleased = data.already_released;

    return NextResponse.json(
      {
        message: alreadyReleased
          ? "この生物はすでに放出されています"
          : "放出登録成功",
        release: data,
      },
      { status: alreadyReleased ? 200 : 201 }
    );

  } catch (error) {
    console.error("予期しないエラー:", error);

    return NextResponse.json(
      { error: "サーバーエラーが発生しました" },
      { status: 500 }
    );
  }
}
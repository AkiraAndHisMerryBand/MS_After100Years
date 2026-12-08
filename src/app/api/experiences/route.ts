import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const deviceId = body?.device_id;
    const environment = body?.environment;

    // 端末IDのバリデーション
    if (
      typeof deviceId !== "string" ||
      deviceId.trim().length === 0 ||
      deviceId.length > 100
    ) {
      return NextResponse.json(
        { error: "device_idが不正です" },
        { status: 400 }
      );
    }

    // 環境のバリデーション
    if (
      environment !== "land" &&
      environment !== "ocean" &&
      environment !== "cave"
    ) {
      return NextResponse.json(
        { error: "environmentが不正です" },
        { status: 400 }
      );
    }

    // 登録済み端末か確認
    const { data: device, error: deviceError } = await supabase
      .from("devices")
      .select("id, is_enabled")
      .eq("id", deviceId)
      .maybeSingle();

    if (deviceError) {
      console.error("端末取得エラー:", deviceError);

      return NextResponse.json(
        { error: "端末情報の取得に失敗しました" },
        { status: 500 }
      );
    }

    // 未登録または無効化された端末を拒否
    if (!device || !device.is_enabled) {
      return NextResponse.json(
        { error: "利用できない端末です" },
        { status: 403 }
      );
    }

    // 体験を開始
    const { data, error } = await supabase
      .from("experiences")
      .insert({
        device_id: deviceId,
        environment: environment,
        status: "active",
      })
      .select()
      .single();

    if (error) {
      // 同一端末で進行中の体験が存在する場合
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "進行中の体験が既に存在します" },
          { status: 409 }
        );
      }

      console.error("体験開始エラー:", error);

      return NextResponse.json(
        { error: "体験の開始に失敗しました" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: "体験開始成功",
        experience: data,
      },
      { status: 201 }
    );

  } catch (error) {
    console.error("体験開始処理エラー:", error);

    return NextResponse.json(
      { error: "リクエストの処理に失敗しました" },
      { status: error instanceof SyntaxError ? 400 : 500 }
    );
  }
}
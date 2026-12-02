import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";

export async function GET(request: NextRequest) {
  try {
    const afterIdParam =
      request.nextUrl.searchParams.get("after_id");

    const afterId = Number(afterIdParam ?? "0");

    // イベントIDのバリデーション
    if (!Number.isSafeInteger(afterId) || afterId < 0) {
      return NextResponse.json(
        { error: "after_idが正しくありません" },
        { status: 400 }
      );
    }

    // 指定されたIDより新しいイベントを取得
    const { data, error } = await supabase
      .from("display_events")
      .select(`
        id,
        creature_id,
        event_type,
        created_at,
        creatures!inner (
          id,
          name,
          environment,
          parameters,
          features,
          description
        )
      `)
      .gt("id", afterId)
      .order("id", { ascending: true })
      .limit(100);

    if (error) {
      console.error("展示イベント取得エラー:", error);

      return NextResponse.json(
        { error: "展示イベント取得に失敗しました" },
        { status: 500 }
      );
    }

    // 最後に取得したイベントID
    const lastEventId =
      data.length > 0
        ? data[data.length - 1].id
        : afterId;

    return NextResponse.json(
      {
        message: "展示イベント取得成功",
        last_event_id: lastEventId,
        events: data,
      },
      { status: 200 }
    );

  } catch (error) {
    console.error("展示イベント取得エラー:", error);

    return NextResponse.json(
      { error: "サーバーエラーが発生しました" },
      { status: 500 }
    );
  }
}
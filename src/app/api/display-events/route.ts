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

    // 指定されたIDより新しいイベントを全環境から取得
    const { data, error } = await supabase
      .from("display_events")
      .select(`
        id,
        creature_id,
        environment,
        display_order,
        event_type,
        asset_id,
        previous_asset_id,
        created_at,
        creatures!display_events_creature_id_fkey!inner (
          id,
          name,
          environment,
          parameters,
          features,
          description,
          released_at
        ),
        generation_assets!display_events_asset_creature_fkey!inner (
          id,
          asset_type,
          storage_path,
          file_format,
          file_size,
          checksum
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

    const events = data ?? [];

    // 最後に取得したイベントID
    const lastEventId =
      events.length > 0
        ? events[events.length - 1].id
        : afterId;

    return NextResponse.json(
      {
        message: "展示イベント取得成功",
        last_event_id: lastEventId,
        events: events,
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
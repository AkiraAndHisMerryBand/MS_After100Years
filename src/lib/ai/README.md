# AI 生成ライブラリ

ワーカー等のサーバー側から使う。Webルート・DB・Unityの実装はこのライブラリに含めない。

## バックエンドへの接続

```ts
import { generateCreature } from "@/lib/ai/generate";
import { getGenerationProvider } from "@/lib/ai/provider";

const provider = getGenerationProvider();
const result = await generateCreature(provider, { environment, parameters }, async image => {
  // ここで image.bytes と image.contentType を保存してから、画像を公開する。
  // await saveAndPublishImage(image);
});

if (result.status === "COMPLETED") {
  // result.model.bytes (GLB 2.0) を保存・登録してから、ジョブを完了にする。
} else {
  // モデルは null。既に公開した画像を残して FALLBACK_2D として扱う。
}
```

- 入力は `land / ocean / cave` と `temperature, space, brightness, food, predators`（各1〜10の整数）。
- 画像コールバックの完了後に3Dを開始する。画像生成・コールバックの失敗は例外になり、3Dは開始しない。3D生成・取得の失敗は画像付きの `FALLBACK_2D`。
- 画像の型はPNG・JPEG・WebP。既存の画像配信を `image.png` 固定のまま使うなら保存前にPNG化する。拡張子だけ変えない。
- DBへの書き込み、配信URL、ステータス更新、同時実行数・二重起動防止は呼び出し側。生成全体をHTTPリクエスト中に待たせず、ワーカーで実行する。
- `tripoTaskId` は内部情報。タイムアウト時にIDを取得済みなら例外にも残る。実APIのキー・署名付きURL・生エラーは公開しない。

### バックエンド側の受け入れ確認

1. 画像の保存・公開が完了するまで 3D の生成は始まらない。
2. 画像の生成・取得・保存に失敗したら、3D を開始せず、ジョブを失敗として扱う。
3. 3D だけ失敗したら `FALLBACK_2D` とし、保存済みの画像とそのURLを残す。

通常テストはこの順序と分岐をローカル応答で確認する。実際の DB・配信先との接続はバックエンド側で確認する。

## 設定とタイムアウト

- `AI_PROVIDER=mock`: 開発環境限定。PNGと検証用GLBを返す。既存の `/api/ai` もモック専用のまま。
- `AI_PROVIDER=tripo`: サーバー環境変数 `TRIPO_API_KEY` が必須。実生成はクレジットを消費する。
- `TRIPO_ASSET_HOSTS`: 必要な場合のみ、公式CDNなど検証済みホスト名をカンマ区切りで追加。URLやワイルドカードは指定しない。

既定は5秒間隔で状態確認し、画像タスクは3分・3Dタスクは5分で待機終了。
状態取得GETの一時障害は既存のタスクIDで最大3回連続で再試行し、429の待機指示も尊重する。
生成POSTは再送しない。待機タイムアウトはTripo上の実行を取り消さないため、ジョブ全体を無条件で再投入しない。
[Tripoのレート制限](https://developers.tripo3d.ai/en/docs/rate-limits)

### 体験画面から切り替える

通常の `POST /api/creatures` もサーバー側の `AI_PROVIDER` を参照する。設定変更後はサーバーを再起動。

- 開発：`AI_PROVIDER=mock` + `npm run dev`。既存の固定画像で放出を確認できる。通常ルートのモックは画像のみ。
- 実生成：`AI_PROVIDER=tripo` とチャージ先アカウントの `TRIPO_API_KEY` をサーバーに設定。既存の Supabase と `ASSET_ROOT_PATH`、端末認証の設定は別途必要。
- 未設定・無効な設定は 503。自動でモックに切り替えない。
- Tripo の画像は最初に PNG で保存して返す。3D はレスポンス後に生成し、登録が完了したら放出済みの画像展示を GLB に差し替える。3D で失敗しても画像は残る。
- 3D の後続処理は Next.js の `after` を使う。本番はサーバーの処理時間上限を確認すること。再起動や強制終了をまたぐ再開は実装していない。同じ体験の生成を無条件に再送しない。


## 動作確認（Node 24）

通常のクレジット不要テスト：

```powershell
node --conditions=react-server --test test/ai-tripo.test.ts
```

クレジット付与後、消費してよいことを確認してから1体だけ実生成する場合：
`TRIPO_API_KEY` を現在のシェルに安全に設定し、次を実行する。画像・3Dを各1回生成し、所要時間を出す。フォールバックだけでは合格にしない。

出力先はテストの診断に表示される OS の一時フォルダ（`tripo-smoke-*`）。必要なファイルは一時フォルダが消える前に移しておく。

- `image.png` / `image.jpg` / `image.webp`: 実ファイル形式のまま 3D の開始前に保存。
- `model.glb`: 3D 成功時のみ保存。3D 失敗時は画像を残す。
- `report.json`: 画像・3D ごとのタスクID、所要時間（生成待ちと取得を含む）、バイト数、[Tripo が返した消費クレジット](https://developers.tripo3d.ai/en/docs/task-query)、結果を保存。クレジット値が返らなければ `null`（未確認）で、0 とは区別する。API キーや署名付きURLは記録しない。

```powershell
$env:TRIPO_RUN_PAID_SMOKE = "1"
try {
  node --conditions=react-server --test --test-name-pattern="live Tripo" test/ai-tripo.test.ts
} finally {
  Remove-Item Env:TRIPO_RUN_PAID_SMOKE
}
```

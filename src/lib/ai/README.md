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

## 設定とタイムアウト

- `AI_PROVIDER=mock`: 開発環境限定。PNGと検証用GLBを返す。既存の `/api/ai` もモック専用のまま。
- `AI_PROVIDER=tripo`: サーバー環境変数 `TRIPO_API_KEY` が必須。実生成はクレジットを消費する。
- `TRIPO_ASSET_HOSTS`: 必要な場合のみ、公式CDNなど検証済みホスト名をカンマ区切りで追加。URLやワイルドカードは指定しない。

既定は5秒間隔で状態確認し、画像タスクは3分・3Dタスクは5分で待機終了。
状態取得GETの一時障害は既存のタスクIDで最大3回連続で再試行し、429の待機指示も尊重する。
生成POSTは再送しない。待機タイムアウトはTripo上の実行を取り消さないため、ジョブ全体を無条件で再投入しない。
[Tripoのレート制限](https://developers.tripo3d.ai/en/docs/rate-limits)

## 動作確認（Node 24）

通常のクレジット不要テスト：

```powershell
node --conditions=react-server --test test/ai-tripo.test.ts
```

クレジット付与後、消費してよいことを確認してから1体だけ実生成する場合：
`TRIPO_API_KEY` を現在のシェルに安全に設定し、次を実行する。画像・3Dを各1回生成し、所要時間を出す。フォールバックだけでは合格にしない。

```powershell
$env:TRIPO_RUN_PAID_SMOKE = "1"
try {
  node --conditions=react-server --test --test-name-pattern="live Tripo" test/ai-tripo.test.ts
} finally {
  Remove-Item Env:TRIPO_RUN_PAID_SMOKE
}
```

# AI生成モック（開発専用）

Tripo API・Supabase・SSDは使いません。環境別の既存PNGと簡単な四面体のGLBを返すので、APIを呼ぶ側で画像先行表示と3Dへの切替を試せます。体験画面・展示API・Unityへの組み込みは別です。

## 起動（PowerShell）

```powershell
$env:AI_PROVIDER = "mock"
npm run dev
```

別のターミナルで疎通テスト：

```powershell
node test/ai-mock.test.ts http://127.0.0.1:3000
```

## API

`POST /api/ai` に以下をJSONで送信（HTTP 202、`job.id` を返す）。

```json
{
  "environment": "land",
  "temperature": 5,
  "space": 5,
  "brightness": 5,
  "food": 5,
  "predators": 5,
  "scenario": "success"
}
```

`GET /api/ai?id=<job.id>` をポーリングし、`job.image_url` と `job.model_url` が返ったらそのURLからアセットを取得。URLは同じサーバー基準の相対パスです。

| シナリオ | 約2秒後 | 約10秒後 |
| --- | --- | --- |
| `success`（既定） | `MODEL_GENERATING` + PNG | `COMPLETED` + PNG・GLB |
| `model_failure` | `MODEL_GENERATING` + PNG | `FALLBACK_2D` + PNG |
| `image_failure` | `FAILED`、アセットなし | 同左 |

最初は `IMAGE_GENERATING`。ジョブはプロセス内のみで30分後に期限切れ（最大100件）。待ち時間・失敗は疑似挙動で、実APIのリトライ、実測時間、クレジット消費、Tripoの同時実行枠は検証しません。開発環境かつ `AI_PROVIDER=mock` のときだけ有効です。
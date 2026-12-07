# 端末登録（バックエンド）

## DB準備（この作業では実DBに適用しない）

- `supabase/migrations/20261207031000_device_registration.sql` を適用前にレビューする。
- 実DBの `devices.id` と `experiences.device_id` が同じ端末IDを扱うこと、外部キー、`aborted` が許可されること、各端末の active が既に重複していないことを確認する。重複がある場合、マイグレーションは失敗し、自動削除・上書きはしない。
- スタッフが `tablet-01`、`tablet-02`、`tablet-03` について、次のコマンドで個別に登録トークンとハッシュを作り、対応する `devices` の行を事前登録する。平文トークンは端末にだけ渡す。登録トークンは1回のみ使用可能で、不用になったらDBの登録ハッシュを消す。

```powershell
node -e "const c=require('node:crypto'),t=c.randomBytes(32).toString('base64url'); process.stdout.write(JSON.stringify({registration_token:t,registration_token_hash:c.createHash('sha256').update(t).digest('hex')}))"
```

権限のあるスタッフが該当行の `registration_token_hash` を設定する。端末交換・再登録では新しいハッシュを設定するのと同時に `session_token_hash` と `session_expires_at` をNULLにして旧セッションを失効させる。既存体験は維持する。端末の利用停止には `is_enabled=false` を使う。復旧時は旧Cookieを再有効化せず、新しいトークンで再登録する。

## API

| Method | Path | 入力 / 成功 |
|---|---|---|
| POST | /api/devices/register | JSON `registration_token` のみ。200で `data.device_id` と `Set-Cookie` |
| GET | /api/devices/me | Cookie。200で `data.device_id` |
| GET | /api/experiences/current | Cookie。200で進行中の体験、なければ `data: null` |
| POST | /api/experiences | CookieとJSON `environment`。新規201、同じ環境で既存200、別環境で既存409。旧 `experience` も返すが、送られた `device_id` は使わない |
| PATCH | /api/experiences/[id] | 所有端末の進行中体験を中断扱いにする。正常終了は放出RPC |
| POST | /api/releases | CookieとJSON `creature_id`・`name`。所有者を確認して既存RPCを呼ぶ |

端末Cookieは30日、HttpOnly、Secure、SameSite=Strict。トークンなし・期限切れは401、無効端末・所有者不一致は403。登録トークンが無効・使用済みなら401。アプリケーションログや応答JSONにセッショントークンは出さない。本番のCookie設定をHTTP用に緩めない。HTTPベースのテストでCookieを渡す場合はテストクライアントから明示送信する。

フロントの登録画面・登録URLの受け取り方、実タブレットのHTTPS、実DB適用・実DBでの同時実行確認はこの変更に含まない。既存フロントからは、登録Cookieのない状態で体験を開始できない。環境コードは現行の land / ocean / cave を維持。

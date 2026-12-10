# Unity display image API

1. Set `UNITY_ASSET_API_TOKEN` in the API server's local environment and restart the server. Use a random token (32–128 base64url characters), e.g. generate one locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Do not commit it, hard-code it in Unity, or reuse a tablet session or a Supabase key.
2. Use `asset_id` from `GET /api/display` (or a display event) for a currently shown PNG.
3. Request `GET /api/unity/assets/{assetId}` with `Authorization: Bearer <token>`. Success is raw `image/png`, not JSON. Only active display assets of type image and format PNG are served. The visitor image API and its owner checks are unchanged.

| Status | Meaning |
| --- | --- |
| 200 | PNG bytes |
| 400 | Invalid asset ID |
| 401 | Missing or wrong Unity token |
| 404 | Not an active display PNG or its file is missing |
| 503 | Unity token is not configured |
| 500 | Storage or database failure |

Use `http://127.0.0.1:3000` for one-PC testing. Keep the token local to the two processes and use HTTPS before sending it across a network. Only the server reads `ASSET_ROOT_PATH`; Unity does not need access to the SSD. This endpoint does not serve GLB yet.

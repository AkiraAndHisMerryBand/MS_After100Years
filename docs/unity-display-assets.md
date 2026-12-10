# Unity display and asset API

The API server is the only process that reads `ASSET_ROOT_PATH` (the SSD).
Unity starts by requesting the current `GET /api/display` list and refreshes it
every five seconds. An unsuccessful request does not remove existing creatures.
A successful list is authoritative for removing creatures, and matching
creature/asset IDs are not spawned twice. Each environment uses the existing
scene spawn planner. A model replacement keeps the existing pose when the
environment has not changed.

## Configuration

- Use the same random `UNITY_ASSET_API_TOKEN` on the API server and Unity
  (32–128 base64url characters). Generate one with
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
  Do not commit it, hard-code it in Unity, or reuse a tablet or Supabase credential.
- Unity uses `UNITY_DISPLAY_API_BASE_URL` or defaults to `http://127.0.0.1:3000`.
  Start the API server and Unity from an environment with the token set. Restart
  already-running processes to read changed values.
- For one-PC testing, use loopback HTTP. For a separate Unity PC, use the server's
  HTTPS URL and a trusted certificate; the bearer token is not sent on non-loopback HTTP.
  No shared drive is required.

## Asset transport

Use the active `asset_id` from the display list.

- `GET /api/unity/assets/{assetId}` with `Authorization: Bearer <token>` returns
  raw `image/png` or `model/gltf-binary` bytes.
- `GET /api/unity/assets/{assetId}?fallback=image` requests the PNG for that same
  active creature if its current GLB cannot be loaded. Unity keeps the last
  displayed view while retrying the model. GLBs must be self-contained.
- A missing/invalid token gets 401, an unconfigured server gets 503, invalid
  IDs get 400, and absent/non-displayed assets get 404. Storage inconsistencies
  return 500. Visitor cookies and owner checks are unchanged.

## SSD model test

On the server PC set `ASSET_ROOT_PATH=D:/creature-assets`. Models are stored as
`<creature_id>/model.glb` relative to that directory. Unity never reads the drive
or receives a local path to open. `MainScenes` uses the display polling component;
the legacy stand-alone local GLB loader is removed.

For a new fixture, place a self-contained GLB at that location and use the
development-only `POST /api/test-model-assets` with the Unity bearer token and JSON
`{"creature_id":"<creature UUID>"}` to register the existing file. This does not
change the current display selection. Verify that `/api/display` returns the
model's `asset_id` for the creature, then Unity downloads it from the asset API.
A successful spawn logs `Unity exhibit ready: ... GLB`.

## Optional one-image overlay

Set `UNITY_PREVIEW_CREATURE_ID` to an active PNG creature's UUID before launching
Unity to show a diagnostic overlay in the Game view. This is separate from
normal world placement and can be left unset for the exhibition.

// Node 24: node --test test/unity-display-assets.test.ts
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";

const creature = "00000000-0000-4000-8000-000000000001";
const imageId = "00000000-0000-4000-8000-000000000002";
const modelId = "00000000-0000-4000-8000-000000000003";
const animatedId = "00000000-0000-4000-8000-000000000004";
const inactiveId = "00000000-0000-4000-8000-000000000005";
const brokenId = "00000000-0000-4000-8000-000000000006";
const unsafeId = "00000000-0000-4000-8000-000000000007";
const sizeId = "00000000-0000-4000-8000-000000000008";
const token = "A".repeat(43);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const glb = Buffer.from("glTFfixture");
type RecordRow = Record<string, unknown>;
function asset(asset_type: string, file_format: string, file: string, file_size: number): RecordRow {
  return { creature_id: creature, asset_type, file_format, storage_path: `${creature}/${file}`, file_size };
}
const image = asset("image", "png", "image.png", png.length);
const model = asset("model", "glb", "model.glb", glb.length);
const animated = asset("animated_model", "glb", "animated_model.glb", glb.length);
const fixtures: Record<string, RecordRow[]> = {
  display_state: [
    { asset_id: imageId, is_active: true, creature_id: creature, generation_assets: image },
    { asset_id: modelId, is_active: true, creature_id: creature, generation_assets: model },
    { asset_id: animatedId, is_active: true, creature_id: creature, generation_assets: animated },
    { asset_id: inactiveId, is_active: false, creature_id: creature, generation_assets: model },
    { asset_id: brokenId, is_active: true, creature_id: creature, generation_assets: model },
    { asset_id: unsafeId, is_active: true, creature_id: creature, generation_assets: { ...model, storage_path: "../not-exhibit.glb" } },
    { asset_id: sizeId, is_active: true, creature_id: creature, generation_assets: { ...image, file_size: 999 } },
  ],
  generation_assets: [image, model, animated],
};
let missingModel = false;
let reads = 0;
const fakeDb = {
  from(table: string) {
    let rows = fixtures[table];
    assert(rows);
    const query = {
      select() { return query; },
      eq(key: string, value: unknown) { rows = rows.filter(row => row[key] === value); return query; },
      limit(count: number) { rows = rows.slice(0, count); return query; },
      maybeSingle() { assert(rows.length <= 1); return query; },
      async overrideTypes() { return { data: rows[0] ?? null, error: null }; },
      then(resolve: (result: { data: RecordRow | null; error: null }) => unknown) {
        return Promise.resolve(resolve({ data: rows[0] ?? null, error: null }));
      },
    };
    return query;
  },
};
const read = async (path: string) => {
  reads++;
  if (path === image.storage_path) return png;
  if ((!missingModel && path === model.storage_path) || path === animated.storage_path) return glb;
  throw Object.assign(new Error("Not found"), { code: "ENOENT" });
};
Object.assign(globalThis, { unityAssetsRouteTestDb: fakeDb, unityAssetsRouteTestRead: read });
type Resolve = (specifier: string, context: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as typeof nodeModule & {
  registerHooks(hooks: { resolve(specifier: string, context: Parameters<Resolve>[1], next: Resolve):
    ReturnType<Resolve> & { shortCircuit?: boolean } }): { deregister(): void };
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/supabase")
      return { url: "data:text/javascript,export const supabase=globalThis.unityAssetsRouteTestDb", shortCircuit: true };
    if (specifier === "@/lib/assetStorage")
      return { url: "data:text/javascript,export const readCreatureAsset=globalThis.unityAssetsRouteTestRead", shortCircuit: true };
    if (specifier === "@/lib/unityAssetAuth") return next(new URL("../src/lib/unityAssetAuth.ts", import.meta.url).href, context);
    if (specifier === "next/server") return next("next/server.js", context);
    if (context.parentURL === import.meta.url && specifier.startsWith("../src/"))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { NextRequest } = await import("next/server");
const { GET } = await import("../src/app/api/unity/assets/[assetId]/route");
hooks.deregister();

function get(assetId: string, query = "", credential: string | false = token) {
  return GET(new NextRequest(`http://127.0.0.1/api/unity/assets/${assetId}${query}`, {
    headers: credential ? { Authorization: `Bearer ${credential}` } : {},
  }), { params: Promise.resolve({ assetId }) });
}
const saved = process.env.UNITY_ASSET_API_TOKEN;
try {
  await test("fails closed and checks credentials before accessing storage", async () => {
    delete process.env.UNITY_ASSET_API_TOKEN;
    assert.equal((await get(imageId)).status, 503);
    process.env.UNITY_ASSET_API_TOKEN = token;
    assert.equal((await get(imageId, "", false)).status, 401);
    assert.equal((await get(modelId, "", "B".repeat(43))).status, 401);
    assert.equal((await get("invalid")).status, 400);
    assert.equal(reads, 0);
  });
  await test("serves active PNG, GLB and animated GLB with the corresponding MIME type", async () => {
    for (const [id, mime, bytes] of [
      [imageId, "image/png", png], [modelId, "model/gltf-binary", glb], [animatedId, "model/gltf-binary", glb],
    ] as const) {
      const response = await get(id);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), mime);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
    }
  });
  await test("returns fallback from the same active creature and denies inactive assets", async () => {
    missingModel = true;
    assert.equal((await get(brokenId)).status, 404);
    const response = await get(brokenId, "?fallback=image");
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    assert.equal((await get(inactiveId)).status, 404);
    assert.equal((await get(inactiveId, "?fallback=image")).status, 404);
    assert.equal((await get(modelId, "?fallback=model")).status, 400);
    missingModel = false;
  });
  await test("rejects inconsistent storage path and file length", async () => {
    const before = reads;
    assert.equal((await get(unsafeId)).status, 500);
    assert.equal(reads, before);
    assert.equal((await get(sizeId)).status, 500);
  });
} finally {
  if (saved === undefined) delete process.env.UNITY_ASSET_API_TOKEN;
  else process.env.UNITY_ASSET_API_TOKEN = saved;
}

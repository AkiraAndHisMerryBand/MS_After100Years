// Node 24. No network, real database, filesystem asset writes, or Tripo calls.
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { test } from "node:test";
import sharp from "sharp";
import type { NextRequest } from "next/server";

type Row = Record<string, unknown>;
const experienceId = "00000000-0000-4000-8000-000000000001";
const creatureId = "00000000-0000-4000-8000-000000000002";
const requestBody = {
  experience_id: experienceId, environment: "land",
  temperature: 5, space: 5, brightness: 5, food: 5, predators: 5,
};
const png = await sharp({ create: {
  width: 1, height: 1, channels: 3, background: "#00aaff",
} }).png().toBuffer();
const jpeg = await sharp(png).jpeg().toBuffer();
let rows: Record<string, Row[]>;
let pending: (() => Promise<void>)[];
let saved: Map<string, Buffer>;
let imageCalls: number;
let modelCalls: number;
let failImage: boolean;
let failModel: boolean;
const db = {
  from(table: string) {
    let insert: Row | undefined;
    let update: Row | undefined;
    let first = false;
    const filters: ((row: Row) => boolean)[] = [];
    const q = {
      select() { return q; },
      eq(key: string, value: unknown) { filters.push(row => row[key] === value); return q; },
      in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return q; },
      insert(row: Row) { insert = row; return q; },
      update(row: Row) { update = row; return q; },
      single() { first = true; return q; },
      maybeSingle() { first = true; return q; },
      then(res: (value: { data: Row | Row[] | null; error: unknown }) => unknown) {
        const storage = rows[table];
        if (insert && table === "generation_jobs" &&
            storage.some(row => row.experience_id === insert?.experience_id)) {
          return res({ data: null, error: { code: "23505" } });
        }
        let selected = storage.filter(row => filters.every(filter => filter(row)));
        if (insert) {
          const id = table === "creatures" ? creatureId : table + storage.length;
          const record = { id, ...insert };
          storage.push(record);
          selected = [record];
        }
        if (update) selected.forEach(row => Object.assign(row, update));
        return res({ data: first ? selected[0] ?? null : selected, error: null });
      },
    };
    return q;
  },
};
Object.assign(globalThis, { exhibitionRouteTest: {
  db,
  response(body: unknown, init?: ResponseInit) { return Response.json(body, init); },
  after(callback: () => Promise<void>) { pending.push(callback); },
  provider() {
    if (process.env.AI_PROVIDER !== "tripo" && process.env.AI_PROVIDER !== "mock") throw Error("unset");
    return {
      async generateImage() {
        imageCalls++;
        assert.equal(rows.generation_jobs[0].status, "IMAGE_GENERATING");
        if (failImage) throw new Error("test image failure");
        return process.env.AI_PROVIDER === "mock"
          ? { bytes: png, contentType: "image/png" }
          : { bytes: jpeg, contentType: "image/jpeg", tripoTaskId: "fake-id" };
      },
      async generateModel(image: { tripoTaskId?: string }) {
        modelCalls++;
        assert.equal(image.tripoTaskId, "fake-id");
        assert(saved.has("image.png"));
        assert.equal(rows.generation_jobs[0].status, "MODEL_GENERATING");
        if (failModel) throw new Error("test model failure");
        return { bytes: Buffer.from("fake GLB"), contentType: "model/gltf-binary" };
      },
    };
  },
  save(id: string, file: string, bytes: Buffer) {
    assert.equal(id, creatureId);
    saved.set(file, bytes);
    return { storage_path: id + "/" + file, file_format: file.split(".")[1], file_size: bytes.length, checksum: "fake" };
  },
}});
type Resolve = (s: string, c: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as typeof nodeModule & {
  registerHooks(h: { resolve(s: string, c: Parameters<Resolve>[1], n: Resolve): ReturnType<Resolve> & { shortCircuit?: boolean } }): { deregister(): void };
};
function stub(script: string) { return { url: "data:text/javascript," + encodeURIComponent(script), shortCircuit: true }; }
const hooks = registerHooks({ resolve(s, c, next) {
  const g = "globalThis.exhibitionRouteTest";
  if (s === "next/server") return stub("export const NextRequest=globalThis.Request,NextResponse={json:" + g + ".response},after=" + g + ".after");
  if (/\bsupabase$/.test(s)) return stub("export const supabase=" + g + ".db");
  if (/\bassetStorage$/.test(s)) return stub("export const saveCreatureAsset=" + g + ".save");
  if (s === "@/lib/deviceAuth") return stub("export const authenticateDevice=()=> 'device-1', wrongDevice=()=>new Response(null,{status:403});");
  if (s === "@/lib/ai/provider") return stub("export const getGenerationProvider=" + g + ".provider");
  if (s.startsWith("@/")) return next(new URL("../src/" + s.slice(2) + ".ts", import.meta.url).href, c);
  if (c.parentURL === import.meta.url && s.startsWith("../src/")) return next(s + ".ts", c);
  return next(s,c);
}});
const { POST } = await import("../src/app/api/creatures/route");
const { promoteReleasedCreatureModel } = await import("../src/lib/ai/exhibition");
hooks.deregister();
function setup(mode: string) {
  process.env.AI_PROVIDER = mode;
  rows = {
    experiences: [{ id: experienceId, device_id: "device-1", status: "active", environment: "land" }],
    creatures: [], generation_jobs: [], generation_assets: [], display_state: [],
  };
  pending = [];
  saved = new Map();
  imageCalls = modelCalls = 0;
  failImage = failModel = false;
}
function create() {
  return POST(new Request("http://localhost/api/creatures", {
    method: "POST", body: JSON.stringify(requestBody),
  }) as NextRequest);
}
function showImage() {
  rows.display_state.push({ creature_id: creatureId, is_active: true, asset_id: rows.generation_assets[0].id });
}
test("unset provider returns 503 without claiming a job", async () => {
  setup("");
  assert.equal((await create()).status, 503);
  assert.equal(rows.generation_jobs.length, 0);
});
test("mock still saves an image and never starts a model", async () => {
  setup("mock");
  assert.equal((await create()).status, 201);
  assert.equal(rows.generation_jobs[0].status, "IMAGE_COMPLETED");
  assert.equal(pending.length, 0);
});
test("Tripo branch claims before generation, publishes PNG first and promotes a released image after GLB", async () => {
  setup("tripo");
  const response = await create();
  assert.equal(response.status, 201);
  assert.equal((await response.json()).imageUrl, "/api/assets/" + creatureId + "/image");
  assert.equal(await sharp(saved.get("image.png")).metadata().then(x => x.format), "png");
  assert.equal(modelCalls, 0);
  assert.equal((await create()).status, 409);
  assert.equal(imageCalls, 1);
  showImage();
  rows.display_state.push({ creature_id: creatureId, is_active: false, asset_id: rows.generation_assets[0].id });
  assert.equal(pending.length, 1);
  await pending[0]();
  assert.equal(rows.generation_jobs[0].status, "COMPLETED");
  assert.equal(rows.display_state[0].asset_id, rows.generation_assets[1].id);
  assert.equal(rows.display_state[1].asset_id, rows.generation_assets[0].id);
});
test("a model registered before release can be picked after release", async () => {
  setup("tripo");
  assert.equal((await create()).status, 201);
  await pending[0]();
  showImage();
  await promoteReleasedCreatureModel(creatureId);
  assert.equal(rows.display_state[0].asset_id, rows.generation_assets[1].id);
});
test("a failed model preserves PNG and a failed image never schedules a model", async () => {
  setup("tripo");
  failModel = true;
  assert.equal((await create()).status, 201);
  showImage();
  await pending[0]();
  assert.equal(rows.generation_jobs[0].status, "FALLBACK_2D");
  assert.equal(rows.display_state[0].asset_id, rows.generation_assets[0].id);
  assert(saved.has("image.png"));
  assert(!saved.has("model.glb"));

  setup("tripo");
  failImage = true;
  assert.equal((await create()).status, 500);
  assert.equal(rows.generation_jobs[0].status, "FAILED");
  assert.equal(pending.length, 0);
});

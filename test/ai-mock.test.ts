import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

type MockJob = {
  id: string;
  status: "IMAGE_GENERATING" | "MODEL_GENERATING" | "COMPLETED" | "FALLBACK_2D" | "FAILED";
  image_url: string | null;
  model_url: string | null;
};

type MockJobResponse = { job: MockJob };

type MockGlb = {
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  buffers: { byteLength: number }[];
};

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
const request = (endpoint: string, init?: RequestInit) => fetch(new URL(endpoint, base), {
  ...init, signal: AbortSignal.timeout(15_000),
});
const post = (data: Record<string, string | number>) => request("/api/ai", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});
const params = { temperature: 5, space: 5, brightness: 5, food: 5, predators: 5 };
const invalid = await post({ ...params, environment: "land", food: 11 });
assert.equal(invalid.status, 400);

const readState = async (id: string): Promise<MockJob> => {
  const response = await request(`/api/ai?id=${id}`);
  assert.equal(response.status, 200);
  return ((await response.json()) as MockJobResponse).job;
};

async function waitFor(id: string, predicate: (job: MockJob) => boolean): Promise<MockJob> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const job = await readState(id);
    if (predicate(job)) return job;
    await sleep(200);
  }
  throw new Error(`Timed out polling job ${id}`);
}

const starts = await Promise.all([
  { environment: "land", scenario: "success" },
  { environment: "ocean", scenario: "model_failure" },
  { environment: "cave", scenario: "image_failure" },
].map(async (input) => {
  const response = await post({ ...params, ...input });
  assert.equal(response.status, 202);
  const { job } = (await response.json()) as MockJobResponse;
  assert.equal(job.status, "IMAGE_GENERATING");
  assert.equal(job.image_url, null);
  assert.equal(job.model_url, null);
  return job.id;
}));
assert.equal(new Set(starts).size, 3);
const [success, fallback, failure] = starts;

const firstImage = await waitFor(success, (job) => job.image_url !== null);
assert.equal(firstImage.status, "MODEL_GENERATING");
assert.equal(firstImage.model_url, null);
assert.ok(firstImage.image_url);
const pngResponse = await request(firstImage.image_url);
assert.equal(pngResponse.headers.get("content-type"), "image/png");
const png = Buffer.from(await pngResponse.arrayBuffer());
assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
assert.equal((await request(`/api/ai?id=${success}&asset=model`)).status, 404);

const [ready, fallbackReady, failed] = await Promise.all([
  waitFor(success, (job) => job.status === "COMPLETED"),
  waitFor(fallback, (job) => job.status === "FALLBACK_2D"),
  waitFor(failure, (job) => job.status === "FAILED"),
]);
assert.equal(ready.image_url, firstImage.image_url);
assert.ok(ready.model_url);
const modelResponse = await request(ready.model_url);
assert.equal(modelResponse.headers.get("content-type"), "model/gltf-binary");
const glb = Buffer.from(await modelResponse.arrayBuffer());
assert.equal(glb.subarray(0, 4).toString("ascii"), "glTF");
assert.equal(glb.readUInt32LE(4), 2);
assert.equal(glb.readUInt32LE(8), glb.length);
const jsonLength = glb.readUInt32LE(12);
const model = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength)) as MockGlb;
assert.equal(model.meshes[0].primitives[0].attributes.POSITION, 0);
assert.equal(model.buffers[0].byteLength, glb.readUInt32LE(20 + jsonLength));
assert.equal(glb.readUInt32LE(24 + jsonLength), 0x004e4942);
assert.ok(fallbackReady.image_url);
assert.equal((await request(fallbackReady.image_url)).status, 200);
assert.equal(fallbackReady.model_url, null);
assert.equal(failed.image_url, null);
assert.equal(failed.model_url, null);
console.log("AI mock: 3 parallel jobs, image-first, GLB, 2D fallback, image failure, validation passed.");

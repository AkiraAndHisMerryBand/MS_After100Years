// Node 24: node --conditions=react-server --test test/ai-tripo.test.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import * as nodeModule from "node:module";
import { test } from "node:test";
import { performance } from "node:perf_hooks";
import type { GenerationInput } from "../src/lib/ai/types";

type Resolve = (specifier: string, context: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as typeof nodeModule & {
  registerHooks(hooks: {
    resolve(specifier: string, context: Parameters<Resolve>[1], next: Resolve): ReturnType<Resolve>;
  }): { deregister(): void };
};
// Next resolves extensionless imports; enable the same for this standalone Node test.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const local = context.parentURL?.startsWith(new URL("../src/lib/", import.meta.url).href)
      || context.parentURL === import.meta.url;
    return next(local && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)
      ? specifier + ".ts" : specifier, context);
  },
});

const { createTripoProvider } = await import("../src/lib/ai/real");
const { getGenerationProvider } = await import("../src/lib/ai/provider");
const { generateCreature } = await import("../src/lib/ai/generate");
const { mockProvider } = await import("../src/lib/ai/mock");
hooks.deregister();

const input: GenerationInput = {
  environment: "ocean",
  parameters: { temperature: 3, space: 6, brightness: 2, food: 8, predators: 9 },
};

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

test("Tripo v3 HTTP contract without credentials or credits", async () => {
  const png = (await mockProvider.generateImage(input)).bytes;
  const glb = (await mockProvider.generateModel({ bytes: png, contentType: "image/png" })).bytes;
  type Scenario = "success" | "bad_image" | "untrusted_image" | "model_failed" | "model_invalid" |
    "image_timeout" | "credits" | "poll_recovers" | "poll_exhausts" | "post_busy" | "poll_waits";
  let scenario: Scenario = "success";
  let imagePolls = 0;
  let modelPolls = 0;
  let createCount = 0;
  const failures: unknown[] = [];
  let imagePublished = false;

  const server = createServer(async (req, res) => {
    const json = (data: object, status = 200) => res.writeHead(status, {
      "Content-Type": "application/json",
    }).end(JSON.stringify(data));
    const ok = (data: object) => json({ code: 0, data });
    try {
      if (req.url?.startsWith("/v3/")) assert.equal(req.headers.authorization, "Bearer fake-test-key");
      if (req.method === "POST") createCount++;
      switch (req.url) {
        case "/v3/generation/text-to-image": {
          assert.equal(req.method, "POST");
          const body = await readBody(req);
          assert.match(body.prompt, /underwater marine habitat/);
          for (const score of [3, 6, 2, 8, 9]) assert.match(body.prompt, new RegExp(`${score}/10`));
          if (scenario === "credits") return json({ code: 2010 }, 403);
          if (scenario === "post_busy") return json({ code: 2000 }, 429);
          return ok({ task_id: "image-id" });
        }
        case "/v3/tasks/image-id":
          assert.equal(req.method, "GET");
          imagePolls++;
          if (scenario === "poll_waits") {
            res.setHeader("Retry-After", "30");
            return json({ code: 1007 }, 429);
          }
          if (scenario === "poll_recovers" && imagePolls === 1) {
            res.setHeader("X-RateLimit-Reset", String(Math.floor(Date.now() / 1_000)));
            return json({ code: 1007 }, 429);
          }
          if (scenario === "poll_exhausts" || (scenario === "poll_recovers" && imagePolls === 2)) {
            return json({ code: 999 }, 503);
          }
          return ok({
            task_id: "image-id",
            status: scenario === "image_timeout" || imagePolls === 1 ? "running" : "success",
            output: {
              generated_image_url: scenario === "untrusted_image"
                ? "https://127.0.0.1/image" : "https://cdn.tripo3d.ai/assets/image",
            },
          });
        case "/assets/image":
          assert.equal(req.headers.authorization, undefined);
          return res.end(scenario === "bad_image" ? "not an image" : png);
        case "/v3/generation/image-to-model": {
          assert.equal(req.method, "POST");
          assert.equal(imagePublished, true, "Image should be available before the model starts");
          const body = await readBody(req);
          assert.equal(body.input, "image-id");
          assert.equal(body.model, "v3.1-20260211");
          return ok({ task_id: "model-id" });
        }
        case "/v3/tasks/model-id":
          assert.equal(req.method, "GET");
          modelPolls++;
          return ok({
            task_id: "model-id",
            status: scenario === "model_failed" ? "failed" : modelPolls === 1 ? "queued" : "success",
            output: { model_url: "https://cdn.tripo3d.ai/assets/model" },
            error_code: scenario === "model_failed" ? 999 : undefined,
          });
        case "/assets/model":
          assert.equal(req.headers.authorization, undefined);
          return res.end(scenario === "model_invalid" ? "not a model" : glb);
        default:
          assert.fail(`Unexpected path: ${req.url}`);
      }
    } catch (error) {
      failures.push(error);
      if (!res.headersSent) json({}, 500);
      else res.destroy();
    }
  });

  server.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address === "object");
    const origin = `http://127.0.0.1:${address.port}`;
    const fetcher: typeof fetch = (value, init) => {
      const url = new URL(String(value));
      assert(["openapi.tripo3d.ai", "cdn.tripo3d.ai"].includes(url.hostname));
      assert.equal(init?.redirect, "error");
      return fetch(new URL(url.pathname, origin), init);
    };
    const provider = createTripoProvider({
      apiKey: "fake-test-key", fetcher, imagePoll: { intervalMs: 5, timeoutMs: 2_000 },
      modelPoll: { intervalMs: 5, timeoutMs: 2_000 },
    });
    assert.throws(() => createTripoProvider({ apiKey: " " }), /TRIPO_API_KEY/);
    await assert.rejects(provider.generateModel({ bytes: png, contentType: "image/png" }), /image task/);
    const run = (value: Scenario) => {
      scenario = value;
      imagePolls = modelPolls = createCount = 0;
      imagePublished = false;
      return generateCreature(provider, input, async asset => {
        assert.equal(asset.contentType, "image/png");
        assert.deepEqual(asset.bytes, png);
        imagePublished = true;
      });
    };
    const success = await run("success");
    assert.equal(success.status, "COMPLETED");
    assert.equal(success.model?.contentType, "model/gltf-binary");
    assert.deepEqual(success.model?.bytes, glb);
    assert.equal(imagePolls, 2);
    assert.equal(modelPolls, 2);
    assert.equal(createCount, 2);

    const failed = await run("model_failed");
    assert.equal(failed.status, "FALLBACK_2D");
    assert.equal(failed.model, null);
    assert.deepEqual(failed.image.bytes, png);
    assert.match(String(failed.modelError), /task ended: failed/);
    assert.equal(createCount, 2);

    const invalid = await run("model_invalid");
    assert.equal(invalid.status, "FALLBACK_2D");
    assert.match(String(invalid.modelError), /GLB/);

    await assert.rejects(run("bad_image"), /not a supported image/);
    assert.equal(createCount, 1);
    await assert.rejects(run("untrusted_image"), /Untrusted Tripo asset URL/);
    assert.equal(createCount, 1);
    await assert.rejects(run("credits"), { httpStatus: 403, apiCode: 2010 });
    assert.equal(createCount, 1, "Do not retry billable POSTs");

    assert.equal((await run("poll_recovers")).status, "COMPLETED");
    assert.equal(imagePolls, 3);
    assert.equal(createCount, 2);
    await assert.rejects(run("poll_exhausts"), { httpStatus: 503 });
    assert.equal(imagePolls, 4, "One query plus at most three retries");
    assert.equal(createCount, 1);
    await assert.rejects(run("post_busy"), { httpStatus: 429, apiCode: 2000 });
    assert.equal(createCount, 1, "A rejected POST must not be retried either");

    scenario = "image_timeout";
    createCount = 0;
    const fastTimeout = createTripoProvider({
      apiKey: "fake-test-key", fetcher, imagePoll: { intervalMs: 10, timeoutMs: 150 },
    });
    await assert.rejects(generateCreature(fastTimeout, input), {
      message: /timed out/, taskId: "image-id",
    });
    assert.equal(createCount, 1);

    scenario = "poll_waits";
    createCount = imagePolls = 0;
    await assert.rejects(generateCreature(fastTimeout, input), {
      message: /timed out/, taskId: "image-id",
    });
    assert.equal(imagePolls, 1, "Do not poll again before Retry-After");
    assert.equal(createCount, 1);
    assert.deepEqual(failures, []);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("mock provider selection stays development-only and generates both fixtures", async () => {
  const env: Record<string, string | undefined> = process.env;
  const previous = { NODE_ENV: env.NODE_ENV, AI_PROVIDER: env.AI_PROVIDER };
  try {
    env.NODE_ENV = "development";
    env.AI_PROVIDER = "mock";
    const provider = getGenerationProvider();
    assert.equal(provider, mockProvider);
    assert.equal((await generateCreature(provider, input)).status, "COMPLETED");
    await assert.rejects(generateCreature(provider, input, () => {
      throw new Error("image persistence failed");
    }), /image persistence failed/);
    env.NODE_ENV = "production";
    assert.throws(() => getGenerationProvider(), /No AI provider configured/);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  }
});

test("live Tripo: generate one creature (uses credits)", {
  skip: process.env.TRIPO_RUN_PAID_SMOKE !== "1",
  timeout: 9 * 60_000 + 30_000,
}, async t => {
  const apiKey = process.env.TRIPO_API_KEY?.trim();
  assert(apiKey, "Set TRIPO_API_KEY before running the paid smoke test");
  const provider = createTripoProvider({
    apiKey, assetHosts: process.env.TRIPO_ASSET_HOSTS?.split(","),
  });

  const start = performance.now();
  let imageReadyAt = start;
  const result = await generateCreature(provider, input, image => {
    imageReadyAt = performance.now();
    t.diagnostic(`image: ${image.contentType}, ${image.bytes.length} bytes, ${Math.round(imageReadyAt - start)} ms`);
  });
  if (result.status !== "COMPLETED") {
    throw new Error("Live smoke produced only a 2D asset", { cause: result.modelError });
  }
  t.diagnostic(`model: ${result.model.bytes.length} bytes, ${Math.round(performance.now() - imageReadyAt)} ms after image`);
});

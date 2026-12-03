import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getMockProvider } from "@/lib/ai/provider";
import type { GenerationInput, MockScenario } from "@/lib/ai/types";

export const runtime = "nodejs";

type MockJob = GenerationInput & { id: string; scenario: MockScenario; startedAt: number };

const store = globalThis as typeof globalThis & { exhibitionMockJobs?: Map<string, MockJob> };
const jobs = (store.exhibitionMockJobs ??= new Map());
const headers = { "Cache-Control": "no-store" };
const lifetime = 30 * 60_000;
const maxJobs = 100;
const isParameter = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 10;

function snapshot(job: MockJob, now = Date.now()) {
  const elapsed = now - job.startedAt;
  const imageReady = elapsed >= 2000 && job.scenario !== "image_failure";
  const modelReady = elapsed >= 10_000 && job.scenario === "success";
  const status = elapsed < 2000 ? "IMAGE_GENERATING"
    : job.scenario === "image_failure" ? "FAILED"
    : elapsed < 10_000 ? "MODEL_GENERATING"
    : modelReady ? "COMPLETED" : "FALLBACK_2D";
  const path = `/api/ai?id=${job.id}`;
  return {
    id: job.id, status, environment: job.environment,
    image_url: imageReady ? `${path}&asset=image` : null,
    model_url: modelReady ? `${path}&asset=model` : null,
  };
}

function cleanExpired(now: number) {
  for (const [id, job] of jobs) if (now - job.startedAt >= lifetime) jobs.delete(id);
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers });
}

export async function POST(request: NextRequest) {
  if (!getMockProvider()) return json({ error: "Not found" }, 404);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: "Invalid JSON body" }, 400);
  }
  const { environment, temperature, space, brightness, food, predators, scenario = "success" } =
    body as Record<string, unknown>;
  if (environment !== "land" && environment !== "ocean" && environment !== "cave") {
    return json({ error: "Invalid environment" }, 400);
  }
  if (!isParameter(temperature) || !isParameter(space) || !isParameter(brightness)
    || !isParameter(food) || !isParameter(predators)) {
    return json({ error: "Parameters must be integers between 1 and 10" }, 400);
  }
  if (scenario !== "success" && scenario !== "image_failure" && scenario !== "model_failure") {
    return json({ error: "Invalid scenario" }, 400);
  }
  const now = Date.now();
  cleanExpired(now);
  if (jobs.size >= maxJobs) return json({ error: "Mock job limit reached" }, 429);

  const job: MockJob = {
    id: randomUUID(), startedAt: now, environment, scenario,
    parameters: { temperature, space, brightness, food, predators },
  };
  jobs.set(job.id, job);
  return json({ job: snapshot(job, now) }, 202);
}

export async function GET(request: NextRequest) {
  const provider = getMockProvider();
  if (!provider) return json({ error: "Not found" }, 404);
  const id = request.nextUrl.searchParams.get("id");
  const requested = request.nextUrl.searchParams.get("asset");
  if (!id) return json({ error: "id is required" }, 400);
  if (requested !== null && requested !== "image" && requested !== "model") {
    return json({ error: "Invalid asset" }, 400);
  }
  const now = Date.now();
  cleanExpired(now);
  const job = jobs.get(id);
  if (!job) return json({ error: "Job not found" }, 404);
  const state = snapshot(job, now);
  if (requested === null) return json({ job: state });
  if ((requested === "image" && !state.image_url) || (requested === "model" && !state.model_url)) {
    return json({ error: "Asset not available" }, 404);
  }
  try {
    const image = await provider.generateImage(job);
    const asset = requested === "image" ? image : await provider.generateModel(image);
    return new NextResponse(new Uint8Array(asset.bytes), {
      headers: { ...headers, "Content-Type": asset.contentType },
    });
  } catch (error) {
    console.error("[AI mock asset]", error);
    return json({ error: "Mock fixture could not be loaded" }, 500);
  }
}

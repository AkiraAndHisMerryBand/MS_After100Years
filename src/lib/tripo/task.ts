import { setTimeout as sleep } from "node:timers/promises";
import { TripoError, type TripoClient } from "./client";
import { asRecord, type GenerationPath, type OutputKey } from "./types";
import type { GeneratedAsset } from "../ai/types";

type TaskOutput = { id: string; url: string; creditsConsumed?: number };

function withTaskDetails(error: unknown, id: string, creditsConsumed?: number): TripoError {
  const tripo = error instanceof TripoError ? error : undefined;
  return new TripoError(tripo?.message ?? "Tripo task or download request failed",
    tripo?.httpStatus, tripo?.apiCode, { taskId: id, creditsConsumed, retryAfterMs: tripo?.retryAfterMs });
}

export async function downloadTripoAsset(
  client: TripoClient,
  task: TaskOutput,
  maxBytes: number,
  contentTypeOf: (bytes: Buffer) => string,
): Promise<GeneratedAsset> {
  try {
    const bytes = await client.download(task.url, maxBytes);
    return {
      bytes, contentType: contentTypeOf(bytes),
      tripoTaskId: task.id, tripoCreditsConsumed: task.creditsConsumed,
    };
  } catch (error) {
    throw withTaskDetails(error, task.id, task.creditsConsumed);
  }
}

const MAX_QUERY_BACKOFF_MS = 60_000;

function isTransientQueryError(error: unknown): boolean {
  if (error instanceof TripoError) {
    return error.httpStatus === 408 || error.httpStatus === 429 ||
      (error.httpStatus !== undefined && error.httpStatus >= 500 && error.httpStatus < 600);
  }
  return error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
}

export type PollOptions = {
  intervalMs?: number;

};

export async function runTripoTask(
  client: TripoClient,
  path: GenerationPath,
  body: object,
  outputKey: OutputKey,
  { intervalMs = 5_000 }: PollOptions = {},
): Promise<TaskOutput> {
  if (!Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > MAX_QUERY_BACKOFF_MS) {
    throw new RangeError("Invalid Tripo polling interval");
  }
  let taskId: string | undefined;
  let creditsConsumed: number | undefined;
  try {
    // Do not retry POST: a network failure may occur after a billable task is created.
    const created = await client.request(path, body);
    const id = created.task_id;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new TripoError("Invalid Tripo task ID");
    }
    taskId = id;
    let consecutiveRetries = 0;
    for (;;) {
      let task: Record<string, unknown>;
      try {
        task = await client.request(`/tasks/${id}`);
        consecutiveRetries = 0;
      } catch (error) {
        if (!isTransientQueryError(error)) throw error;

        const backoff = Math.min(MAX_QUERY_BACKOFF_MS, intervalMs * 2 ** consecutiveRetries);
        consecutiveRetries = Math.min(consecutiveRetries + 1, 16);
        const indicated = error instanceof TripoError ? error.retryAfterMs ?? 0 : 0;
        let wait = Math.max(backoff, indicated);
        // Node timers must not overflow and retry immediately on large Retry-After values.
        while (wait > 2_000_000_000) {
          await sleep(2_000_000_000);
          wait -= 2_000_000_000;
        }
        await sleep(wait);
        continue;
      }
      if (task.task_id !== id || typeof task.status !== "string") {
        throw new TripoError("Invalid Tripo task status response");
      }
      const failed = ["failed", "cancelled", "canceled", "banned", "expired"].includes(task.status);
      if (task.status === "success" || failed) {
        const credits = task.credits_consumed;
        if (typeof credits === "number" && Number.isFinite(credits) && credits >= 0) {
          creditsConsumed = credits;
        }
      }
      if (task.status === "success") {
        const url = asRecord(task.output)?.[outputKey];
        if (task.files_expired === true || typeof url !== "string" || !url) {
          throw new TripoError(`Missing Tripo output: ${outputKey}`);
        }
        return { id, url, creditsConsumed };
      }
      if (failed) {
        const code = typeof task.error_code === "number" ? task.error_code : undefined;
        throw new TripoError(`Tripo task ended: ${task.status}`, undefined, code);
      }

      await sleep(intervalMs);
    }
  } catch (error) {
    if (taskId) throw withTaskDetails(error, taskId, creditsConsumed);
    throw error;
  }
}

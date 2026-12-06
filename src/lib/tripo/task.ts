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

const MAX_CONSECUTIVE_QUERY_RETRIES = 3;

function isTransientQueryError(error: unknown): boolean {
  if (error instanceof TripoError) {
    return error.httpStatus === 408 || error.httpStatus === 429 ||
      (error.httpStatus !== undefined && error.httpStatus >= 500 && error.httpStatus < 600);
  }
  return error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
}

export type PollOptions = {
  intervalMs?: number;
  timeoutMs?: number;
};

export async function runTripoTask(
  client: TripoClient,
  path: GenerationPath,
  body: object,
  outputKey: OutputKey,
  { intervalMs = 5_000, timeoutMs = 180_000 }: PollOptions = {},
): Promise<TaskOutput> {
  if (!Number.isInteger(intervalMs) || intervalMs < 1 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError("Invalid Tripo polling options");
  }

  const deadline = performance.now() + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs);
  let taskId: string | undefined;
  let creditsConsumed: number | undefined;
  try {
    // Do not retry POST: a network failure may occur after a billable task is created.
    const created = await client.request(path, body, signal);
    const id = created.task_id;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new TripoError("Invalid Tripo task ID");
    }
    taskId = id;
    let consecutiveRetries = 0;
    while (!signal.aborted && performance.now() < deadline) {
      let task: Record<string, unknown>;
      try {
        task = await client.request(`/tasks/${id}`, undefined, signal);
        consecutiveRetries = 0;
      } catch (error) {
        if (signal.aborted || !isTransientQueryError(error) ||
            consecutiveRetries >= MAX_CONSECUTIVE_QUERY_RETRIES) throw error;

        const backoff = intervalMs * 2 ** consecutiveRetries++;
        const indicated = error instanceof TripoError ? error.retryAfterMs ?? 0 : 0;
        const wait = Math.max(backoff, indicated);
        // If the next allowed poll would miss the deadline, only wait for the abort.
        if (wait >= deadline - performance.now()) {
          await sleep(timeoutMs, undefined, { signal });
          break;
        }
        await sleep(wait, undefined, { signal });
        continue;
      }
      if (task.task_id !== id || typeof task.status !== "string") {
        throw new TripoError("Invalid Tripo task status response");
      }
      const failed = ["failed", "cancelled", "banned", "expired"].includes(task.status);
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

      // Unknown states also get a bounded wait, as recommended by Tripo.
      await sleep(intervalMs, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) {
      if (taskId) throw withTaskDetails(error, taskId, creditsConsumed);
      throw error;
    }
  }
  throw new TripoError("Tripo task timed out", undefined, undefined, { taskId, creditsConsumed });
}

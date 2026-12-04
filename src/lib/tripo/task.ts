import { setTimeout as sleep } from "node:timers/promises";
import { TripoError, type TripoClient } from "./client";
import { asRecord, type GenerationPath, type OutputKey } from "./types";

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
): Promise<{ id: string; url: string }> {
  if (!Number.isInteger(intervalMs) || intervalMs < 1 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    throw new RangeError("Invalid Tripo polling options");
  }

  const signal = AbortSignal.timeout(timeoutMs);
  let taskId: string | undefined;
  try {
    // Do not retry POST: a network failure may occur after a billable task is created.
    const created = await client.request(path, body, signal);
    const id = created.task_id;
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new TripoError("Invalid Tripo task ID");
    }
    taskId = id;
    let consecutiveRetries = 0;
    while (!signal.aborted) {
      let task: Record<string, unknown>;
      try {
        task = await client.request(`/tasks/${id}`, undefined, signal);
        consecutiveRetries = 0;
      } catch (error) {
        if (signal.aborted || !isTransientQueryError(error) ||
            consecutiveRetries >= MAX_CONSECUTIVE_QUERY_RETRIES) throw error;

        const backoff = intervalMs * 2 ** consecutiveRetries++;
        const indicated = error instanceof TripoError ? error.retryAfterMs ?? 0 : 0;
        // The deadline still bounds a large Retry-After value; don't retry early.
        await sleep(Math.min(timeoutMs, Math.max(backoff, indicated)), undefined, { signal });
        continue;
      }
      if (task.task_id !== id || typeof task.status !== "string") {
        throw new TripoError("Invalid Tripo task status response");
      }
      if (task.status === "success") {
        const url = asRecord(task.output)?.[outputKey];
        if (task.files_expired === true || typeof url !== "string" || !url) {
          throw new TripoError(`Missing Tripo output: ${outputKey}`);
        }
        return { id, url };
      }
      if (["failed", "cancelled", "banned", "expired"].includes(task.status)) {
        const code = typeof task.error_code === "number" ? task.error_code : undefined;
        throw new TripoError(`Tripo task ended: ${task.status}`, undefined, code);
      }

      // Unknown states also get a bounded wait, as recommended by Tripo.
      await sleep(intervalMs, undefined, { signal });
    }
  } catch (error) {
    if (!signal.aborted) throw error;
  }
  throw new TripoError("Tripo task timed out", undefined, undefined, { taskId });
}

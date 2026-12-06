import { asRecord } from "./types";

const API_ROOT = "https://openapi.tripo3d.ai/v3";
const REQUEST_TIMEOUT_MS = 30_000;

export class TripoError extends Error {
  readonly httpStatus?: number;
  readonly apiCode?: number;
  readonly retryAfterMs?: number;
  readonly taskId?: string;
  readonly creditsConsumed?: number;

  constructor(
    message: string,
    httpStatus?: number,
    apiCode?: number,
    details: { retryAfterMs?: number; taskId?: string; creditsConsumed?: number } = {},
  ) {
    super(message);
    this.name = "TripoError";
    this.httpStatus = httpStatus;
    this.apiCode = apiCode;
    this.retryAfterMs = details.retryAfterMs;
    this.taskId = details.taskId;
    this.creditsConsumed = details.creditsConsumed;
  }
}

function readRetryDelay(headers: Headers): number | undefined {
  const retryAfter = headers.get("retry-after")?.trim();
  if (retryAfter) {
    const wait = /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1_000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(wait)) return Math.max(0, wait);
  }
  const reset = headers.get("x-ratelimit-reset")?.trim();
  if (reset && /^\d+$/.test(reset)) {
    const wait = Number(reset) * 1_000 - Date.now();
    if (Number.isFinite(wait)) return Math.max(0, wait);
  }
  return undefined;
}

export function createTripoClient({
  apiKey,
  fetcher = fetch,
  assetHosts = [],
}: {
  apiKey: string;
  fetcher?: typeof fetch;
  assetHosts?: readonly string[];
}) {
  const key = apiKey.trim();
  if (!key) throw new TripoError("TRIPO_API_KEY is required");
  const allowed = new Set(assetHosts.map(host => host.trim().toLowerCase()));

  async function request(
    path: `/${string}`,
    body?: object,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const response = await fetcher(API_ROOT + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const envelope = asRecord(await response.json().catch(() => undefined));
    const code = typeof envelope?.code === "number" ? envelope.code : undefined;
    const suffix = code === undefined ? "" : `, code ${code}`;
    if (!response.ok || code !== 0) {
      throw new TripoError(
        `Tripo API request failed (HTTP ${response.status}${suffix})`,
        response.status,
        code,
        { retryAfterMs: response.status === 429 || response.status === 503
          ? readRetryDelay(response.headers)
          : undefined },
      );
    }
    const data = asRecord(envelope?.data);
    if (!data) throw new TripoError("Invalid Tripo API response");
    return data;
  }

  async function download(rawUrl: string, maxBytes: number): Promise<Buffer> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new TripoError("Invalid Tripo asset URL");
    }
    const trusted = ["tripo3d.ai", "tripo3d.com"].some(
      domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`),
    ) || allowed.has(url.hostname);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !trusted) {
      throw new TripoError("Untrusted Tripo asset URL");
    }

    // Signed CDN URLs must never receive the API key or follow redirects.
    const response = await fetcher(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok || !response.body) {
      throw new TripoError(`Tripo asset download failed (HTTP ${response.status})`, response.status);
    }
    const reader = response.body.getReader();
    const parts: Buffer[] = [];
    let length = 0;
    try {
      if (Number(response.headers.get("content-length")) > maxBytes) {
        throw new TripoError("Tripo asset exceeds size limit");
      }
      for (;;) {
        const item = await reader.read();
        if (item.done) break;
        length += item.value.byteLength;
        if (length > maxBytes) throw new TripoError("Tripo asset exceeds size limit");
        parts.push(Buffer.from(item.value));
      }
    } catch (error) {
      await reader.cancel().catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
    if (!length) throw new TripoError("Empty Tripo asset");
    return Buffer.concat(parts, length);
  }

  return { request, download };
}

export type TripoClient = ReturnType<typeof createTripoClient>;

// Node 24: node --conditions=react-server --test test/device-registration.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as nodeModule from "node:module";
import { test } from "node:test";
import type { NextRequest as RequestType } from "next/server";

type Row = Record<string, string | boolean | null>;
const token = Buffer.alloc(32, 9).toString("base64url");
const otherToken = Buffer.alloc(32, 8).toString("base64url");
const thirdToken = Buffer.alloc(32, 7).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const experienceId = "00000000-0000-4000-8000-000000000001";
const creatureId = "00000000-0000-4000-8000-000000000002";
const jobId = "00000000-0000-4000-8000-000000000003";
const rows: Record<string, Row[]> = {
  devices: [
    { id: "tablet-01", registration_token_hash: hash(token), session_token_hash: null, session_expires_at: null, is_enabled: true },
    { id: "tablet-02", registration_token_hash: null, session_token_hash: hash(otherToken),
      session_expires_at: new Date(Date.now() + 60_000).toISOString(), is_enabled: true },
    { id: "tablet-03", registration_token_hash: hash(thirdToken), session_token_hash: null, session_expires_at: null, is_enabled: true },
  ],
  experiences: [],
  creatures: [{ id: creatureId, generation_job_id: jobId }],
  generation_jobs: [{ id: jobId, experience_id: experienceId, status: "QUEUED" }],
};
const rpcCalls: { name: string; args: Row }[] = [];
const fake = {
  async rpc(name: string, args: Row) {
    rpcCalls.push({ name, args });
    return { data: { creature_id: args.p_creature_id, already_released: false }, error: null };
  },
  from(name: string) {
    const table = rows[name];
    assert(table, "Unexpected table");
    let matches: (row: Row) => boolean = () => true;
    let update: Row | undefined;
    let insert: Row | undefined;
    let fields: string[] | undefined;
    const q = {
      select(value?: string) { fields = value?.split(",").map(f => f.trim()); return q; },
      eq(key: string, value: string | boolean) {
        const prior = matches;
        matches = row => prior(row) && row[key] === value;
        return q;
      },
      in(key: string, values: string[]) {
        const prior = matches;
        matches = row => prior(row) && values.includes(String(row[key]));
        return q;
      },
      update(value: Row) { update = value; return q; },
      insert(value: Row) { insert = value; return q; },
      async single() { return q.maybeSingle(); },
      async maybeSingle() {
        if (insert) {
          if (table.some(row => row.device_id === insert?.device_id && row.status === "active")) {
            return { data: null, error: { code: "23505" } };
          }
          const id = insert.device_id === "tablet-01" ? experienceId : insert.device_id === "tablet-02"
            ? "00000000-0000-4000-8000-000000000004" : "00000000-0000-4000-8000-000000000005";
          const row = { id, ...insert };
          table.push(row);
          return { data: { ...row }, error: null };
        }
        const selected = table.filter(matches);
        assert(selected.length <= 1);
        const row = selected[0];
        if (!row) return { data: null, error: null };
        if (update) Object.assign(row, update);
        return { data: fields && fields[0] !== "*"
          ? Object.fromEntries(fields.map(key => [key, row[key]])) : { ...row }, error: null };
      },
    };
    return q;
  },
};

Object.assign(globalThis, { deviceRouteTestDb: fake });
type Resolve = (specifier: string, context: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as typeof nodeModule & {
  registerHooks(hooks: { resolve(specifier: string, context: Parameters<Resolve>[1], next: Resolve):
    ReturnType<Resolve> & { shortCircuit?: boolean } }): { deregister(): void };
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/supabase" || specifier === "../supabase") {
      return { url: "data:text/javascript,export const supabase=globalThis.deviceRouteTestDb", shortCircuit: true };
    }
    if (specifier === "next/server") return next("next/server.js", context);
    if (specifier.startsWith("@/")) return next(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    if (context.parentURL === import.meta.url && specifier.startsWith("../src/")) {
      return next(specifier + ".ts", context);
    }
    if (context.parentURL?.includes("/src/lib/") && /^\.{1,2}\//.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { NextRequest } = await import("next/server");
const register = (await import("../src/app/api/devices/register/route")).POST;
const me = (await import("../src/app/api/devices/me/route")).GET;
const start = (await import("../src/app/api/experiences/route")).POST;
const current = (await import("../src/app/api/experiences/current/route")).GET;
const abort = (await import("../src/app/api/experiences/[id]/route")).PATCH;
const release = (await import("../src/app/api/releases/route")).POST;
const createCreature = (await import("../src/app/api/creatures/route")).POST;
const getCreature = (await import("../src/app/api/creatures/[id]/route")).GET;
const getImage = (await import("../src/app/api/assets/[creatureId]/image/route")).GET;
hooks.deregister();

function request(options: { body?: object; cookie?: string; method?: string } = {}): RequestType {
  const { body, cookie, method } = options;
  return new NextRequest("http://localhost/api/test", {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test("one-time registration, cookie flags, authentication and rechecks", async () => {
  assert.equal((await me(request())).status, 401);
  assert.equal((await register(request({ body: { registration_token: "bad" } }))).status, 400);
  const attempt = () => register(request({ body: { registration_token: token } }));
  const responses = await Promise.all([attempt(), attempt()]);
  assert.deepEqual(responses.map(x => x.status).sort(), [200, 401]);
  const res = responses.find(x => x.ok)!;
  assert.deepEqual((await res.json()).data, { device_id: "tablet-01" });
  const cookieHeader = res.headers.get("set-cookie")!;
  assert.match(cookieHeader, /HttpOnly/i);
  assert.match(cookieHeader, /Secure/i);
  assert.match(cookieHeader, /SameSite=strict/i);
  assert.match(cookieHeader, /Max-Age=2592000/i);
  const cookie = cookieHeader.split(";")[0];
  assert.equal(rows.devices[0].registration_token_hash, null);
  assert.equal(rows.devices[0].session_token_hash, hash(cookie.split("=")[1]));
  assert.equal((await me(request({ cookie }))).status, 200);

  const expiry = rows.devices[0].session_expires_at;
  rows.devices[0].session_expires_at = new Date(0).toISOString();
  assert.equal((await me(request({ cookie }))).status, 401);
  rows.devices[0].session_expires_at = expiry;
  rows.devices[0].is_enabled = false;
  assert.equal((await me(request({ cookie }))).status, 403);
  rows.devices[0].is_enabled = true;

  const otherCookie = `device_session=${otherToken}`;
  assert.equal((await current(request({ cookie: otherCookie })).then(res => res.json())).data, null);
  const create = () => start(request({ cookie, body: { environment: "land", device_id: "tablet-02" } }));
  const starts = await Promise.all([create(), create()]);
  assert.deepEqual(starts.map(x => x.status).sort(), [200, 201]);
  assert.equal(rows.experiences.length, 1);
  assert.equal(rows.experiences[0].device_id, "tablet-01");
  assert.equal((await start(request({ cookie, body: { environment: "cave" } }))).status, 409);
  assert.equal((await current(request({ cookie })).then(res => res.json())).data.id, experienceId);
  assert.equal((await start(request({ cookie: otherCookie, body: { environment: "cave" } }))).status, 201);
  assert.equal((await current(request({ cookie: otherCookie })).then(res => res.json())).data.environment, "cave");
  assert.equal((await start(request({ body: { environment: "land", device_id: "tablet-01" } }))).status, 401);

  const third = await register(request({ body: { registration_token: thirdToken } }));
  assert.equal(third.status, 200);
  const thirdCookie = third.headers.get("set-cookie")!.split(";")[0];
  assert.equal((await start(request({ cookie: thirdCookie, body: { environment: "ocean" } }))).status, 201);
  assert.equal((await current(request({ cookie: thirdCookie })).then(res => res.json())).data.environment, "ocean");
  assert.equal(rows.experiences.length, 3);

  const generation = { experience_id: experienceId, environment: "land",
    temperature: 5, space: 5, brightness: 5, food: 5, predators: 5 };
  assert.equal((await createCreature(request({ cookie: otherCookie, body: generation }))).status, 403);
  assert.equal((await getCreature(request({ cookie: otherCookie }),
    { params: Promise.resolve({ id: creatureId }) })).status, 403);
  assert.equal((await getImage(request({ cookie: otherCookie }),
    { params: Promise.resolve({ creatureId }) })).status, 403);

  const payload = { creature_id: creatureId, name: "test" };
  assert.equal((await release(request({ cookie: otherCookie, body: payload }))).status, 403);
  assert.equal(rpcCalls.length, 0);
  assert.equal((await release(request({ cookie, body: payload }))).status, 201);
  assert.equal(rpcCalls[0].args.p_device_id, "tablet-01");
  const context = { params: Promise.resolve({ id: experienceId }) };
  assert.equal((await abort(request({ cookie: otherCookie, method: "PATCH" }), context)).status, 403);
  assert.equal((await abort(request({ cookie, method: "PATCH" }), context)).status, 200);
  assert.equal(rows.experiences[0].status, "aborted");
  assert.equal((await current(request({ cookie })).then(res => res.json())).data, null);
});

// Node 24: node --test test/device-frontend.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as nodeModule from "node:module";

type Resolve = (specifier: string, context: { parentURL?: string }) => { url: string };
const { registerHooks } = nodeModule as typeof nodeModule & {
  registerHooks(hooks: { resolve(specifier: string, context: Parameters<Resolve>[1], next: Resolve):
    ReturnType<Resolve> }): { deregister(): void };
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    return next(context.parentURL === import.meta.url && specifier.startsWith("../src/")
      ? specifier + ".ts" : specifier, context);
  },
});
const api = await import("../src/lib/api");
const session = await import("../src/lib/experienceSession");
hooks.deregister();

test("device API client uses only the auth cookie and sends the specified fields", async t => {
  const headers = { "Content-Type": "application/json" };
  t.mock.method(globalThis, "fetch", async (path: string, options: RequestInit) => {
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.cache, "no-store");
    if (path === "/api/devices/register") {
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(String(options.body)), { registration_token: "one-time-value" });
      return Response.json({ success: true, data: { device_id: "tablet-02" } }, { headers });
    }
    if (path === "/api/devices/me") {
      return Response.json({ success: true, data: { device_id: "tablet-02" } }, { headers });
    }
    if (path === "/api/experiences/current") {
      return Response.json({ success: true, data: null }, { headers });
    }
    if (path === "/api/experiences") {
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(String(options.body)), { environment: "ocean" });
      return Response.json({ success: true, data: { id: "test", status: "active", environment: "ocean" } }, { status: 201 });
    }
    if (path === "/api/experiences/test") {
      assert.equal(options.method, "PATCH");
      return Response.json({ experience: { status: "aborted" } });
    }
    assert.equal(path, "/api/releases");
    assert.deepEqual(JSON.parse(String(options.body)), { creature_id: "creature", name: "name" });
    return Response.json({ success: false, error: { message: "re-register" } }, { status: 401 });
  });
  assert.equal((await api.registerDevice("one-time-value")).device_id, "tablet-02");
  assert.equal((await api.getDevice()).device_id, "tablet-02");
  assert.equal(await api.getCurrentExperience(), null);
  assert.deepEqual(await api.createExperience("ocean"), {
    experience: { id: "test", status: "active", environment: "ocean" }, created: true,
  });
  await api.abortExperience("test");
  await assert.rejects(api.releaseCreature("creature", " name "), { status: 401, message: "re-register" });
});

test("resume only known states from the current experience; unknown submissions never re-enter loading", () => {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
  const current = { id: "current", environment: "cave", status: "active" } as const;
  assert.equal(session.experienceDestination(storage, current), "/error?reason=recovery");
  session.saveProgress(storage, { experienceId: "old", stage: "setting" });
  assert.equal(session.experienceDestination(storage, current), "/error?reason=recovery");
  session.saveProgress(storage, { experienceId: current.id, stage: "setting" });
  const parameters = { temperature: 7, space: 5, brightness: 4, food: 8, predators: 2 };
  session.saveParameterDraft(storage, current.id, parameters);
  assert.deepEqual(session.getParameterDraft(storage, current.id), parameters);
  assert.equal(session.getParameterDraft(storage, "old"), null);
  assert.equal(session.experienceDestination(storage, current), "/setting?environment=cave");
  session.saveProgress(storage, { experienceId: current.id, stage: "submitted" });
  assert.equal(session.experienceDestination(storage, current), "/error?reason=recovery");
  storage.setItem("creatureTestResult", JSON.stringify({
    creature_id: "creature", creature: { id: "creature" },
    receiveData: { experience_id: "old", environment: "cave" },
  }));
  assert.equal(session.getExperienceResult(storage, current), null);
  storage.setItem("creatureTestResult", JSON.stringify({
    creature_id: "creature", creature: { id: "creature" },
    receiveData: { experience_id: current.id, environment: "cave" },
  }));
  assert.equal(session.experienceDestination(storage, current), "/result");
  session.clearExperienceSession(storage);
  assert.equal(storage.length, 0);
});

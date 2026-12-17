// Windows, one-PC setup. Start the API first, then run:
// node scripts/start-unity-display.mjs [--check] [--port 3000] [--editor "C:\\...\\Unity.exe"]
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const project = path.join(root, "Unity");
const tokenName = "UNITY_ASSET_API_TOKEN";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function resolveEditor(editor) {
  if (editor) {
    if (!existsSync(editor)) throw new Error("Unity.exe not found at --editor.");
    return path.resolve(editor);
  }
  const projectVersion = readFileSync(path.join(project, "ProjectSettings", "ProjectVersion.txt"), "utf8");
  const version = /^m_EditorVersion:\s*([0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+)\s*$/m.exec(projectVersion)?.[1];
  if (!version) throw new Error("Unity version not detected. Pass --editor with the Unity.exe path.");
  const hub = path.join(process.env.ProgramFiles || "C:\\Program Files", "Unity", "Hub", "Editor");
  for (const folder of [version + "-x86_64", version]) {
    const exe = path.join(hub, folder, "Editor", "Unity.exe");
    if (existsSync(exe)) return exe;
  }
  throw new Error("Unity.exe not found in Unity Hub's default folder. Pass --editor with the Unity.exe path.");
}

async function main() {
  const { values } = parseArgs({
    options: {
      check: { type: "boolean" },
      port: { type: "string", default: "3000" },
      editor: { type: "string" },
    },
  });
  if (!/^\d{1,5}$/.test(values.port) || +values.port < 1 || +values.port > 65535)
    throw new Error("--port must be a number from 1 to 65535.");
  const origin = "http://127.0.0.1:" + Number(values.port);
  const envFile = path.join(root, ".env.local");
  if (!existsSync(envFile)) throw new Error(".env.local not found in the repository root.");
  // Read the server's setting without importing its other credentials into Unity.
  const token = parseEnv(readFileSync(envFile, "utf8"))[tokenName];
  if (!token) throw new Error(tokenName + " is missing in .env.local.");
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token))
    throw new Error(tokenName + " must be 32-128 base64url characters.");

  async function request(endpoint, authorize = false) {
    try {
      return await fetch(origin + endpoint, {
        headers: authorize ? { Authorization: "Bearer " + token } : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Error("No response from " + origin + endpoint + ". Start the API and verify its port.");
    }
  }
  const display = await request("/api/display");
  if (!display.ok) throw new Error("Display API returned HTTP " + display.status + ".");
  const snapshot = await display.json().catch(() => null);
  if (!Array.isArray(snapshot?.creatures)) throw new Error("Display API did not return a creature list.");

  // The asset route authenticates first, then rejects the invalid ID before DB access.
  const auth = await request("/api/unity/assets/startup-check", true);
  if (auth.status === 401) throw new Error("Unity token does not match the running API. Restart the API after changing .env.local.");
  if (auth.status === 503) throw new Error("The running API has no valid Unity token. Check .env.local and restart it.");
  const authResult = await auth.json().catch(() => null);
  if (auth.status !== 400 || authResult?.error !== "INVALID_ASSET_ID")
    throw new Error("Unexpected response from the Unity asset API (HTTP " + auth.status + ").");
  console.log("Display API and Unity authentication OK.");

  const glb = snapshot.creatures.find(row =>
    row?.is_active && uuid.test(row.asset_id) && row.generation_assets?.file_format === "glb"
  );
  if (!glb) {
    console.log("No active GLB in the display list. 3D delivery has not been verified.");
  } else {
    const asset = await request("/api/unity/assets/" + glb.asset_id, true);
    const mime = asset.headers.get("content-type")?.split(";")[0];
    if (!asset.ok || mime !== "model/gltf-binary") {
      await asset.body?.cancel();
      throw new Error("An active GLB could not be downloaded (HTTP " + asset.status + "). Check the server's SSD/asset entry.");
    }
    const body = await asset.arrayBuffer().catch(() => null);
    if (!body || body.byteLength < 12 || new DataView(body).getUint32(0, true) !== 0x46546c67)
      throw new Error("The active asset was not a readable GLB.");
    console.log("An active GLB can be downloaded. Unity rendering is not yet verified.");
  }

  if (!values.check) {
    const exe = resolveEditor(values.editor);
    const childEnv = { ...process.env };
    for (const key of Object.keys(childEnv)) {
      if (/^(SUPABASE_SECRET_KEY|TRIPO_API_KEY|UNITY_ASSET_API_TOKEN|UNITY_DISPLAY_API_BASE_URL)$/i.test(key))
        delete childEnv[key];
    }
    childEnv[tokenName] = token;
    childEnv.UNITY_DISPLAY_API_BASE_URL = origin;
    const child = spawn(exe, ["-projectPath", project], {
      cwd: project, env: childEnv, detached: true, stdio: "ignore",
    });
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", () => reject(new Error("Unable to start Unity Editor.")));
    });
    child.unref();
    console.log("Unity Editor started. Open MainScenes and press Play.");
  }
}

main().catch(error => {
  console.error("Unity launch: " + error.message);
  process.exitCode = 1;
});

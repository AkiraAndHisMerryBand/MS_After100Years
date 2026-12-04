import type { GeneratedAsset } from "../ai/types";
import { TripoError, type TripoClient } from "./client";
import { runTripoTask, type PollOptions } from "./task";

export async function generateTripoModel(
  client: TripoClient,
  image: GeneratedAsset,
  poll?: PollOptions,
): Promise<GeneratedAsset> {
  const id = image.tripoTaskId;
  if (!id || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new TripoError("Image must come from a Tripo image task");
  }
  const task = await runTripoTask(client, "/generation/image-to-model", {
    input: id,
    model: "v3.1-20260211",
    texture: true,
    pbr: true,
    face_limit: 50_000,
  }, "model_url", poll);

  const bytes = await client.download(task.url, 100 * 1024 * 1024);
  if (bytes.length < 20 || bytes.toString("ascii", 0, 4) !== "glTF" ||
      bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length ||
      bytes.toString("ascii", 16, 20) !== "JSON" ||
      bytes.readUInt32LE(12) > bytes.length - 20) {
    throw new TripoError("Tripo output is not a valid GLB 2.0 file");
  }
  return { bytes, contentType: "model/gltf-binary", tripoTaskId: task.id };
}

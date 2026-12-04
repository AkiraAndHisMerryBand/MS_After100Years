import type { GenerationInput, GeneratedAsset } from "../ai/types";
import { TripoError, type TripoClient } from "./client";
import { createCreaturePrompt } from "./prompt";
import { runTripoTask, type PollOptions } from "./task";

function imageContentType(bytes: Buffer): string {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  throw new TripoError("Tripo output is not a supported image");
}

export async function generateTripoImage(
  client: TripoClient,
  input: GenerationInput,
  poll?: PollOptions,
): Promise<GeneratedAsset> {
  const task = await runTripoTask(client, "/generation/text-to-image", {
    prompt: createCreaturePrompt(input),
  }, "generated_image_url", poll);
  const bytes = await client.download(task.url, 20 * 1024 * 1024);
  return { bytes, contentType: imageContentType(bytes), tripoTaskId: task.id };
}

import "server-only";
import sharp from "sharp";
import { saveCreatureAsset } from "../assetStorage";
import { supabase } from "../supabase";
import type { GenerationStatus } from "../generation/types";
import type { GeneratedAsset, GenerationProvider } from "./types";

export async function toDisplayPng(image: GeneratedAsset): Promise<Buffer> {
  if (!image.bytes.length) throw new Error("Empty generated image");
  if (image.contentType === "image/png") return image.bytes;
  if (image.contentType !== "image/jpeg" && image.contentType !== "image/webp") {
    throw new Error("Unsupported generated image format");
  }
  return sharp(image.bytes, { limitInputPixels: 32_000_000 }).png().toBuffer();
}

export async function transitionGenerationJob(
  jobId: string, from: GenerationStatus, to: GenerationStatus,
): Promise<boolean> {
  const { data, error } = await supabase.from("generation_jobs")
    .update({ status: to }).eq("id", jobId).eq("status", from)
    .select("id").maybeSingle();
  if (error) throw error;
  return !!data;
}

// Reconcile after model registration and after release, whichever finishes last.
// Never replace an animated model or touch an inactive or unrelated display.
export async function promoteReleasedCreatureModel(creatureId: string): Promise<void> {
  const { data, error } = await supabase.from("generation_assets")
    .select("id,asset_type").eq("creature_id", creatureId).in("asset_type", ["image", "model"]);
  if (error) throw error;
  const model = data?.find(asset => asset.asset_type === "model");
  const images = data?.filter(asset => asset.asset_type === "image").map(asset => asset.id);
  if (!model || !images?.length) return;
  const { error: updateError } = await supabase.from("display_state")
    .update({ asset_id: model.id }).eq("creature_id", creatureId)
    .eq("is_active", true).in("asset_id", images);
  if (updateError) throw updateError;
}

export async function finishCreatureModel(
  provider: GenerationProvider, image: GeneratedAsset, jobId: string, creatureId: string,
): Promise<void> {
  try {
    if (!await transitionGenerationJob(jobId, "IMAGE_COMPLETED", "MODEL_GENERATING")) return;
  } catch {
    console.error("3D生成を開始できませんでした");
    return;
  }

  try {
    const model = await provider.generateModel(image);
    const asset = await saveCreatureAsset(creatureId, "model.glb", model.bytes);
    const { error } = await supabase.from("generation_assets").insert({
      creature_id: creatureId, asset_type: "model", ...asset,
    });
    if (error) throw error;
  } catch {
    console.error("3D生成または保存に失敗しました。画像を残します");
    await transitionGenerationJob(jobId, "MODEL_GENERATING", "FALLBACK_2D").catch(() => {
      console.error("3D生成の失敗状態を記録できませんでした");
    });
    return;
  }

  const results = await Promise.allSettled([
    transitionGenerationJob(jobId, "MODEL_GENERATING", "COMPLETED"),
    promoteReleasedCreatureModel(creatureId),
  ]);
  if (results.some(result => result.status === "rejected")) {
    console.error("3D保存後の状態または展示表示を更新できませんでした");
  }
}

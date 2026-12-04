import type { GeneratedAsset, GenerationInput, GenerationProvider } from "./types";

export type GenerationResult =
  | { status: "COMPLETED"; image: GeneratedAsset; model: GeneratedAsset }
  | { status: "FALLBACK_2D"; image: GeneratedAsset; model: null; modelError: unknown };

/**
 * Run one creature generation. The caller can publish or persist 2D first.
 * Image-generation and image-persistence failures propagate to the caller.
 */
export async function generateCreature(
  provider: GenerationProvider,
  input: GenerationInput,
  onImageReady?: (image: GeneratedAsset) => void | Promise<void>,
): Promise<GenerationResult> {
  const image = await provider.generateImage(input);
  await onImageReady?.(image);
  try {
    const model = await provider.generateModel(image);
    return { status: "COMPLETED", image, model };
  } catch (modelError) {
    return { status: "FALLBACK_2D", image, model: null, modelError };
  }
}

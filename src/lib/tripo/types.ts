export type GenerationPath = "/generation/text-to-image" | "/generation/image-to-model";
export type OutputKey = "generated_image_url" | "model_url";

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

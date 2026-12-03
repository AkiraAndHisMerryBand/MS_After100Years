import type { Environment, Parameters } from "../types";

export type MockScenario = "success" | "image_failure" | "model_failure";
export type GenerationInput = { environment: Environment; parameters: Parameters };
export type GeneratedAsset = { bytes: Buffer; contentType: string };
export interface GenerationProvider {
  generateImage(input: GenerationInput): Promise<GeneratedAsset>;
  generateModel(image: GeneratedAsset): Promise<GeneratedAsset>;
}

import { mockProvider } from "./mock";
import { createTripoProvider } from "./real";
import type { GenerationProvider } from "./types";

export function getMockProvider() {
  return process.env.NODE_ENV === "development" && process.env.AI_PROVIDER === "mock"
    ? mockProvider
    : null;
}

// Server-side worker entry point. Merely setting a key does not activate paid generation.
export function getGenerationProvider(): GenerationProvider {
  if (process.env.AI_PROVIDER === "tripo") {
    return createTripoProvider({
      apiKey: process.env.TRIPO_API_KEY ?? "",
      assetHosts: process.env.TRIPO_ASSET_HOSTS?.split(","),
    });
  }
  const mock = getMockProvider();
  if (mock) return mock;
  throw new Error("No AI provider configured (set AI_PROVIDER to tripo or development mock)");
}

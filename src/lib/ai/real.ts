import "server-only";
import { createTripoClient } from "../tripo/client";
import { generateTripoImage } from "../tripo/image";
import { generateTripoModel } from "../tripo/model";
import type { PollOptions } from "../tripo/task";
import type { GenerationProvider } from "./types";

export function createTripoProvider(options: {
  apiKey: string;
  fetcher?: typeof fetch;
  assetHosts?: readonly string[];
  imagePoll?: PollOptions;
  modelPoll?: PollOptions;
}): GenerationProvider {
  const client = createTripoClient(options);
  return {
    generateImage: input => generateTripoImage(client, input, options.imagePoll),
    generateModel: image => generateTripoModel(
      client, image, options.modelPoll ?? { timeoutMs: 300_000 },
    ),
  };
}

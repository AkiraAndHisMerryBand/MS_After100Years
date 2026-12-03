import { mockProvider } from "./mock";

export function getMockProvider() {
  return process.env.NODE_ENV === "development" && process.env.AI_PROVIDER === "mock"
    ? mockProvider
    : null;
}

import type { GenerationInput } from "../ai/types";

const habitats = {
  land: "an open terrestrial habitat",
  ocean: "an underwater marine habitat",
  cave: "a subterranean cave habitat",
};

export function createCreaturePrompt({ environment, parameters }: GenerationInput): string {
  if (!Object.hasOwn(habitats, environment)) throw new RangeError("Invalid creature environment");
  const scales = [
    ["temperature (cold to hot)", parameters.temperature],
    ["habitat space (cramped to open)", parameters.space],
    ["light (dark to bright)", parameters.brightness],
    ["food abundance (scarce to abundant)", parameters.food],
    ["predator pressure (low to high)", parameters.predators],
  ] as const;
  for (const [, value] of scales) {
    if (!Number.isInteger(value) || value < 1 || value > 10) {
      throw new RangeError("Creature parameters must be integers between 1 and 10");
    }
  }

  const traits = scales.map(([label, value]) => `${label}: ${value}/10`).join("; ");
  return `Design one fictional animal evolved 100 years into the future for ${habitats[environment]}. ` +
    `Show plausible visual adaptations to these conditions: ${traits}. ` +
    "Single full-body creature, three-quarter view, centered, all limbs visible, " +
    "uniform off-white background, even lighting, no scenery, no text or other objects. " +
    "Clear silhouette and distinct anatomy, suitable as a reference for a textured 3D model.";
}

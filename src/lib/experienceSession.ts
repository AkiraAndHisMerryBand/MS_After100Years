import type { ApiResult, Environment, Parameters } from "./types";

export type CurrentExperience = {
  id: string;
  environment: Environment;
  status: "active";
};

const PROGRESS = "deviceExperienceProgress";
const RESULT = "creatureTestResult";
const DRAFT = "deviceParameterDraft";
type Progress = { experienceId: string; stage: "setting" | "submitted" };

export function clearExperienceSession(storage: Storage) {
  for (const key of [PROGRESS, RESULT, DRAFT, "releasedCreature"]) storage.removeItem(key);
}

export function saveProgress(storage: Storage, progress: Progress) {
  storage.setItem(PROGRESS, JSON.stringify(progress));
}

export function saveParameterDraft(storage: Storage, experienceId: string, values: Parameters) {
  storage.setItem(DRAFT, JSON.stringify({ experienceId, values }));
}

export function getParameterDraft(storage: Storage, experienceId: string): Parameters | null {
  try {
    const draft = JSON.parse(storage.getItem(DRAFT) ?? "null");
    if (draft?.experienceId !== experienceId || !draft.values) return null;
    const { temperature, space, brightness, food, predators } = draft.values;
    if (![temperature, space, brightness, food, predators].every(n => Number.isInteger(n) && n >= 1 && n <= 10)) {
      return null;
    }
    return { temperature, space, brightness, food, predators };
  } catch {
    return null;
  }
}

export function getExperienceResult(storage: Storage, experience: CurrentExperience): ApiResult | null {
  try {
    const result = JSON.parse(storage.getItem(RESULT) ?? "null") as ApiResult | null;
    return result?.receiveData?.experience_id === experience.id &&
      result.receiveData.environment === experience.environment &&
      result.creature && result.creature_id ? result : null;
  } catch {
    return null;
  }
}

export function saveExperienceResult(storage: Storage, result: ApiResult) {
  storage.setItem(RESULT, JSON.stringify(result));
}

export function experienceDestination(storage: Storage, experience: CurrentExperience): string {
  if (getExperienceResult(storage, experience)) return "/result";
  try {
    const progress = JSON.parse(storage.getItem(PROGRESS) ?? "null") as Progress | null;
    if (progress?.experienceId === experience.id && progress.stage === "setting") {
      return `/setting?environment=${experience.environment}`;
    }
  } catch {
    // An unknown state is not safe to resubmit.
  }
  return "/error?reason=recovery";
}

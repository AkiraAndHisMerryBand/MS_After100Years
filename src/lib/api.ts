import type {
    Environment,
    Parameters,
    ApiResult,
    ReleaseResult,
} from "./types";
import type { CurrentExperience } from "./experienceSession";

export class ApiRequestError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = "ApiRequestError";
        this.status = status;
    }
}

async function requestApi<T>(path: string, fallback: string, init?: RequestInit) {
    const response = await fetch(path, {
        ...init, credentials: "same-origin", cache: "no-store",
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result === null || result.success === false) {
        const message: unknown = typeof result?.error === "string" ? result.error : result?.error?.message;
        throw new ApiRequestError(response.status,
            typeof message === "string" ? message : `${fallback}（${response.status}）`);
    }
    return { result: result as T, status: response.status };
}

function postJson(body: object): RequestInit {
    return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export const registerDevice = async (token: string) =>
    (await requestApi<{ data: { device_id: string } }>("/api/devices/register",
        "端末の登録に失敗しました", postJson({ registration_token: token }))).result.data;

export const getDevice = async () =>
    (await requestApi<{ data: { device_id: string } }>("/api/devices/me", "端末を確認できませんでした")).result.data;

export const getCurrentExperience = async () =>
    (await requestApi<{ data: CurrentExperience | null }>("/api/experiences/current",
        "進行中の体験を確認できませんでした")).result.data;

export const createExperience = async (environment: Environment) => {
    const { result, status } = await requestApi<{ data: CurrentExperience }>("/api/experiences",
        "体験開始に失敗しました", postJson({ environment }));
    return { experience: result.data, created: status === 201 };
};

export async function abortExperience(id: string) {
    try {
        await requestApi(`/api/experiences/${encodeURIComponent(id)}`, "体験を中断できませんでした", { method: "PATCH" });
    } catch (error) {
        if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
        // The experience may already have been completed by a concurrent request.
        if ((await getCurrentExperience())?.id === id) throw error;
    }
}

// バックエンドに設定データを送信する
export const createCreature = async (
    environment: Environment,
    values: Parameters,
    experienceId: string
): Promise<ApiResult> => {
    const requestData = {
        experience_id: experienceId,
        environment: environment,
        temperature: values.temperature,
        space: values.space,
        brightness: values.brightness,
        food: values.food,
        predators: values.predators,
    };

    return (await requestApi<ApiResult>("/api/creatures", "生物生成に失敗しました", postJson(requestData))).result;
};

// 生物を放出する
export const releaseCreature = async (
    creatureId: string,
    name: string
): Promise<ReleaseResult> => {
    return (await requestApi<ReleaseResult>("/api/releases", "生物の放出に失敗しました",
        postJson({ creature_id: creatureId, name: name.trim() }))).result;
};
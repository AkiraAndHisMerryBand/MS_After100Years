import type {
    Environment,
    Parameters,
    ApiResult,
    ReleaseResult,
} from "./types";

// テスト用の端末ID
// 将来的に端末認証で取得するIDへ置き換える
export const DEVICE_ID = "tablet-01";

// 体験を開始する
export const createExperience = async (
    deviceId: string,
    environment: Environment
): Promise<string> => {
    const response = await fetch("/api/experiences", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            device_id: deviceId,
            environment: environment,
        }),
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error ||
            `体験開始に失敗しました（${response.status}）`
        );
    }

    return result.experience.id;
};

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

    const response = await fetch("/api/creatures", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(requestData),
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error ||
            `生物生成に失敗しました（${response.status}）`
        );
    }

    return result;
};

// 生物を放出する
export const releaseCreature = async (
    deviceId: string,
    experienceId: string,
    creatureId: string,
    name: string
): Promise<ReleaseResult> => {
    const response = await fetch("/api/releases", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            device_id: deviceId,
            experience_id: experienceId,
            creature_id: creatureId,
            name: name.trim(),
        }),
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error ||
            `生物の放出に失敗しました（${response.status}）`
        );
    }

    return result;
};
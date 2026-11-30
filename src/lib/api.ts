import type { Environment, Parameters, ApiResult } from "./types";

// 体験を開始する
export const createExperience = async (deviceId: string) => {
    const response = await fetch("/api/experiences", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            device_id: deviceId,
        }),
    });

    if (!response.ok) {
        throw new Error(`体験開始に失敗しました（${response.status}）`);
    }

    const result = await response.json();

    return result.experience.id as string;
};

// バックエンドに設定データを送信する
export const createCreature = async (
    environment: Environment,
    values: Parameters,
    experienceId?: string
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

    if (!response.ok) {
        throw new Error(`API通信に失敗しました（${response.status}）`);
    }

    const result = await response.json();

    return result;
};

// 生物を放出する
export const releaseCreature = async (
    creatureId: string,
    name: string
) => {
    const response = await fetch("/api/releases", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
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
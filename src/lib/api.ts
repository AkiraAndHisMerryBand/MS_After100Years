import type { Environment, Parameters } from "./types";

// バックエンドに設定データを送信する
export const createCreature = async (
    environment: Environment,
    values: Parameters
) => {
    const requestData = {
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


// 生物の名前を確定して放出する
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
            name: name,
        }),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
        throw new Error(
            result?.error ?? "放出に失敗しました"
        );
    }

    if (response.status !== 201) {
        throw new Error("放出登録の成功を確認できませんでした");
    }

    return result;
};
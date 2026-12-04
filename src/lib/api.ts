import type { Environment, Parameters } from "./types";
import { mockCreateExperience, mockCreateGenerationJob, mockGetGenerationJob } from "./mockApi";

// モックAPIを使用するかどうか
const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === "true";

// 選択した環境を送信して体験を開始する
export const createExperience = async (
    environment: Environment
): Promise<{ id: string; status: string }> => {

    // モックまたは実際のAPIからレスポンスを取得
    const result = USE_MOCK
        ? await mockCreateExperience(environment)
        : await fetch("/api/experiences", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                environment: environment,
            }),
        }).then(async (response) => {
            const data = await response.json().catch(() => null);

            if (!response.ok) {
                throw new Error(
                    data?.error?.message ??
                    `API通信に失敗しました（${response.status}）`
                );
            }

            return data;
        });

    // 共通のレスポンス確認
    if (!result?.success) {
        throw new Error(
            result?.error?.message ?? "体験の開始に失敗しました"
        );
    }

    if (!result.data?.id || result.data.status !== "active") {
        throw new Error("体験の開始を確認できませんでした");
    }

    return result.data;
};

// 体験IDとパラメータを送信して生成を開始する
export const createGenerationJob = async (
    experienceId: string,
    values: Parameters
): Promise<{ id: string; status: string }> => {

    // モックまたは実際のAPIからレスポンスを取得
    const result = USE_MOCK
        ? await mockCreateGenerationJob(experienceId, values)
        : await fetch("/api/generation-jobs", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                experience_id: experienceId,
                parameters: values,
            }),
        }).then(async (response) => {
            const data = await response.json().catch(() => null);

            if (!response.ok) {
                throw new Error(
                    data?.error?.message ??
                    `API通信に失敗しました（${response.status}）`
                );
            }

            return data;
        });

    // 共通のレスポンス確認
    if (!result?.success) {
        throw new Error(
            result?.error?.message ?? "生成の開始に失敗しました"
        );
    }

    if (!result.data?.id || result.data.status !== "QUEUED") {
        throw new Error("生成の開始を確認できませんでした");
    }

    return result.data;
};

// ジョブIDを使用して生成状況を取得する
export const getGenerationJob = async (
    jobId: string
): Promise<{
    id: string;
    status: string;
    creature_id: string | null;
    image_asset_id: string | null;
}> => {

    // モックまたは実際のAPIからレスポンスを取得
    const result = USE_MOCK
        ? await mockGetGenerationJob(jobId)
        : await fetch(
            `/api/generation-jobs/${encodeURIComponent(jobId)}`,
            {
                method: "GET",
                cache: "no-store",
            }
        ).then(async (response) => {
            const data = await response.json().catch(() => null);

            if (!response.ok) {
                throw new Error(
                    data?.error?.message ??
                    `API通信に失敗しました（${response.status}）`
                );
            }

            return data;
        });

    // 共通のレスポンス確認
    if (!result?.success) {
        throw new Error(
            result?.error?.message ?? "生成状況の取得に失敗しました"
        );
    }

    if (!result.data?.id || !result.data.status) {
        throw new Error("生成状況を確認できませんでした");
    }

    return result.data;
};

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
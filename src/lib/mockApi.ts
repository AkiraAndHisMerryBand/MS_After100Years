import type { Environment, Parameters } from "./types";

// APIの通信待ち時間を再現する
const delay = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

// モックのジョブIDと生成開始時刻を管理する
const mockJobs = new Map<string, number>();

// 環境選択APIのモック
export const mockCreateExperience = async (
    environment: Environment
) => {
    await delay(500);

    const result = {
        success: true,
        data: {
            id: `mock-exp-${Date.now()}`,
            status: "active",
        },
        error: null,
    };

    console.log("[Mock] 環境選択:", environment);
    console.log("[Mock] 体験開始:", result);

    return result;
};

// 生成開始APIのモック
export const mockCreateGenerationJob = async (
    experienceId: string,
    values: Parameters
) => {
    await delay(500);

    // ジョブIDを発行
    const jobId = `mock-job-${Date.now()}`;

    // 生成開始時刻を保存
    mockJobs.set(jobId, Date.now());

    const result = {
        success: true,
        data: {
            id: jobId,
            status: "QUEUED",
        },
        error: null,
    };

    console.log("[Mock] 生成開始リクエスト:", {
        experience_id: experienceId,
        parameters: values,
    });

    console.log("[Mock] 生成開始レスポンス:", result);

    return result;
};

// 生成状況取得APIのモック
export const mockGetGenerationJob = async (
    jobId: string
) => {
    await delay(300);

    const startTime = mockJobs.get(jobId);

    // ジョブIDが存在しない場合
    if (startTime === undefined) {
        return {
            success: false,
            data: null,
            error: {
                code: "JOB_NOT_FOUND",
                message: "生成ジョブが見つかりません",
            },
        };
    }

    // 生成開始からの経過時間
    const elapsedTime = Date.now() - startTime;

    // 経過時間によって生成状況を変更
    const status =
        elapsedTime < 5000
            ? "QUEUED"
            : elapsedTime < 10000
                ? "IMAGE_GENERATING"
                : "MODEL_GENERATING";

    const isImageReady = elapsedTime >= 10000;

    const result = {
        success: true,
        data: {
            id: jobId,
            status: status,
            creature_id: isImageReady
                ? `mock-creature-${jobId}`
                : null,
            image_asset_id: isImageReady
                ? `mock-asset-${jobId}`
                : null,
        },
        error: null,
    };

    console.log("[Mock] 生成状況:", result);

    return result;
};
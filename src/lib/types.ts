/* 生息環境 */
export type Environment = "land" | "ocean" | "cave";

/* 環境パラメータ */
export type Parameters = {
    temperature: number;
    space: number;
    brightness: number;
    food: number;
    predators: number;
};

/* 生物の特徴 */
export type CreatureFeatures = {
    diet: string;
    size: string;
    color: string;
    defense: number;
    lifespan: number;
    mobility: string;
    reproduction: string;
    aggressiveness: number;
};

/* 生物を放つときのデータ */
export type ReleaseData = {
    id: string;
    name: string;
    environment: Environment;
    parameters: Parameters;
    imageUrl: string;
    description: string;
};

/* バックエンドから受け取る生物生成結果 */
export type ApiResult = {
    message: string;

    receiveData: Parameters & {
        experience_id: string;
        environment: Environment;
    };

    // DBが発行した生物ID
    creature_id: string;

    // 生成ジョブID
    generation_job_id: string;

    // DBに登録された生物情報
    creature: {
        id: string;
        generation_job_id: string;
        name: string | null;
        environment: Environment;
        parameters: Parameters;
        features: CreatureFeatures | null;
        description: string | null;
        created_at: string;
        released_at: string | null;
    };

    // 既存のフロントとの互換性のため残す
    id?: string;
    name?: string;
    imageUrl?: string;
    description?: string;
};

/* 放出APIから受け取るデータ */
export type ReleaseResult =
    | {
        success: true;
        data: {
            creature_id: string;
            experience_status: "completed";
        };
        error: null;
    }
    | {
        success: false;
        data: null;
        error: {
            code: string;
            message: string;
        };
    };
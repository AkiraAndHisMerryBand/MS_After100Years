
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

/* 生物を放つときのデータ */
export type ReleaseData = {
    id: string;
    name: string;
    environment: Environment;
    parameters: Parameters;
    imageUrl: string;
    description: string;
};

// バックエンドから受け取るデータ
export type ApiResult = {
    message: string;

    receiveData: Parameters & {
        experience_id: string;
        environment: Environment;
    };

    // DBが発行した生物ID
    creature_id: string;

    // DBに登録された生物情報
    creature: {
        id: string;
        experience_id: string;
        name: string | null;
        environment: Environment;
        parameters: Parameters;
        description: string | null;
        created_at: string;
    };

    // 既存のフロントとの互換性のため残す
    id?: string;
    name?: string;
    imageUrl?: string;
    description?: string;
};

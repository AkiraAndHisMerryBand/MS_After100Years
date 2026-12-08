using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;

// ==========================================
// データモデル定義（APIのJSONや設定ファイル用）
// ==========================================

// 生物データ1件分の構造体（display_state / display_events のレスポンス用）
[System.Serializable]
public class CreatureData
{
    public string id;
    public string creature_id;
    public string name;
    public string environment;
    public string event_type;
    public string imageUrl;
    public string description;
    public bool is_active = true;
    public string removed_at;
    public CreatureParameters parameters;

    // 生物を一意に識別するIDを返す（creature_id があれば優先、なければ id）
    public string GetUniqueId()
    {
        return !string.IsNullOrEmpty(creature_id) ? creature_id : id;
    }

    // 表示名・オブジェクト名用の名前を返す（空の場合は "Unknown"）
    public string GetDisplayName()
    {
        return !string.IsNullOrEmpty(name) ? name : "Unknown";
    }
}

// 生物の環境・生態パラメータ
[System.Serializable]
public class CreatureParameters
{
    public float temperature;
    public float space;
    public float brightness;
    public float food;
    public float predators;
}

// Resources/config.json から読み込む設定
[System.Serializable]
public class ConfigData
{
    public string baseUrl;
}

// カメラが使えない場合のフォールバック用ボックス範囲
[System.Serializable]
public class EnvironmentSpawnArea
{
    public string environmentName = "ocean";
    public Vector3 center = Vector3.zero;
    public Vector3 areaSize = new Vector3(10f, 2f, 10f);
}

// 環境ごとのカメラ基準スポーン条件
[System.Serializable]
public class CameraSpawnRule
{
    [Header("この環境で使用するカメラ")]
    public Camera targetCamera;

    [Header("カメラからの距離（メートル）")]
    [Min(0.1f)]
    public float minDistance = 3f;
    [Min(0.5f)]
    public float maxDistance = 12f;

    [Header("画面端の余白（0.0〜0.45 推奨: 0.15 で上下左右15%内側）")]
    [Range(0f, 0.45f)]
    public float viewportMargin = 0.15f;

    [Header("カメラ未設定/非アクティブ時のフォールバック範囲")]
    public EnvironmentSpawnArea fallbackArea = new EnvironmentSpawnArea();
}

// ==========================================
// メイン処理：API取得・ポーリング・オブジェクト生成
// ==========================================
public class UnityApiPoller : MonoBehaviour
{
    // --- Inspector設定項目 ---
    [Header("バックエンドのベースURL（config.jsonがない場合のフォールバック）")]
    public string baseUrl = "http://127.0.0.1:3000";

    [Header("対象環境（all で ocean / land / cave すべて対象、または個別指定）")]
    public string targetEnvironment = "all";

    [Header("環境ごとの最大生成数")]
    public int maxPerEnvironment = 10;

    [Header("環境ごとのカメラ基準スポーン設定")]
    public CameraSpawnRule landSpawnRule = new CameraSpawnRule
    {
        minDistance = 4f,
        maxDistance = 15f,
        viewportMargin = 0.15f,
        fallbackArea = new EnvironmentSpawnArea { environmentName = "land", center = new Vector3(20f, 1f, 0f), areaSize = new Vector3(10f, 2f, 10f) }
    };

    public CameraSpawnRule caveSpawnRule = new CameraSpawnRule
    {
        minDistance = 3f,
        maxDistance = 12f,
        viewportMargin = 0.15f,
        fallbackArea = new EnvironmentSpawnArea
        {
            environmentName = "cave",
            center = new Vector3(-20f, 1f, 0f),
            areaSize = new Vector3(10f, 2f, 10f)
        }
    };

    public CameraSpawnRule seaSpawnRule = new CameraSpawnRule
    {
        minDistance = 3f,
        maxDistance = 14f,
        viewportMargin = 0.15f,
        fallbackArea = new EnvironmentSpawnArea { environmentName = "ocean", center = new Vector3(0f, 1f, 0f), areaSize = new Vector3(10f, 2f, 10f) }
    };

    // --- 内部状態管理 ---
    // 重複生成を防ぐために生成済みの生物IDを保持
    private HashSet<string> spawnedCreatureIds = new HashSet<string>();

    // 環境ごとの現在の生成数（最大 maxPerEnvironment まで）
    private Dictionary<string, int> environmentSpawnCounts = new Dictionary<string, int>
    {
        { "ocean", 0 },
        { "land", 0 },
        { "cave", 0 }
    };

    // 生成対象として許可する環境名
    private readonly string[] validEnvironments = { "ocean", "land", "cave" };

    // ライフサイクル：オブジェクト生成直後にカメラ参照を自動補完
    void Awake()
    {
        if (landSpawnRule.targetCamera == null)
        {
            GameObject go = GameObject.Find("Main Camera");
            if (go != null) landSpawnRule.targetCamera = go.GetComponent<Camera>();
        }
        if (caveSpawnRule.targetCamera == null)
        {
            GameObject go = GameObject.Find("Cave Camera");
            if (go != null) caveSpawnRule.targetCamera = go.GetComponent<Camera>();
        }
        if (seaSpawnRule.targetCamera == null)
        {
            GameObject go = GameObject.Find("Sea Camera");
            if (go != null) seaSpawnRule.targetCamera = go.GetComponent<Camera>();
        }
    }

    // ライフサイクル：設定読込 → 初期データ取得 → 5秒間隔ポーリング開始
    void Start()
    {
        LoadConfig();
        StartCoroutine(FetchInitialDisplayState());
        StartCoroutine(PollDisplayEventsRoutine());
    }

    // Resources/config.json からベースURLを読み込む
    void LoadConfig()
    {
        TextAsset jsonFile = Resources.Load<TextAsset>("config");
        if (jsonFile != null)
        {
            try
            {
                ConfigData config = JsonUtility.FromJson<ConfigData>(jsonFile.text);
                if (!string.IsNullOrEmpty(config.baseUrl))
                {
                    baseUrl = config.baseUrl.TrimEnd('/');
                    Debug.Log("config.json からベースURLを読み込みました: " + baseUrl);
                }
            }
            catch (System.Exception e)
            {
                Debug.LogWarning("config.json のパースに失敗しました: " + e.Message);
            }
        }
        else
        {
            baseUrl = baseUrl.TrimEnd('/');
            Debug.Log("Resources/config.json が見つからないため、デフォルトのベースURLを使用します: " + baseUrl);
        }
    }

    // ==========================================
    // 通信処理①：起動時に /api/display-state から初期状態を取得
    // ==========================================
    IEnumerator FetchInitialDisplayState()
    {
        string uri = BuildEndpointUrl("/api/display-state");
        Debug.Log("[初期化] display_state にリクエスト送信: " + uri);

        using (UnityWebRequest webRequest = UnityWebRequest.Get(uri))
        {
            yield return webRequest.SendWebRequest();

            if (webRequest.result == UnityWebRequest.Result.ConnectionError ||
                webRequest.result == UnityWebRequest.Result.ProtocolError)
            {
                Debug.LogError("[通信エラー] display_state の取得に失敗しました: " + webRequest.error);
            }
            else
            {
                string jsonText = webRequest.downloadHandler.text;
                Debug.Log("【display_state からのデータ】: " + jsonText);
                ProcessCreaturesPayload(jsonText, "InitialState");
            }
        }
    }

    // ==========================================
    // 通信処理②：5秒ごとに /api/display-events をポーリング
    // ==========================================
    IEnumerator PollDisplayEventsRoutine()
    {
        while (true)
        {
            yield return new WaitForSeconds(5f);

            string uri = BuildEndpointUrl("/api/display-events");
            using (UnityWebRequest webRequest = UnityWebRequest.Get(uri))
            {
                yield return webRequest.SendWebRequest();

                if (webRequest.result == UnityWebRequest.Result.ConnectionError ||
                    webRequest.result == UnityWebRequest.Result.ProtocolError)
                {
                    Debug.LogError("[通信エラー] display_events のポーリングに失敗しました: " + webRequest.error);
                }
                else
                {
                    string jsonText = webRequest.downloadHandler.text;
                    if (!string.IsNullOrEmpty(jsonText) && jsonText != "{}" && jsonText != "[]")
                    {
                        Debug.Log("【display_events からのデータ】: " + jsonText);
                        ProcessCreaturesPayload(jsonText, "Event");
                    }
                }
            }
        }
    }

    // targetEnvironment に応じてクエリパラメータ付きのURLを組み立てる
    string BuildEndpointUrl(string path)
    {
        string cleanPath = path.StartsWith("/") ? path : "/" + path;
        if (string.IsNullOrEmpty(targetEnvironment) || targetEnvironment.ToLower() == "all")
        {
            return baseUrl + cleanPath;
        }
        return baseUrl + cleanPath + "?environment=" + targetEnvironment;
    }

    // ==========================================
    // データ解析・生成条件チェック（配列/単体JSON対応）
    // ==========================================
    void ProcessCreaturesPayload(string jsonText, string sourceTag)
    {
        if (string.IsNullOrWhiteSpace(jsonText)) return;

        string trimmed = jsonText.Trim();
        List<CreatureData> creaturesToProcess = new List<CreatureData>();

        // JSONが配列 [...] か単体 {...} かを判定してパース
        try
        {
            if (trimmed.StartsWith("["))
            {
                CreatureData[] arr = JsonHelper.FromJson<CreatureData>(trimmed);
                if (arr != null)
                {
                    creaturesToProcess.AddRange(arr);
                }
            }
            else if (trimmed.StartsWith("{"))
            {
                CreatureData single = JsonUtility.FromJson<CreatureData>(trimmed);
                if (single != null)
                {
                    creaturesToProcess.Add(single);
                }
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError("[JSONパースエラー (" + sourceTag + ")] " + e.Message + " / 対象JSON: " + jsonText);
            return;
        }

        // 各生物データについて生成可否を判定し、条件を満たせばスポーン
        foreach (var creature in creaturesToProcess)
        {
            if (creature == null) continue;
            if (!creature.is_active || !string.IsNullOrEmpty(creature.removed_at)) continue;

            string uniqueId = creature.GetUniqueId();
            if (string.IsNullOrEmpty(uniqueId)) continue;

            string env = string.IsNullOrEmpty(creature.environment) ? "" : creature.environment.ToLower();
            if (!IsValidTargetEnvironment(env)) continue;

            // 重複チェック
            if (spawnedCreatureIds.Contains(uniqueId)) continue;

            // 環境ごとの上限数チェック
            if (!environmentSpawnCounts.ContainsKey(env))
            {
                environmentSpawnCounts[env] = 0;
            }

            if (environmentSpawnCounts[env] >= maxPerEnvironment)
            {
                continue;
            }

            // カウント更新とオブジェクト生成
            spawnedCreatureIds.Add(uniqueId);
            environmentSpawnCounts[env]++;

            string displayName = creature.GetDisplayName();
            Debug.Log("[" + sourceTag + "] 生成 (" + env + " " + environmentSpawnCounts[env] + "/" + maxPerEnvironment + "): " + displayName + " (" + uniqueId + ")");
            SpawnCreatureSphere(creature, env, uniqueId, displayName);
        }
    }

    // 指定された環境が対象（ocean / land / cave かつ targetEnvironment に一致）か判定
    bool IsValidTargetEnvironment(string env)
    {
        foreach (string valid in validEnvironments)
        {
            if (env == valid)
            {
                if (string.IsNullOrEmpty(targetEnvironment) || targetEnvironment.ToLower() == "all")
                {
                    return true;
                }
                return env == targetEnvironment.ToLower();
            }
        }
        return false;
    }

    // 環境名に対応する CameraSpawnRule を返す
    CameraSpawnRule GetRuleForEnvironment(string env)
    {
        if (env == "land") return landSpawnRule;
        if (env == "cave") return caveSpawnRule;
        return seaSpawnRule; // "ocean"
    }

    // ==========================================
    // スポーン座標計算（カメラ視界内＋指定距離範囲）
    // ==========================================
    Vector3 GetSpawnPositionInEnvironment(string env)
    {
        CameraSpawnRule rule = GetRuleForEnvironment(env);

        // 対象カメラが有効な場合はビューポート座標と距離からワールド座標を計算
        if (rule.targetCamera != null && rule.targetCamera.isActiveAndEnabled)
        {
            float minDist = Mathf.Max(0.1f, Mathf.Min(rule.minDistance, rule.maxDistance));
            float maxDist = Mathf.Max(minDist, Mathf.Max(rule.minDistance, rule.maxDistance));

            float margin = Mathf.Clamp(rule.viewportMargin, 0f, 0.45f);
            float u = Random.Range(margin, 1f - margin); // 画面の横位置（0〜1）
            float v = Random.Range(margin, 1f - margin); // 画面の縦位置（0〜1）
            float dist = Random.Range(minDist, maxDist); // カメラからの距離（m）

            Vector3 worldPos = rule.targetCamera.ViewportToWorldPoint(new Vector3(u, v, dist));

            // カメラからの実距離を [minDist, maxDist] の範囲内に収める
            Vector3 toPos = worldPos - rule.targetCamera.transform.position;
            float currentDist = toPos.magnitude;
            if (currentDist > 0.0001f)
            {
                float clampedDist = Mathf.Clamp(currentDist, minDist, maxDist);
                worldPos = rule.targetCamera.transform.position + toPos.normalized * clampedDist;
            }

            return worldPos;
        }

        // カメラが使えない場合のフォールバック（指定ボックス範囲内のランダム座標）
        EnvironmentSpawnArea area = rule.fallbackArea;
        float halfX = area.areaSize.x * 0.5f;
        float halfY = area.areaSize.y * 0.5f;
        float halfZ = area.areaSize.z * 0.5f;

        return new Vector3(
            area.center.x + Random.Range(-halfX, halfX),
            area.center.y + Random.Range(-halfY, halfY),
            area.center.z + Random.Range(-halfZ, halfZ)
        );
    }

    // ==========================================
    // 球体オブジェクトの生成と見た目設定
    // ==========================================
    void SpawnCreatureSphere(CreatureData creature, string env, string uniqueId, string displayName)
    {
        GameObject sphere = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        sphere.transform.position = GetSpawnPositionInEnvironment(env);
        sphere.name = "Creature_" + env + "_" + displayName + "_" + uniqueId;

        // 環境ごとの仮色を設定
        Renderer renderer = sphere.GetComponent<Renderer>();
        if (renderer != null)
        {
            if (env == "ocean") renderer.material.color = Color.blue;
            else if (env == "cave") renderer.material.color = Color.gray;
            else if (env == "land") renderer.material.color = Color.yellow;
        }

        Debug.Log("球体オブジェクトを生成しました: " + sphere.name + " at " + sphere.transform.position);
    }
}

// ==========================================
// ユーティリティ：JSON配列のパース補助
// ==========================================
public static class JsonHelper
{
    public static T[] FromJson<T>(string json)
    {
        string newJson = "{\"array\":" + json + "}";
        Wrapper<T> wrapper = JsonUtility.FromJson<Wrapper<T>>(newJson);
        return wrapper.array;
    }

    [System.Serializable]
    class Wrapper<T>
    {
        public T[] array;
    }
}
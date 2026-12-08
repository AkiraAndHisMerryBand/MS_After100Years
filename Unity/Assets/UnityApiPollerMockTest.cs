using System.Collections;
using System.Collections.Generic;
using UnityEngine;

// ==========================================
// 通信なし・オフライン動作確認用モック版
// 起動時（初期データ）と5秒ごとのポーリング（追加データ）を擬似的に再現
// ==========================================

[System.Serializable]
public class MockCreatureData
{
    public string id;
    public string creature_id;
    public string name;
    public string environment;
    public string event_type;
    public bool is_active = true;
    public string removed_at;

    public string GetUniqueId()
    {
        return !string.IsNullOrEmpty(creature_id) ? creature_id : id;
    }

    public string GetDisplayName()
    {
        return !string.IsNullOrEmpty(name) ? name : "Unknown";
    }
}

[System.Serializable]
public class MockEnvironmentSpawnArea
{
    public string environmentName = "ocean";
    public Vector3 center = Vector3.zero;
    public Vector3 areaSize = new Vector3(10f, 2f, 10f);
}

[System.Serializable]
public class MockCameraSpawnRule
{
    [Header("この環境で使用するカメラ")]
    public Camera targetCamera;

    [Header("カメラからの距離（メートル）")]
    [Min(0.1f)]
    public float minDistance = 3f;
    [Min(0.5f)]
    public float maxDistance = 12f;

    [Header("画面端の余白（0.0〜0.45）")]
    [Range(0f, 0.45f)]
    public float viewportMargin = 0.15f;

    [Header("カメラ未設定/非アクティブ時のフォールバック範囲")]
    public MockEnvironmentSpawnArea fallbackArea = new MockEnvironmentSpawnArea();
}

public class UnityApiPollerMockTest : MonoBehaviour
{
    // --- Inspector設定項目 ---
    [Header("対象環境（all で ocean / land / cave すべて対象、または個別指定）")]
    public string targetEnvironment = "all";

    [Header("環境ごとの最大生成数")]
    public int maxPerEnvironment = 10;

    [Header("5秒ごとのポーリングで流すダミーデータの回数（0で無限）")]
    public int mockEventRounds = 3;

    [Header("環境ごとのカメラ基準スポーン設定")]
    public MockCameraSpawnRule landSpawnRule = new MockCameraSpawnRule
    {
        minDistance = 4f,
        maxDistance = 15f,
        viewportMargin = 0.15f,
        fallbackArea = new MockEnvironmentSpawnArea { environmentName = "land", center = new Vector3(20f, 1f, 0f), areaSize = new Vector3(10f, 2f, 10f) }
    };

    public MockCameraSpawnRule caveSpawnRule = new MockCameraSpawnRule
    {
        minDistance = 3f,
        maxDistance = 12f,
        viewportMargin = 0.15f,
        fallbackArea = new MockEnvironmentSpawnArea { environmentName = "cave", center = new Vector3(-20f, 1f, 0f), areaSize = new Vector3(10f, 2f, 10f) }
    };

    public MockCameraSpawnRule seaSpawnRule = new MockCameraSpawnRule
    {
        minDistance = 3f,
        maxDistance = 14f,
        viewportMargin = 0.15f,
        fallbackArea = new MockEnvironmentSpawnArea { environmentName = "ocean", center = new Vector3(0f, 1f, 0f), areaSize = new Vector3(10f, 2f, 10f) }
    };

    // --- 内部状態管理 ---
    private HashSet<string> spawnedCreatureIds = new HashSet<string>();
    private Dictionary<string, int> environmentSpawnCounts = new Dictionary<string, int>
    {
        { "ocean", 0 },
        { "land", 0 },
        { "cave", 0 }
    };
    private readonly string[] validEnvironments = { "ocean", "land", "cave" };

    // ライフサイクル：カメラの自動補完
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

    // ライフサイクル：起動時の擬似初期取得 → 5秒ごとの擬似ポーリング開始
    void Start()
    {
        Debug.Log("[MOCK] オフラインテストモードを開始します。");
        SimulateInitialDisplayState();
        StartCoroutine(SimulatePollDisplayEventsRoutine());
    }

    // ① 起動時：display_state 成功時のダミーJSONを処理
    void SimulateInitialDisplayState()
    {
        string mockInitialJson = @"[
            { ""creature_id"": ""ocean-init-01"", ""name"": ""海クラゲA"", ""environment"": ""ocean"", ""is_active"": true },
            { ""creature_id"": ""ocean-init-02"", ""name"": ""深海魚B"", ""environment"": ""ocean"", ""is_active"": true },
            { ""creature_id"": ""land-init-01"", ""name"": ""草原トカゲA"", ""environment"": ""land"", ""is_active"": true },
            { ""creature_id"": ""land-init-02"", ""name"": ""森フクロウB"", ""environment"": ""land"", ""is_active"": true },
            { ""creature_id"": ""cave-init-01"", ""name"": ""鍾乳コウモリA"", ""environment"": ""cave"", ""is_active"": true },
            { ""creature_id"": ""cave-init-02"", ""name"": ""発光スライムB"", ""environment"": ""cave"", ""is_active"": true }
        ]";

        Debug.Log("[MOCK 初期化] display_state 相当のダミーデータを処理します。");
        ProcessCreaturesPayload(mockInitialJson, "MockInitialState");
    }

    // ② 5秒ごと：display_events 成功時のダミーJSONを順次流す
    IEnumerator SimulatePollDisplayEventsRoutine()
    {
        int round = 0;

        while (mockEventRounds <= 0 || round < mockEventRounds)
        {
            yield return new WaitForSeconds(5f);
            round++;

            // 重複ID（ocean-init-01）や上限超えテスト用のデータも含めて検証できるようにする
            string mockEventJson = @"[
                { ""creature_id"": ""ocean-init-01"", ""name"": ""重複テスト海クラゲA"", ""environment"": ""ocean"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""ocean-ev-" + round + @"-1"", ""name"": ""新着クジラ_" + round + @""", ""environment"": ""ocean"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""ocean-ev-" + round + @"-2"", ""name"": ""新着エイ_" + round + @""", ""environment"": ""ocean"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""ocean-ev-" + round + @"-3"", ""name"": ""新着イカ_" + round + @""", ""environment"": ""ocean"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""ocean-ev-" + round + @"-4"", ""name"": ""新着タコ_" + round + @""", ""environment"": ""ocean"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""land-ev-" + round + @"-1"", ""name"": ""新着シカ_" + round + @""", ""environment"": ""land"", ""event_type"": ""added"", ""is_active"": true },
                { ""creature_id"": ""cave-ev-" + round + @"-1"", ""name"": ""新着サンショウウオ_" + round + @""", ""environment"": ""cave"", ""event_type"": ""added"", ""is_active"": true }
            ]";

            Debug.Log("[MOCK ポーリング #" + round + "] 5秒経過：ダミーイベントを処理します。");
            ProcessCreaturesPayload(mockEventJson, "MockEvent#" + round);
        }

        Debug.Log("[MOCK] 指定回数のポーリングテストが完了しました。");
    }

    // JSON配列・単体JSONをパースして生成条件を判定
    void ProcessCreaturesPayload(string jsonText, string sourceTag)
    {
        if (string.IsNullOrWhiteSpace(jsonText)) return;

        string trimmed = jsonText.Trim();
        List<MockCreatureData> creaturesToProcess = new List<MockCreatureData>();

        try
        {
            if (trimmed.StartsWith("["))
            {
                MockCreatureData[] arr = MockJsonHelper.FromJson<MockCreatureData>(trimmed);
                if (arr != null) creaturesToProcess.AddRange(arr);
            }
            else if (trimmed.StartsWith("{"))
            {
                MockCreatureData single = JsonUtility.FromJson<MockCreatureData>(trimmed);
                if (single != null) creaturesToProcess.Add(single);
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError("[MOCK JSONパースエラー (" + sourceTag + ")] " + e.Message);
            return;
        }

        foreach (var creature in creaturesToProcess)
        {
            if (creature == null) continue;
            if (!creature.is_active || !string.IsNullOrEmpty(creature.removed_at)) continue;

            string uniqueId = creature.GetUniqueId();
            if (string.IsNullOrEmpty(uniqueId)) continue;

            string env = string.IsNullOrEmpty(creature.environment) ? "" : creature.environment.ToLower();
            if (!IsValidTargetEnvironment(env)) continue;

            if (spawnedCreatureIds.Contains(uniqueId))
            {
                Debug.Log("[MOCK スキップ] 重複IDのため生成しません: " + uniqueId);
                continue;
            }

            if (!environmentSpawnCounts.ContainsKey(env))
            {
                environmentSpawnCounts[env] = 0;
            }

            if (environmentSpawnCounts[env] >= maxPerEnvironment)
            {
                Debug.Log("[MOCK 上限到達] " + env + " は既に " + maxPerEnvironment + " 体に達しています: " + uniqueId);
                continue;
            }

            spawnedCreatureIds.Add(uniqueId);
            environmentSpawnCounts[env]++;

            string displayName = creature.GetDisplayName();
            SpawnCreatureSphere(env, uniqueId, displayName, sourceTag);
        }
    }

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

    MockCameraSpawnRule GetRuleForEnvironment(string env)
    {
        if (env == "land") return landSpawnRule;
        if (env == "cave") return caveSpawnRule;
        return seaSpawnRule;
    }

    // カメラ視界内＋指定距離範囲内の座標を計算
    Vector3 GetSpawnPositionInEnvironment(string env)
    {
        MockCameraSpawnRule rule = GetRuleForEnvironment(env);

        if (rule.targetCamera != null && rule.targetCamera.isActiveAndEnabled)
        {
            float minDist = Mathf.Max(0.1f, Mathf.Min(rule.minDistance, rule.maxDistance));
            float maxDist = Mathf.Max(minDist, Mathf.Max(rule.minDistance, rule.maxDistance));

            float margin = Mathf.Clamp(rule.viewportMargin, 0f, 0.45f);
            float u = Random.Range(margin, 1f - margin);
            float v = Random.Range(margin, 1f - margin);
            float dist = Random.Range(minDist, maxDist);

            Vector3 worldPos = rule.targetCamera.ViewportToWorldPoint(new Vector3(u, v, dist));

            Vector3 toPos = worldPos - rule.targetCamera.transform.position;
            float currentDist = toPos.magnitude;
            if (currentDist > 0.0001f)
            {
                float clampedDist = Mathf.Clamp(currentDist, minDist, maxDist);
                worldPos = rule.targetCamera.transform.position + toPos.normalized * clampedDist;
            }

            return worldPos;
        }

        MockEnvironmentSpawnArea area = rule.fallbackArea;
        float halfX = area.areaSize.x * 0.5f;
        float halfY = area.areaSize.y * 0.5f;
        float halfZ = area.areaSize.z * 0.5f;

        return new Vector3(
            area.center.x + Random.Range(-halfX, halfX),
            area.center.y + Random.Range(-halfY, halfY),
            area.center.z + Random.Range(-halfZ, halfZ)
        );
    }

    // 球体オブジェクトを生成
    void SpawnCreatureSphere(string env, string uniqueId, string displayName, string sourceTag)
    {
        GameObject sphere = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        sphere.transform.position = GetSpawnPositionInEnvironment(env);
        sphere.name = "MockCreature_" + env + "_" + displayName + "_" + uniqueId;

        Renderer renderer = sphere.GetComponent<Renderer>();
        if (renderer != null)
        {
            if (env == "ocean") renderer.material.color = Color.blue;
            else if (env == "cave") renderer.material.color = Color.gray;
            else if (env == "land") renderer.material.color = Color.yellow;
        }

        Debug.Log("[" + sourceTag + "] 生成 (" + env + " " + environmentSpawnCounts[env] + "/" + maxPerEnvironment + "): " + sphere.name + " at " + sphere.transform.position);
    }
}

public static class MockJsonHelper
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
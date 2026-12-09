using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;
using GLTFast;

public class CreatureEventApiTest : MonoBehaviour
{
    private string apiUrl =
        "http://127.0.0.1:3000/api/display-events";

    [SerializeField]
    private string assetRootPath =
        "C:/creature-assets";

    [SerializeField]
    private long lastEventId = 31;

    // モデル再取得までの時間( ﾟ∀ﾟ)･∵ﾌﾞﾊｯ!!
    [SerializeField]
    private float pollingInterval = 300f;

    [Header("スポーン位置の指定")]
    [SerializeField]
    private CreatureSpawnPlanner spawnPlanner;

    [Header("Land 地面接地設定（Terrain / Mesh）")]
    [Tooltip("地面判定するレイヤー（Terrainや地面MeshのColliderレイヤーを指定）")]
    [SerializeField]
    private LayerMask landGroundMask = ~0;

    [Tooltip("地面Raycastの開始高さ（候補位置から上へ何mから下ろすか）")]
    [SerializeField]
    private float groundRayStartHeight = 50f;

    [Tooltip("地面Raycastの最大距離")]
    [SerializeField]
    private float groundRayMaxDistance = 120f;

    [Tooltip("地面からの高さオフセット（めり込み防止用に少し浮かせる場合など）")]
    [SerializeField]
    private float landGroundOffset = 0f;

    // 生成済みモデルの管理
    private Dictionary<string, GameObject> spawnedModels =
        new Dictionary<string, GameObject>();

    // 読み込んだGLBリソースの管理
    private Dictionary<string, GltfImport> loadedModels =
        new Dictionary<string, GltfImport>();

    [Serializable]
    public class EventResponse
    {
        public string message;
        public long last_event_id;
        public DisplayEvent[] events;
    }

    [Serializable]
    public class DisplayEvent
    {
        public long id;
        public string creature_id;
        public string environment;
        public long display_order;
        public string event_type;
        public string asset_id;
        public string previous_asset_id;
        public string created_at;

        public Creature creatures;
        public GenerationAsset generation_assets;
    }

    [Serializable]
    public class Creature
    {
        public string id;
        public string name;
        public string environment;
        public CreatureParameters parameters;
        public CreatureFeatures features;
        public string description;
        public string released_at;
    }

    [Serializable]
    public class CreatureParameters
    {
        public int temperature;
        public int space;
        public int brightness;
        public int food;
        public int predators;
    }

    [Serializable]
    public class CreatureFeatures
    {
        public string diet;
        public string size;
        public string color;
        public int defense;
        public int lifespan;
        public string mobility;
        public string reproduction;
        public int aggressiveness;
    }

    [Serializable]
    public class GenerationAsset
    {
        public string id;
        public string asset_type;
        public string storage_path;
        public string file_format;
        public long file_size;
        public string checksum;
    }

    void Start()
    {
        Debug.Log(
            "イベント監視開始！ after_id: " + lastEventId
        );

        StartCoroutine(PollEvents());
    }

    // 定期的にAPIを呼び出す
    IEnumerator PollEvents()
    {
        while (true)
        {
            yield return StartCoroutine(GetEvents());

            yield return new WaitForSecondsRealtime(
                pollingInterval
            );
        }
    }

    // 新規イベントを取得
    IEnumerator GetEvents()
    {
        string url = apiUrl + "?after_id=" + lastEventId;

        using (UnityWebRequest request =
            UnityWebRequest.Get(url))
        {
            request.timeout = 10;

            yield return request.SendWebRequest();

            if (request.result !=
                UnityWebRequest.Result.Success)
            {
                Debug.LogError(
                    "イベント取得失敗: " + request.error
                );

                yield break;
            }

            EventResponse response = null;

            try
            {
                response =
                    JsonUtility.FromJson<EventResponse>(
                        request.downloadHandler.text
                    );
            }
            catch (Exception error)
            {
                Debug.LogError(
                    "JSON解析失敗: " + error.Message
                );
            }

            if (response == null ||
                response.events == null)
            {
                Debug.LogError(
                    "レスポンス形式が不正です"
                );

                yield break;
            }

            foreach (DisplayEvent displayEvent
                in response.events)
            {
                if (displayEvent.id <= lastEventId)
                {
                    continue;
                }

                // 非同期イベント処理
                Task processTask =
                    ProcessEvent(displayEvent);

                // 処理完了まで待機
                while (!processTask.IsCompleted)
                {
                    yield return null;
                }

                if (processTask.IsFaulted ||
                    processTask.IsCanceled)
                {
                    Debug.LogError(
                        "イベント処理失敗: " +
                        processTask.Exception
                    );

                    // 失敗したイベントは次回再取得
                    yield break;
                }

                // 処理成功後にイベントIDを更新
                lastEventId = displayEvent.id;
            }
        }
    }

    // イベント種別ごとの処理
    async Task ProcessEvent(DisplayEvent displayEvent)
    {
        Creature creature = displayEvent.creatures;
        GenerationAsset asset =
            displayEvent.generation_assets;

        if (creature == null || asset == null)
        {
            throw new Exception(
                "必要な生物・アセット情報が不足しています"
            );
        }

        switch (displayEvent.event_type)
        {
            case "added":

                Debug.Log(
                    "【新規生物取得成功！】" +
                    "\nイベントID: " + displayEvent.id +
                    "\n生物ID: " + displayEvent.creature_id +
                    "\n生物名: " + creature.name +
                    "\n生息環境: " + displayEvent.environment +
                    "\n展示順序: " + displayEvent.display_order +
                    "\nアセット種別: " + asset.asset_type +
                    "\n保存パス: " + asset.storage_path
                );

                await LoadAsset(displayEvent);

                break;

            case "removed":

                Debug.Log(
                    "【展示生物の削除】" +
                    "\n生物ID: " + displayEvent.creature_id +
                    "\n生物名: " + creature.name
                );

                RemoveModel(displayEvent.creature_id);

                break;

            case "asset_updated":

                Debug.Log(
                    "【展示アセットの更新】" +
                    "\n生物名: " + creature.name +
                    "\n旧アセットID: " +
                        displayEvent.previous_asset_id +
                    "\n新アセットID: " +
                        displayEvent.asset_id +
                    "\nアセット種別: " + asset.asset_type +
                    "\n保存パス: " + asset.storage_path
                );

                await LoadAsset(displayEvent);

                break;

            default:

                throw new Exception(
                    "未対応のイベント種別: " +
                    displayEvent.event_type
                );
        }
    }

    // アセット種別ごとの読み込み
    async Task LoadAsset(DisplayEvent displayEvent)
    {
        GenerationAsset asset =
            displayEvent.generation_assets;

        switch (asset.asset_type)
        {
            case "image":

                Debug.Log(
                    "画像アセット取得: " +
                    asset.storage_path
                );

                // 今回は画像の実表示は行わない
                break;

            case "model":
            case "animated_model":

                await LoadGlbModel(displayEvent);

                break;

            default:

                throw new Exception(
                    "未対応のアセット種別: " +
                    asset.asset_type
                );
        }
    }

    // GLBモデルの読み込み
    async Task LoadGlbModel(DisplayEvent displayEvent)
    {
        string creatureId = displayEvent.creature_id;

        GenerationAsset asset =
            displayEvent.generation_assets;

        if (!Guid.TryParse(creatureId, out _))
        {
            throw new Exception("生物IDが不正です");
        }

        string expectedFileName =
            asset.asset_type == "animated_model"
                ? "animated_model.glb"
                : "model.glb";

        string expectedPath =
            creatureId + "/" + expectedFileName;

        if (asset.file_format != "glb" ||
            asset.storage_path != expectedPath)
        {
            throw new Exception(
                "GLBの保存パスまたは形式が不正です"
            );
        }

        // APIから取得した相対パスを絶対パスに変換
        string modelPath = Path.GetFullPath(
            Path.Combine(
                assetRootPath,
                asset.storage_path
            )
        );

        Debug.Log(
            "GLB読み込み開始: " + modelPath
        );

        if (!File.Exists(modelPath))
        {
            throw new Exception(
                "GLBファイルが存在しません: " +
                modelPath
            );
        }

        if (new FileInfo(modelPath).Length != asset.file_size)
        {
            throw new Exception(
                "GLBファイルサイズが一致しません"
            );
        }

        GltfImport gltf = new GltfImport();

        GameObject modelObject = null;

        try
        {
            bool loaded = await gltf.Load(
                new Uri(modelPath).AbsoluteUri
            );

            if (!loaded)
            {
                throw new Exception(
                    "GLB読み込み失敗"
                );
            }

            // モデルの親オブジェクトを生成
            modelObject = new GameObject(
                displayEvent.creatures.name
            );

            modelObject.SetActive(false);

            modelObject.transform.SetParent(
                transform,
                true
            );

            bool instantiated =
                await gltf.InstantiateMainSceneAsync(
                    modelObject.transform
                );

            if (!instantiated)
            {
                throw new Exception(
                    "3Dモデル生成失敗"
                );
            }

            // 環境・カメラ視界・距離・地面接地を考慮したスポーン位置を適用
            ApplySpawnTransform(
                modelObject,
                displayEvent.environment
            );

            // 新モデルの生成成功後に旧モデルを削除
            RemoveModel(creatureId);

            spawnedModels[creatureId] = modelObject;
            loadedModels[creatureId] = gltf;

            modelObject.SetActive(true);

            Debug.Log(
                "【3Dモデル展示成功！！】" +
                "\n生物名: " +
                    displayEvent.creatures.name +
                "\n生物ID: " + creatureId +
                "\n生息環境: " +
                    displayEvent.environment +
                "\nスポーン座標: " +
                    modelObject.transform.position +
                "\n保存パス: " + modelPath
            );
        }
        catch
        {
            if (modelObject != null)
            {
                Destroy(modelObject);
            }

            gltf.Dispose();

            throw;
        }
    }

    // スポーン座標と向きの決定（landはTerrain/Meshへ接地）
    private void ApplySpawnTransform(
        GameObject modelObject,
        string environment)
    {
        Vector3 spawnPos = Vector3.zero;
        Quaternion spawnRot = Quaternion.identity;

        if (spawnPlanner != null &&
            spawnPlanner.TryCalculateSpawnPose(
                environment,
                out Vector3 plannedPos,
                out Quaternion plannedRot))
        {
            spawnPos = plannedPos;
            spawnRot = plannedRot;
        }

        if (IsLandEnvironment(environment))
        {
            spawnPos = SnapToLandGround(spawnPos);
        }

        modelObject.transform.SetPositionAndRotation(
            spawnPos,
            spawnRot
        );
    }

    private bool IsLandEnvironment(string environment)
    {
        if (string.IsNullOrEmpty(environment))
        {
            return true;
        }

        return environment.Trim().ToLowerInvariant() == "land";
    }

    // Terrain / Mesh の地面にRaycastで接地させる
    private Vector3 SnapToLandGround(Vector3 candidatePos)
    {
        Vector3 rayOrigin = new Vector3(
            candidatePos.x,
            candidatePos.y + groundRayStartHeight,
            candidatePos.z
        );

        if (Physics.Raycast(
            rayOrigin,
            Vector3.down,
            out RaycastHit hit,
            groundRayMaxDistance,
            landGroundMask,
            QueryTriggerInteraction.Ignore))
        {
            return new Vector3(
                candidatePos.x,
                hit.point.y + landGroundOffset,
                candidatePos.z
            );
        }

        Debug.LogWarning(
            "Land地面Raycastがヒットしませんでした。候補座標をそのまま使用します: " +
            candidatePos
        );
        return candidatePos;
    }

    // 生成済みモデルの削除
    void RemoveModel(string creatureId)
    {
        if (spawnedModels.TryGetValue(
            creatureId,
            out GameObject model))
        {
            if (model != null)
            {
                model.SetActive(false);
                Destroy(model);
            }

            spawnedModels.Remove(creatureId);
        }

        if (loadedModels.TryGetValue(
            creatureId,
            out GltfImport gltf))
        {
            gltf.Dispose();

            loadedModels.Remove(creatureId);
        }
    }

    // 終了時のリソース解放
    void OnDestroy()
    {
        foreach (GameObject model in spawnedModels.Values)
        {
            if (model != null)
            {
                Destroy(model);
            }
        }

        foreach (GltfImport gltf in loadedModels.Values)
        {
            gltf.Dispose();
        }

        spawnedModels.Clear();
        loadedModels.Clear();
    }
}
using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

public class CreatureApiTest : MonoBehaviour
{
    private string apiUrl =
        "http://127.0.0.1:3000/api/display";

    [Serializable]    public class DisplayResponse
    {
        public string message;
        public DisplayCreature[] creatures;
    }

    [Serializable]
    public class DisplayCreature
    {
        public string creature_id;
        public string environment;
        public long display_order;
        public string created_at;
        public bool is_active;
        public string asset_id;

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

    // Opt-in smoke preview; the normal event/GLB flow is unchanged.
    private Texture2D imagePreview;

    private IEnumerator LoadImagePreview(string assetId)
    {
        string token = Environment.GetEnvironmentVariable("UNITY_ASSET_API_TOKEN");

        if (!Guid.TryParseExact(assetId, "D", out Guid id) ||
            string.IsNullOrWhiteSpace(token))
        {
            Debug.LogError("PNG preview needs an asset ID and UNITY_ASSET_API_TOKEN.", this);
            yield break;
        }

        var uri = new Uri(new Uri(apiUrl), "/api/unity/assets/" + id.ToString("D"));
        if (uri.Scheme != Uri.UriSchemeHttps &&
            !(uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback))
        {
            Debug.LogError("PNG preview requires HTTPS outside loopback.", this);
            yield break;
        }

        using (var request = UnityWebRequestTexture.GetTexture(uri, true))
        {
            request.timeout = 10;
            request.redirectLimit = 0;
            request.SetRequestHeader("Authorization", "Bearer " + token);
            yield return request.SendWebRequest();

            if (request.result != UnityWebRequest.Result.Success)
            {
                Debug.LogError("PNG preview request failed: HTTP " + request.responseCode, this);
                yield break;
            }

            imagePreview = DownloadHandlerTexture.GetContent(request);
            if (imagePreview == null)
            {
                Debug.LogError("PNG preview could not decode the image.", this);
                yield break;
            }

            Debug.Log("Unity PNG preview ready: " + id + " (" +
                imagePreview.width + "x" + imagePreview.height + ")", this);
        }
    }

    private void OnGUI()
    {
        if (imagePreview == null) return;

        float width = Mathf.Min(320f, Screen.width - 24f);
        float height = Mathf.Min(240f, Screen.height - 44f);
        if (width <= 0f || height <= 0f) return;

        GUI.Box(new Rect(12f, 12f, width, height + 24f), "Unity PNG preview");
        GUI.DrawTexture(new Rect(12f, 36f, width, height), imagePreview,
            ScaleMode.ScaleToFit, true);
    }

    private void OnDestroy()
    {
        if (imagePreview != null) Destroy(imagePreview);
    }

    void Start()
    {
        string origin = Environment.GetEnvironmentVariable("UNITY_DISPLAY_API_BASE_URL");
        if (!string.IsNullOrWhiteSpace(origin))
        {
            if (!Uri.TryCreate(origin, UriKind.Absolute, out Uri baseUri) ||
                (baseUri.Scheme != Uri.UriSchemeHttp && baseUri.Scheme != Uri.UriSchemeHttps))
            {
                Debug.LogError("UNITY_DISPLAY_API_BASE_URL must be an HTTP or HTTPS URL.", this);
                return;
            }

            apiUrl = new Uri(baseUri, "/api/display").AbsoluteUri;
        }
        StartCoroutine(GetCreatures());
    }

    IEnumerator GetCreatures()
    {
        using (UnityWebRequest request =
            UnityWebRequest.Get(apiUrl))
        {
            request.timeout = 10;

            yield return request.SendWebRequest();

            if (request.result !=
                UnityWebRequest.Result.Success)
            {
                Debug.LogError(
                    "生物データ取得失敗: " + request.error
                );

                yield break;
            }

            try
            {
                DisplayResponse response =
                    JsonUtility.FromJson<DisplayResponse>(
                        request.downloadHandler.text
                    );

                if (response == null ||
                    response.creatures == null)
                {
                    Debug.LogError("展示データが不正です");
                    yield break;
                }

                Debug.Log(
                    "展示生物取得成功！ 件数: " +
                    response.creatures.Length
                );

                string previewCreatureId =
                    Environment.GetEnvironmentVariable("UNITY_PREVIEW_CREATURE_ID");
                if (!string.IsNullOrWhiteSpace(previewCreatureId))
                {
                    if (!Guid.TryParseExact(previewCreatureId, "D", out Guid targetId))
                    {
                        Debug.LogError("UNITY_PREVIEW_CREATURE_ID must be a creature UUID.", this);
                    }
                    else
                    {
                        DisplayCreature selected = Array.Find(response.creatures, entry =>
                            entry != null && entry.is_active &&
                            entry.generation_assets?.asset_type == "image" &&
                            entry.generation_assets.file_format == "png" &&
                            Guid.TryParse(entry.creature_id, out Guid currentId) &&
                            currentId == targetId);
                        if (selected == null)
                            Debug.LogWarning("PNG preview target is not an active display image.", this);
                        else
                            StartCoroutine(LoadImagePreview(selected.asset_id));
                    }
                }

                foreach (DisplayCreature display
                    in response.creatures)
                {
                    Creature creature = display.creatures;
                    GenerationAsset asset =
                        display.generation_assets;

                    if (creature == null ||
                        asset == null ||
                        creature.parameters == null)
                    {
                        Debug.LogWarning(
                            "必要な生物情報が不足しています"
                        );

                        continue;
                    }

                    Debug.Log(
                        "【展示生物】\n" +
                        "生物ID: " + creature.id + "\n" +
                        "名前: " + creature.name + "\n" +
                        "環境: " + display.environment + "\n" +
                        "展示順序: " + display.display_order + "\n" +
                        "気温: " + creature.parameters.temperature + "\n" +
                        "活動空間: " + creature.parameters.space + "\n" +
                        "明るさ: " + creature.parameters.brightness + "\n" +
                        "餌資源: " + creature.parameters.food + "\n" +
                        "天敵: " + creature.parameters.predators + "\n" +
                        "アセット種別: " + asset.asset_type + "\n" +
                        "ファイル形式: " + asset.file_format + "\n" +
                        "保存パス: " + asset.storage_path + "\n" +
                        "ファイルサイズ: " + asset.file_size + "\n" +
                        "説明: " + creature.description
                    );
                }
            }
            catch (Exception error)
            {
                Debug.LogError(
                    "JSON解析失敗: " + error.Message
                );
            }
        }
    }
}
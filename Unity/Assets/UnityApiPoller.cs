using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;

// --- JSONのデータ構造に合わせたクラス定義 ---
[System.Serializable]
public class CreatureData
{
    public string id;
    public string name;
    public string environment;
    public string imageUrl;
    public string description;
    public CreatureParameters parameters;
}

[System.Serializable]
public class CreatureParameters
{
    public float temperature;
    public float space;
    public float brightness;
    public float food;
    public float predators;
}

// 設定ファイル（config.json）用のクラス
[System.Serializable]
public class ConfigData
{
    public string baseUrl;
}

public class UnityApiPoller : MonoBehaviour
{
    [Header("バックエンドのベースURL（config.jsonがない場合のフォールバック）")]
    public string baseUrl = "http://127.0.0.1:3000";

    [Header("取得する環境（ocean / land / cave など）")]
    public string targetEnvironment = "ocean";

    // 既に生成した生物のIDを重複なく管理するセット
    private HashSet<string> spawnedCreatureIds = new HashSet<string>();

    void Start()
    {
        // 1. config.json からベースURLを読み込む処理
        LoadConfig();

        // 2. 起動時・再起動時に display_state のデータを一括取得して初期生成する
        StartCoroutine(FetchInitialDisplayState());

        // 3. 5秒ごとに display_events（新規登録・更新イベント）のポーリングを開始
        StartCoroutine(PollDisplayEventsRoutine());
    }

    // config.json から ベースURL を読み込む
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
                    baseUrl = config.baseUrl;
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
            Debug.Log("Resources/config.json が見つからないため、デフォルトのベースURLを使用します。");
        }
    }

    // ==========================================
    // ① 起動時・再起動時: display_state から取得
    // ==========================================
    IEnumerator FetchInitialDisplayState()
    {
        string uri = baseUrl + "/api/display?environment=" + targetEnvironment;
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

                ProcessInitialDataList(jsonText);
            }
        }
    }

    // ==========================================
    // ② 5秒ごと: display_events をポーリング
    // ==========================================
    IEnumerator PollDisplayEventsRoutine()
    {
        while (true)
        {
            yield return new WaitForSeconds(5f);

            string uri = baseUrl + "/api/display-events?environment=" + targetEnvironment;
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
                        ProcessEventData(jsonText);
                    }
                }
            }
        }
    }

    // 初期リストデータ（display_state）のパース処理
    void ProcessInitialDataList(string jsonText)
    {
        try
        {
            CreatureData[] creatures = JsonHelper.FromJson<CreatureData>(jsonText);

            if (creatures != null)
            {
                foreach (var creature in creatures)
                {
                    if (creature != null && !string.IsNullOrEmpty(creature.id))
                    {
                        if (!spawnedCreatureIds.Contains(creature.id))
                        {
                            spawnedCreatureIds.Add(creature.id);
                            SpawnCreatureSphere(creature);
                        }
                    }
                }
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError("[JSONパースエラー (InitialState)] " + e.Message + " / 対象JSON: " + jsonText);
        }
    }

    // 新規イベントデータ（display_events）のパース処理
    void ProcessEventData(string jsonText)
    {
        try
        {
            CreatureData creature = JsonUtility.FromJson<CreatureData>(jsonText);

            if (creature != null && !string.IsNullOrEmpty(creature.id))
            {
                if (spawnedCreatureIds.Contains(creature.id))
                {
                    return;
                }

                spawnedCreatureIds.Add(creature.id);
                Debug.Log("[新着イベント検知] 新規生物を生成します: " + creature.name);
                SpawnCreatureSphere(creature);
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError("[JSONパースエラー (Event)] " + e.Message + " / 対象JSON: " + jsonText);
        }
    }

    // 球体オブジェクトを生成してパラメータを反映するメソッド
    void SpawnCreatureSphere(CreatureData creature)
    {
        GameObject sphere = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        
        sphere.transform.position = new Vector3(Random.Range(-5f, 5f), 1f, Random.Range(-5f, 5f));
        sphere.name = "Creature_" + creature.name + "_" + creature.id;

        Renderer renderer = sphere.GetComponent<Renderer>();
        if (renderer != null)
        {
            if (creature.environment == "ocean") renderer.material.color = Color.blue;
            else if (creature.environment == "cave") renderer.material.color = Color.gray;
            else if (creature.environment == "land") renderer.material.color = Color.yellow;
        }

        Debug.Log("球体オブジェクトを生成しました: " + sphere.name);
    }
}

// Unity標準の JsonUtility で配列（JSON Array）をパースするためのヘルパー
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
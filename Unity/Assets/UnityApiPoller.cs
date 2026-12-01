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
    public string apiUrl;
}

// バックエンドから返される可能性のあるエラー通知用クラス（必要に応じて拡張してください）
[System.Serializable]
public class ErrorResponse
{
    public string error;
    public string message;
}

public class UnityApiPoller : MonoBehaviour
{
    [Header("デフォルトのバックエンドURL（config.jsonがない場合のフォールバック）")]
    public string apiUrl = "http://127.0.0.1:3000/api/display?environment=ocean";
    
    // 既に生成した生物のIDを重複なく管理するセット
    private HashSet<string> spawnedCreatureIds = new HashSet<string>();

    void Start()
    {
        // 1. config.json からURLを読み込む処理
        LoadConfig();

        // 2. 5秒ごとのポーリング処理を開始
        StartCoroutine(PollBackendRoutine());
    }

    // config.json から URL を読み込む
    void LoadConfig()
    {
        TextAsset jsonFile = Resources.Load<TextAsset>("config");
        if (jsonFile != null)
        {
            try
            {
                ConfigData config = JsonUtility.FromJson<ConfigData>(jsonFile.text);
                if (!string.IsNullOrEmpty(config.apiUrl))
                {
                    apiUrl = config.apiUrl;
                    Debug.Log("config.json からURLを読み込みました: " + apiUrl);
                }
            }
            catch (System.Exception e)
            {
                Debug.LogWarning("config.json のパースに失敗しました: " + e.Message);
            }
        }
        else
        {
            Debug.Log("Resources/config.json が見つからないため、デフォルトのURLを使用します。");
        }
    }

    IEnumerator PollBackendRoutine()
    {
        while (true)
        {
            // バックエンドデータ取得のコルーチンを直接呼び出して待機する
            yield return StartCoroutine(GetRequest(apiUrl));

            // 5秒ごとに繰り返し
            yield return new WaitForSeconds(5f);
        }
    }

    IEnumerator GetRequest(string uri)
    {
        using (UnityWebRequest webRequest = UnityWebRequest.Get(uri))
        {
            yield return webRequest.SendWebRequest();

            // 1. 【バックエンドとの接続エラー】（ネットワーク切断、URL間違い、サーバー停止など）
            if (webRequest.result == UnityWebRequest.Result.ConnectionError || 
                webRequest.result == UnityWebRequest.Result.ProtocolError)
            {
                Debug.LogError($"[通信エラー] バックエンドサーバーへの接続に失敗しました (URL: {uri})。エラー内容: {webRequest.error}");
            }
            else
            {
                string jsonText = webRequest.downloadHandler.text;

                // 2. 【Supabaseとの接続エラー / サーバー内部エラーの検知】
                // バックエンド側がSupabase接続失敗時に {"error": "..."} などを返す想定のチェック
                if (IsSupabaseConnectionError(jsonText))
                {
                    Debug.LogError($"[Supabase接続エラー] バックエンド経由でのSupabaseへの接続に失敗しました。レスポンス: {jsonText}");
                    yield break;
                }

                // 3. 【Supabaseから中身が取れなかった場合】（データが空、またはIDが空の場合）
                if (string.IsNullOrEmpty(jsonText) || jsonText == "{}" || jsonText == "[]")
                {
                    Debug.LogWarning("[データ取得警告] Supabaseから有効な中身（データ）が取得できませんでした（レスポンスが空です）。");
                    yield break;
                }

                Debug.Log("【バックエンドからのデータ】: " + jsonText);

                // 受信したJSONデータをパースしてオブジェクトを生成する処理
                ProcessReceivedData(jsonText);
            }
        }
    }

    // バックエンドのレスポンスにSupabase接続エラーの兆候がないか判定するヘルパーメソッド
    bool IsSupabaseConnectionError(string jsonText)
    {
        try
        {
            // エラーメッセージ用のJSON構造と一致するか簡易チェック
            if (jsonText.Contains("supabase") && (jsonText.Contains("error") || jsonText.Contains("fail") || jsonText.Contains("connection")))
            {
                return true;
            }
        }
        catch
        {
            // パース失敗時は通常のJSONとして処理を続行させるため無視
        }
        return false;
    }

    // JSONデータの変換と重複チェック・オブジェクト生成
    void ProcessReceivedData(string jsonText)
    {
        try
        {
            // 単体オブジェクトとしてパース
            CreatureData creature = JsonUtility.FromJson<CreatureData>(jsonText);

            if (creature != null)
            {
                // データの中身（IDや名前）が空っぽの場合のチェック
                if (string.IsNullOrEmpty(creature.id))
                {
                    Debug.LogWarning("[データ解析警告] 受信したJSONの構造に問題があるか、Supabase上のレコードのIDが空です。");
                    return;
                }

                // すでに生成済みのIDかチェック
                if (spawnedCreatureIds.Contains(creature.id))
                {
                    Debug.Log($"生物ID: {creature.id} ({creature.name}) は既に生成済みのためスキップします。");
                    return;
                }

                // 新規IDなので記録する
                spawnedCreatureIds.Add(creature.id);

                // コンソールに詳細を表示
                Debug.Log($"[新種発見] 名前: {creature.name} / 環境: {creature.environment} / 説明: {creature.description}");

                // 球体オブジェクトを生成
                SpawnCreatureSphere(creature);
            }
        }
        catch (System.Exception e)
        {
            Debug.LogError($"[JSONパースエラー] 受信したデータの形式が不正です（マッピング失敗）: {e.Message} / 対象JSON: {jsonText}");
        }
    }

    // 球体オブジェクトを生成してパラメータを反映するメソッド
    void SpawnCreatureSphere(CreatureData creature)
    {
        GameObject sphere = GameObject.CreatePrimitive(PrimitiveType.Sphere);
        
        sphere.transform.position = new Vector3(Random.Range(-5f, 5f), 1f, Random.Range(-5f, 5f));
        sphere.name = $"Creature_{creature.name}_{creature.id}";

        Renderer renderer = sphere.GetComponent<Renderer>();
        if (renderer != null)
        {
            if (creature.environment == "ocean") renderer.material.color = Color.blue;
            else if (creature.environment == "cave") renderer.material.color = Color.gray;
            else if (creature.environment == "land") renderer.material.color = Color.yellow;
        }

        Debug.Log($"球体オブジェクトを生成しました: {sphere.name}");
    }
}
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

public class CreatureApiTest : MonoBehaviour
{
    private string apiUrl =
        "http://127.0.0.1:3000/api/display?environment=ocean";

    void Start()
    {
        StartCoroutine(GetCreatures());
    }

    IEnumerator GetCreatures()
    {
        using (UnityWebRequest request = UnityWebRequest.Get(apiUrl))
        {
            yield return request.SendWebRequest();

            if (request.result == UnityWebRequest.Result.Success)
            {
                Debug.Log("生物データ取得成功！");
                Debug.Log(request.downloadHandler.text);
            }
            else
            {
                Debug.LogError(
                    "生物データ取得失敗: " + request.error
                );
            }
        }
    }
}
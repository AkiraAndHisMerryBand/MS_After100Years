using UnityEngine;

public class CreatureSpawnArea : MonoBehaviour
{
    [System.Serializable]
    public class AreaSetting
    {
        public string environment;      // "land" / "cave" / "ocean"
        public Camera targetCamera;     // Main Camera / Cave Camera / Sea Camera
        public float minDistance = 5f;  // カメラからの最小距離(m)
        public float maxDistance = 20f; // カメラからの最大距離(m)
        [Range(0f, 0.5f)]
        public float viewportMargin = 0.1f; // 画面端を避ける余白
        public LayerMask groundMask = ~0;   // 地面・岩として扱うレイヤー
        public float heightOffset = 0f;     // 地面からの浮かせ量
    }

    [SerializeField] private Terrain landTerrain;     // landで使うTerrain
    [SerializeField] private float oceanSurfaceY = 0f; // 海面のY座標
    [SerializeField] private float oceanMinDepth = 1f;
    [SerializeField] private float oceanMaxDepth = 5f;
    [SerializeField] private AreaSetting[] areas;

    public Vector3 GetSpawnPosition(string environment)
    {
        AreaSetting area = FindArea(environment);

        if (area == null || area.targetCamera == null)
        {
            Debug.LogWarning("スポーン設定がありません: " + environment);
            return Vector3.zero;
        }

        // 画面内のランダムな点 → レイ → ランダム距離
        float m = area.viewportMargin;
        Vector3 viewportPoint = new Vector3(
            Random.Range(m, 1f - m),
            Random.Range(m, 1f - m),
            0f
        );

        Ray ray = area.targetCamera.ViewportPointToRay(viewportPoint);
        float distance = Random.Range(area.minDistance, area.maxDistance);
        Vector3 point = ray.GetPoint(distance);

        switch (environment)
        {
            case "land":
                return PlaceOnTerrain(point, area);

            case "cave":
                return PlaceOnGround(point, area);

            case "ocean":
                return PlaceInWater(point);

            default:
                return point;
        }
    }

    // Terrainの地面の上に配置
    private Vector3 PlaceOnTerrain(Vector3 point, AreaSetting area)
    {
        if (landTerrain == null)
        {
            return point;
        }

        float y = landTerrain.SampleHeight(point)
                  + landTerrain.transform.position.y;

        return new Vector3(point.x, y + area.heightOffset, point.z);
    }

    // 上から下にレイを飛ばして床に配置（洞窟向け）
    private Vector3 PlaceOnGround(Vector3 point, AreaSetting area)
    {
        Vector3 origin = point + Vector3.up * 10f;

        if (Physics.Raycast(
            origin, Vector3.down, out RaycastHit hit,
            50f, area.groundMask))
        {
            return hit.point + Vector3.up * area.heightOffset;
        }

        return point;
    }

    // 水面より下に配置（海向け）
    private Vector3 PlaceInWater(Vector3 point)
    {
        float depth = Random.Range(oceanMinDepth, oceanMaxDepth);
        return new Vector3(point.x, oceanSurfaceY - depth, point.z);
    }

    private AreaSetting FindArea(string environment)
    {
        foreach (AreaSetting area in areas)
        {
            if (area.environment == environment)
            {
                return area;
            }
        }

        return null;
    }
}
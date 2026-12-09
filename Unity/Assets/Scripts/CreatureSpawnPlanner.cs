using UnityEngine;
using System;
using UnityEngine;

public class CreatureSpawnPlanner : MonoBehaviour
{
    [Serializable]
    public class EnvironmentSpawnConfig
    {
        public string environmentName; // "land", "ocean", "cave"
        public Camera targetCamera;

        [Min(0.1f)]
        public float minDistance = 5f;

        [Min(0.5f)]
        public float maxDistance = 20f;

        [Range(0.05f, 0.45f)]
        public float viewportMargin = 0.15f;

        public float verticalOffset = 0f;
        public bool snapToGround = false;
        public LayerMask groundMask = ~0;
        public LayerMask obstacleMask = 0;
        public float clearanceRadius = 0.5f;
    }

    [SerializeField]
    private EnvironmentSpawnConfig landConfig = new EnvironmentSpawnConfig
    {
        environmentName = "land",
        minDistance = 6f,
        maxDistance = 22f,
        snapToGround = true
    };

    [SerializeField]
    private EnvironmentSpawnConfig caveConfig = new EnvironmentSpawnConfig
    {
        environmentName = "cave",
        minDistance = 3f,
        maxDistance = 12f,
        snapToGround = false
    };

    [SerializeField]
    private EnvironmentSpawnConfig oceanConfig = new EnvironmentSpawnConfig
    {
        environmentName = "ocean",
        minDistance = 4f,
        maxDistance = 18f,
        snapToGround = false
    };

    [SerializeField]
    private int maxAttempts = 20;

    public bool TryCalculateSpawnPose(
        string environment,
        out Vector3 position,
        out Quaternion rotation)
    {
        EnvironmentSpawnConfig config = GetConfig(environment);
        Camera cam = config?.targetCamera;

        if (config == null || cam == null)
        {
            position = transform.position;
            rotation = Quaternion.identity;
            return false;
        }

        float minDist = Mathf.Max(cam.nearClipPlane + 0.5f, config.minDistance);
        float maxDist = Mathf.Max(minDist + 0.5f, config.maxDistance);

        for (int i = 0; i < maxAttempts; i++)
        {
            float u = UnityEngine.Random.Range(config.viewportMargin, 1f - config.viewportMargin);
            float v = UnityEngine.Random.Range(config.viewportMargin, 1f - config.viewportMargin);
            float dist = UnityEngine.Random.Range(minDist, maxDist);

            Vector3 candidate = cam.ViewportToWorldPoint(new Vector3(u, v, dist));
            candidate.y += config.verticalOffset;

            if (config.snapToGround)
            {
                Vector3 rayOrigin = candidate + Vector3.up * 30f;
                if (Physics.Raycast(rayOrigin, Vector3.down, out RaycastHit hit, 80f, config.groundMask))
                {
                    candidate = hit.point + Vector3.up * config.verticalOffset;
                }
            }

            if (config.obstacleMask.value != 0 &&
                Physics.CheckSphere(candidate, config.clearanceRadius, config.obstacleMask, QueryTriggerInteraction.Ignore))
            {
                continue;
            }

            Vector3 lookDir = cam.transform.position - candidate;
            lookDir.y = 0f;
            rotation = lookDir.sqrMagnitude > 0.001f
                ? Quaternion.LookRotation(lookDir.normalized)
                : Quaternion.identity;

            position = candidate;
            return true;
        }

        // フォールバック：カメラ正面の中間距離
        float fallbackDist = (minDist + maxDist) * 0.5f;
        position = cam.transform.position + cam.transform.forward * fallbackDist;
        position.y += config.verticalOffset;
        rotation = Quaternion.LookRotation(-cam.transform.forward);
        return true;
    }

    private EnvironmentSpawnConfig GetConfig(string environment)
    {
        if (string.IsNullOrEmpty(environment)) return landConfig;

        switch (environment.Trim().ToLowerInvariant())
        {
            case "ocean":
            case "sea":
                return oceanConfig;
            case "cave":
                return caveConfig;
            case "land":
            default:
                return landConfig;
        }
    }
}
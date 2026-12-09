using System;
using System.IO;
using UnityEngine;
using GLTFast;

public class GlbLoadTest : MonoBehaviour
{
    private GltfImport gltf;

    [SerializeField]
    private string modelPath =
        "C:/creature-assets/1eacc0c6-1f77-43ac-9b68-84e0cb5aa592/model.glb";

    [Header("スポーン位置指定（テスト用）")]
    [SerializeField]
    private CreatureSpawnPlanner spawnPlanner;

    [SerializeField]
    private string testEnvironment = "land"; // "land", "cave", "ocean"

    [Header("Land 地面接地設定（Terrain / Mesh）")]
    [SerializeField]
    private LayerMask landGroundMask = ~0;

    [SerializeField]
    private float groundRayStartHeight = 50f;

    [SerializeField]
    private float groundRayMaxDistance = 120f;

    [SerializeField]
    private float landGroundOffset = 0f;

    async void Start()
    {
        try
        {
            if (!File.Exists(modelPath))
            {
                Debug.LogError("GLBファイルが存在しません");
                return;
            }

            Debug.Log("GLB読み込み開始: " + modelPath);

            gltf = new GltfImport();

            bool loaded = await gltf.Load(
                new Uri(modelPath).AbsoluteUri
            );

            if (!loaded)
            {
                Debug.LogError("GLB読み込み失敗");
                return;
            }

            Debug.Log("GLB読み込み成功");

            bool instantiated =
                await gltf.InstantiateMainSceneAsync(transform);

            if (!instantiated)
            {
                Debug.LogError("3Dモデル生成失敗");
                return;
            }

            ApplySpawnPose();

            Debug.Log("3Dモデル生成成功！ 座標: " + transform.position);
        }
        catch (Exception e)
        {
            Debug.LogError(e);
        }
    }

    private void ApplySpawnPose()
    {
        Vector3 spawnPos = transform.position;
        Quaternion spawnRot = transform.rotation;

        if (spawnPlanner != null &&
            spawnPlanner.TryCalculateSpawnPose(
                testEnvironment,
                out Vector3 plannedPos,
                out Quaternion plannedRot))
        {
            spawnPos = plannedPos;
            spawnRot = plannedRot;
        }

        if (IsLandEnvironment(testEnvironment))
        {
            spawnPos = SnapToLandGround(spawnPos);
        }

        transform.SetPositionAndRotation(spawnPos, spawnRot);
    }

    private bool IsLandEnvironment(string environment)
    {
        if (string.IsNullOrEmpty(environment))
        {
            return true;
        }

        return environment.Trim().ToLowerInvariant() == "land";
    }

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
}
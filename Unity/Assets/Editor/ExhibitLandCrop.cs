using System;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

// Bakes a separate exhibition tile; never edits the source TerrainData.
public static class ExhibitLandCrop
{
    [MenuItem("Tools/Exhibition/Crop Land Around Main Camera")]
    public static void Crop()
    {
        if (EditorApplication.isPlayingOrWillChangePlaymode)
            throw new InvalidOperationException("Exit Play mode before cropping.");
        Scene scene = SceneManager.GetActiveScene();
        if (scene.name != "MainScenes")
            throw new InvalidOperationException("Open MainScenes before cropping.");

        Terrain terrain = null;
        Camera camera = null;
        foreach (GameObject root in scene.GetRootGameObjects())
        foreach (Transform node in root.GetComponentsInChildren<Transform>(true))
        {
            if (node.name == "Terrain") terrain = node.GetComponent<Terrain>();
            if (node.name == "Main Camera") camera = node.GetComponent<Camera>();
        }
        TerrainCollider collider = terrain != null ? terrain.GetComponent<TerrainCollider>() : null;
        if (terrain == null || camera == null || collider == null || terrain.terrainData == null ||
            collider.terrainData != terrain.terrainData)
            throw new InvalidOperationException("Expected the MainScenes Terrain, its matching collider and Main Camera.");
        TerrainData src = terrain.terrainData;
        if (AssetDatabase.GetAssetPath(src) != "Assets/New Terrain 1.asset")
            throw new InvalidOperationException("This terrain has already been cropped or is not the original source.");
        if (terrain.transform.localScale != Vector3.one || terrain.transform.rotation != Quaternion.identity)
            throw new InvalidOperationException("Expected an unscaled, unrotated terrain.");

        Vector3 origin = terrain.transform.position;
        Vector3 center = camera.transform.position - origin;
        Vector3 old = src.size;
        float x0 = Mathf.Max(0, center.x - 28);
        float z0 = Mathf.Max(0, center.z - 12);
        float x1 = Mathf.Min(old.x, center.x + 28);
        float z1 = Mathf.Min(old.z, center.z + 46);
        float width = x1 - x0, depth = z1 - z0;
        if (width < 30 || depth < 30)
            throw new InvalidOperationException("The proposed cut does not cover the exhibition stage.");
        const int heightRes = 257, alphaRes = 256;

        var dst = new TerrainData
        {
            name = "Exhibition Land Terrain",
            heightmapResolution = heightRes,
            alphamapResolution = alphaRes,
            baseMapResolution = 256,
            size = new Vector3(width, old.y, depth),
            terrainLayers = src.terrainLayers,
            treePrototypes = src.treePrototypes,
            detailPrototypes = src.detailPrototypes
        };

        var heights = new float[heightRes, heightRes];
        for (int z = 0; z < heightRes; z++)
        for (int x = 0; x < heightRes; x++)
            heights[z, x] = src.GetInterpolatedHeight(
                (x0 + width * x / (heightRes - 1)) / old.x,
                (z0 + depth * z / (heightRes - 1)) / old.z) / old.y;
        dst.SetHeights(0, 0, heights);

        Vector2Int ix = SourceRange(x0, width, old.x, src.alphamapWidth);
        Vector2Int iz = SourceRange(z0, depth, old.z, src.alphamapHeight);
        int layers = src.alphamapLayers;
        if (layers > 0)
        {
            var a = src.GetAlphamaps(ix.x, iz.x, ix.y - ix.x + 1, iz.y - iz.x + 1);
            var b = new float[alphaRes, alphaRes, layers];
            for (int z = 0; z < alphaRes; z++)
            for (int x = 0; x < alphaRes; x++)
            {
                int sx = SourceCell(x, alphaRes, x0, width, old.x, src.alphamapWidth) - ix.x;
                int sz = SourceCell(z, alphaRes, z0, depth, old.z, src.alphamapHeight) - iz.x;
                for (int l = 0; l < layers; l++) b[z, x, l] = a[sz, sx, l];
            }
            dst.SetAlphamaps(0, 0, b);
        }

        int hr = dst.holesResolution;
        if (src.holesResolution > 0)
        {
            int sh = src.holesResolution;
            ix = SourceRange(x0, width, old.x, sh);
            iz = SourceRange(z0, depth, old.z, sh);
            var source = src.GetHoles(ix.x, iz.x, ix.y - ix.x + 1, iz.y - iz.x + 1);
            var holes = new bool[hr, hr];
            for (int z = 0; z < hr; z++)
            for (int x = 0; x < hr; x++)
                holes[z, x] = source[SourceCell(z, hr, z0, depth, old.z, sh) - iz.x,
                                     SourceCell(x, hr, x0, width, old.x, sh) - ix.x];
            dst.SetHoles(0, 0, holes);
        }

        var trees = new System.Collections.Generic.List<TreeInstance>();
        foreach (TreeInstance instance in src.treeInstances)
        {
            Vector3 position = instance.position;
            float x = position.x * old.x, z = position.z * old.z;
            if (x < x0 || x > x1 || z < z0 || z > z1) continue;
            var tree = instance;
            tree.position = new Vector3((x - x0) / width, position.y, (z - z0) / depth);
            trees.Add(tree);
        }
        dst.SetTreeInstances(trees.ToArray(), false);
        if (src.detailWidth > 0 && src.detailHeight > 0 && src.detailPrototypes.Length > 0)
        {
            int d = Mathf.Clamp(Mathf.CeilToInt(Mathf.Max(width / old.x * src.detailWidth,
                                                       depth / old.z * src.detailHeight) / 8f) * 8, 8, 128);
            dst.SetDetailResolution(d, 8);
            ix = SourceRange(x0, width, old.x, src.detailWidth);
            iz = SourceRange(z0, depth, old.z, src.detailHeight);
            for (int l = 0; l < src.detailPrototypes.Length; l++)
            {
                var a = src.GetDetailLayer(ix.x, iz.x, ix.y - ix.x + 1, iz.y - iz.x + 1, l);
                var b = new int[d, d];
                for (int z = 0; z < d; z++)
                for (int x = 0; x < d; x++)
                    b[z, x] = a[SourceCell(z, d, z0, depth, old.z, src.detailHeight) - iz.x,
                                SourceCell(x, d, x0, width, old.x, src.detailWidth) - ix.x];
                dst.SetDetailLayer(0, 0, l, b);
            }
        }

        string asset = AssetDatabase.GenerateUniqueAssetPath("Assets/Scenes/Exhibition Land Terrain.asset");
        AssetDatabase.CreateAsset(dst, asset);
        Undo.RecordObjects(new UnityEngine.Object[] { terrain, collider, terrain.transform }, "Crop exhibition land");
        terrain.terrainData = dst;
        collider.terrainData = dst;
        terrain.transform.position = origin + new Vector3(x0, 0, z0);
        terrain.Flush();
        EditorSceneManager.MarkSceneDirty(scene);
        AssetDatabase.SaveAssets();
        Debug.Log($"Exhibition land: {width:F1} x {depth:F1} m; {trees.Count} trees. Original terrain unchanged. Review and save MainScenes.", terrain);
    }

    private static int Cell(float v, float size, int count) =>
        Mathf.Clamp(Mathf.FloorToInt(v / size * count), 0, count - 1);

    private static int SourceCell(int i, int count, float start, float length, float size, int sourceCount) =>
        Cell(start + length * (i + .5f) / count, size, sourceCount);

    private static Vector2Int SourceRange(float start, float length, float size, int count) =>
        new Vector2Int(Cell(start, size, count), Cell(start + length, size, count));
}

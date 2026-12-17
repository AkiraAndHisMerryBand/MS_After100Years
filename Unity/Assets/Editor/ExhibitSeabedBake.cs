using UnityEditor;
using UnityEngine;

internal static class ExhibitSeabedBake
{
    private const string MeshPath = "Assets/Scenes/ExhibitSeabed.asset";

    private static float Window(float center, float width, float value)
    {
        float t = (value - center) / width;
        return Mathf.Exp(-t * t);
    }

    internal static float Height(float x, float z)
    {
        float center = 1.35f * Mathf.Sin(z * .15f) + .5f * Mathf.Sin(z * .38f);
        float side = x - center;
        float left = 4.4f * Window(-13f, 6.8f, side) * (.54f + .46f * Window(14f, 23f, z));
        float right = 5.5f * Window(18f, 8.7f, side) * (.58f + .42f * Window(23f, 20f, z));
        float ledge = 1.9f * Window(23f, 10f, z) * Window(-20f, 15f, side);
        float bed = -.045f * z + .4f * Mathf.PerlinNoise(x * .39f + 41f, z * .36f + 51f)
            + .5f * Mathf.Sin(.56f * x + .37f * z) * Mathf.Sin(.14f * z + 1.2f) + left + right + ledge;
        float outside = Mathf.SmoothStep(0, 1, Mathf.Max(
            Mathf.InverseLerp(28, 54, Mathf.Abs(x)), Mathf.InverseLerp(42, 84, z)));
        // Raise only the banks; keep the meandering swim channel at its existing depth.
        float shoulder = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(6f, 11f, Mathf.Abs(side)));
        float reach = Mathf.SmoothStep(0, 1, Mathf.InverseLerp(2f, 9f, z))
                    * (1f - Mathf.SmoothStep(0, 1, Mathf.InverseLerp(29f, 51f, z)));
        float walls = 1.85f * Window(-13f, 7f, side) + 1.4f * Window(16f, 8f, side);
        return bed - 13f * outside + shoulder * reach * walls;
    }

    [MenuItem("Tools/Exhibition/Rebake Sea Floor and Light Shafts")]
    internal static void Bake()
    {
        const int w = 73, d = 67;
        var mesh = new Mesh {name = "Exhibit Seabed"};
        var vertices = new Vector3[w * d];
        var uvs = new Vector2[vertices.Length];
        var triangles = new int[(w - 1) * (d - 1) * 6];
        int next = 0;
        for (int j = 0; j < d; j++)
        {
            float z = -12f + j * 1.5f;
            for (int i = 0; i < w; i++)
            {
                float x = -54f + i * 1.5f;
                int a = j * w + i;
                vertices[a] = new Vector3(x, Height(x, z), z);
                uvs[a] = new Vector2(x, z) / 5.8f;
                if (i == w - 1 || j == d - 1) continue;
                int b = a + 1, c = a + w, e = c + 1;
                if ((i + j) % 2 == 0)
                {
                    triangles[next++] = a; triangles[next++] = c; triangles[next++] = b;
                    triangles[next++] = b; triangles[next++] = c; triangles[next++] = e;
                }
                else
                {
                    triangles[next++] = a; triangles[next++] = c; triangles[next++] = e;
                    triangles[next++] = a; triangles[next++] = e; triangles[next++] = b;
                }
            }
        }
        mesh.vertices = vertices;
        mesh.uv = uvs;
        mesh.triangles = triangles;
        mesh.RecalculateNormals();
        mesh.RecalculateTangents();
        mesh.RecalculateBounds();
        var existing = AssetDatabase.LoadAssetAtPath<Mesh>(MeshPath);
        if (existing == null)
            AssetDatabase.CreateAsset(mesh, MeshPath);
        else
        {
            EditorUtility.CopySerialized(mesh, existing);
            EditorUtility.SetDirty(existing);
            UnityEngine.Object.DestroyImmediate(mesh);
        }
        BakeSunshafts();
        AssetDatabase.SaveAssets();
        Debug.Log("SEABED_BAKED " + vertices.Length + " verts, " + (next / 3) + " triangles");
    }

    private static void BakeSunshafts()
    {
        const string path = "Assets/Scenes/ExhibitSeaSunshafts.asset";
        // Coordinates are relative to Sea Floor. The tops sit just under the existing Sea Plane.
        var tops = new[] { new Vector3(-14.0f, 14.82f, 37f), new Vector3(-8.0f, 14.80f, 39f), new Vector3(-2.5f, 14.78f, 40f) };
        var ends = new[] { new Vector3(-8.0f, 3.65f, 29f), new Vector3(-2.4f, 2.9f, 31f), new Vector3(3.2f, 3.1f, 32f) };
        var topWidths = new[] { .58f, .45f, .35f };
        var endWidths = new[] { 2.65f, 2.1f, 1.65f };
        var strengths = new[] { 1f, .77f, .56f };
        var vertices = new Vector3[12];
        var uv = new Vector2[12];
        var colors = new Color[12];
        var indices = new int[18];
        for (int i = 0; i < tops.Length; i++)
        {
            int o = i * 4, t = i * 6;
            vertices[o] = tops[i] - Vector3.right * topWidths[i];
            vertices[o + 1] = tops[i] + Vector3.right * topWidths[i];
            vertices[o + 2] = ends[i] - Vector3.right * endWidths[i];
            vertices[o + 3] = ends[i] + Vector3.right * endWidths[i];
            uv[o] = new Vector2(0, 0);
            uv[o + 1] = new Vector2(1, 0);
            uv[o + 2] = new Vector2(0, 1);
            uv[o + 3] = new Vector2(1, 1);
            for (int k = 0; k < 4; k++) colors[o + k] = new Color(1, 1, 1, strengths[i]);
            indices[t] = o; indices[t + 1] = o + 2; indices[t + 2] = o + 1;
            indices[t + 3] = o + 1; indices[t + 4] = o + 2; indices[t + 5] = o + 3;
        }
        var mesh = new Mesh { name = "Exhibit Sea Sunshafts", vertices = vertices, uv = uv, colors = colors, triangles = indices };
        mesh.RecalculateBounds();
        var existing = AssetDatabase.LoadAssetAtPath<Mesh>(path);
        if (existing == null) AssetDatabase.CreateAsset(mesh, path);
        else
        {
            EditorUtility.CopySerialized(mesh, existing);
            EditorUtility.SetDirty(existing);
            UnityEngine.Object.DestroyImmediate(mesh);
        }
        Debug.Log("SUNSHAFTS_BAKED " + vertices.Length + " vertices");
    }
}

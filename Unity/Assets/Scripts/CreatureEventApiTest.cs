using System;
using System.Collections;
using System.Collections.Generic;
using System.Threading.Tasks;
using GLTFast;
using GLTFast.Loading;
using UnityEngine;
using UnityEngine.Networking;

// Keep the original component/GUID so existing scene spawn settings are preserved.
public class CreatureEventApiTest : MonoBehaviour
{
    private const float PollSeconds = 5f;
    private const string DisplayPath = "/api/display";
    private const int MaxConcurrentLoads = 3;

    [SerializeField] private CreatureSpawnPlanner spawnPlanner;

    private Uri origin;
    private string token;
    private int epoch;
    private bool snapshotUnavailable;
    private bool configured;
    private bool snapshotInFlight;
    private float nextPollAt;
    private Dictionary<string, DisplayCreature> desired = new Dictionary<string, DisplayCreature>();
    private readonly Dictionary<string, View> visible = new Dictionary<string, View>();
    private readonly HashSet<string> pending = new HashSet<string>();
    private readonly Dictionary<string, Retry> retries = new Dictionary<string, Retry>();

    [Serializable] private class Snapshot { public DisplayCreature[] creatures; }
    [Serializable] private class DisplayCreature
    {
        public string creature_id;
        public string environment;
        public string asset_id;
        public bool is_active;
        public Asset generation_assets;

        public string Version => asset_id + ":" + environment;
    }
    [Serializable] private class Asset
    {
        public string asset_type;
        public string file_format;
        public long file_size;
        public bool IsPng => asset_type == "image" && file_format == "png";
        public bool IsGlb => (asset_type == "model" || asset_type == "animated_model") && file_format == "glb";
    }

    private class View
    {
        public GameObject Object;
        public string Version;
        public string Environment;
        public bool Fallback;
        public Texture2D Texture;
        public Sprite Sprite;
        public GltfImport Gltf;
    }
    private class Retry { public string Version; public int Count; public float Next; }

    // Uploaded GLBs must be self-contained. Never let an asset initiate its own requests.
    private sealed class EmbeddedOnly : IDownloadProvider
    {
        public Task<IDownload> Request(Uri url) =>
            Task.FromException<IDownload>(new InvalidOperationException("GLB external resource is not allowed"));
        public Task<ITextureDownload> RequestTexture(Uri url, bool nonReadable) =>
            Task.FromException<ITextureDownload>(new InvalidOperationException("GLB external texture is not allowed"));
    }

    private void OnEnable()
    {
        configured = false;
        string url = Environment.GetEnvironmentVariable("UNITY_DISPLAY_API_BASE_URL");
        if (string.IsNullOrWhiteSpace(url)) url = "http://127.0.0.1:3000";
        token = Environment.GetEnvironmentVariable("UNITY_ASSET_API_TOKEN");
        if (string.IsNullOrWhiteSpace(token))
        {
            Debug.LogWarning("Unity display: UNITY_ASSET_API_TOKEN is missing in the Unity process. Use the display launcher or restart Unity from a configured environment.", this);
        }

        bool validOrigin = Uri.TryCreate(url, UriKind.Absolute, out origin) &&
            !string.IsNullOrWhiteSpace(origin.Host) &&
            (origin.Scheme == Uri.UriSchemeHttps || (origin.Scheme == Uri.UriSchemeHttp && origin.IsLoopback)) &&
            string.IsNullOrEmpty(origin.UserInfo);
        if (origin != null && !string.IsNullOrEmpty(origin.Host) &&
            (origin.Scheme == Uri.UriSchemeHttp || origin.Scheme == Uri.UriSchemeHttps))
        {
            var endpoint = new Uri(origin, DisplayPath);
            // Log only scheme, host, port, and the fixed route. Never log credentials.
            string safeUrl = endpoint.GetComponents(UriComponents.SchemeAndServer, UriFormat.UriEscaped) + DisplayPath;
            string state = validOrigin && !string.IsNullOrWhiteSpace(token) ? "ready" : "blocked by configuration";
            Debug.Log($"Unity display: API URL = {safeUrl} ({state})", this);
        }
        else
        {
            Debug.LogWarning("Unity display: API URL could not be formed from UNITY_DISPLAY_API_BASE_URL.", this);
        }
        if (!validOrigin)
        {
            Debug.LogWarning("Unity display: UNITY_DISPLAY_API_BASE_URL is invalid. Use loopback HTTP on this PC or an HTTPS origin.", this);
        }
        if (!validOrigin || string.IsNullOrWhiteSpace(token)) return;
        // The exhibition keeps syncing even when the window loses focus.
        Application.runInBackground = true;
        configured = true;
        nextPollAt = 0f;
        Update();
    }

    private void Update()
    {
        if (!configured || snapshotInFlight || Time.realtimeSinceStartup < nextPollAt) return;
        nextPollAt = Time.realtimeSinceStartup + PollSeconds;
        snapshotInFlight = true;
        StartCoroutine(FetchSnapshot());
    }

    private IEnumerator FetchSnapshot()
    {
        try
        {
            using (var request = UnityWebRequest.Get(new Uri(origin, DisplayPath)))
            {
                request.timeout = 5;
                request.redirectLimit = 0;
                yield return request.SendWebRequest();
                ApplyResponse(request);
            }
        }
        finally { snapshotInFlight = false; }
    }

    private void ApplyResponse(UnityWebRequest request)
    {
        if (request.result != UnityWebRequest.Result.Success)
        {
            MarkSnapshotUnavailable("HTTP " + request.responseCode);
            return;
        }

        Snapshot response;
        try { response = JsonUtility.FromJson<Snapshot>(request.downloadHandler.text); }
        catch (Exception)
        {
            MarkSnapshotUnavailable("invalid JSON");
            return;
        }
        var rows = response?.creatures;
        if (rows == null)
        {
            MarkSnapshotUnavailable("missing display list");
            return;
        }
        var next = new Dictionary<string, DisplayCreature>();
        foreach (var row in rows)
        {
            if (row == null || !Guid.TryParseExact(row.creature_id, "D", out Guid creatureId) ||
                !Guid.TryParseExact(row.asset_id, "D", out Guid assetId) ||
                (row.environment != "land" && row.environment != "cave" && row.environment != "ocean"))
            {
                MarkSnapshotUnavailable("invalid display item");
                return;
            }
            if (!row.is_active) continue;
            row.creature_id = creatureId.ToString("D");
            row.asset_id = assetId.ToString("D");
            next[row.creature_id] = row;
        }

        snapshotUnavailable = false;
        desired = next;
        foreach (string id in new List<string>(visible.Keys))
            if (!desired.ContainsKey(id)) Remove(id);
        foreach (string id in new List<string>(retries.Keys))
            if (!desired.ContainsKey(id)) retries.Remove(id);

        // A slow or missing asset does not stop snapshot polling or block other creatures.
        foreach (DisplayCreature row in desired.Values)
        {
            if (pending.Count >= MaxConcurrentLoads) break;
            if (row.generation_assets == null ||
                (!row.generation_assets.IsPng && !row.generation_assets.IsGlb) ||
                pending.Contains(row.creature_id)) continue;
            if (visible.TryGetValue(row.creature_id, out View view) &&
                view.Version == row.Version && !view.Fallback) continue;
            if (retries.TryGetValue(row.creature_id, out Retry retry) &&
                retry.Version == row.Version && Time.realtimeSinceStartup < retry.Next) continue;
            pending.Add(row.creature_id);
            _ = LoadView(row, epoch);
        }
    }

    private void MarkSnapshotUnavailable(string reason)
    {
        if (!snapshotUnavailable) Debug.LogWarning("Display snapshot unavailable: " + reason, this);
        snapshotUnavailable = true;
    }

    private bool IsCurrent(DisplayCreature row, int loadEpoch) =>
        this != null && loadEpoch == epoch && desired.TryGetValue(row.creature_id, out var current) &&
        row.Version == current.Version;

    private Uri AssetUri(DisplayCreature row, bool fallback) =>
        new Uri(origin, "/api/unity/assets/" + row.asset_id + (fallback ? "?fallback=image" : ""));

    private async Task LoadView(DisplayCreature row, int loadEpoch)
    {
        View candidate = null;
        try
        {
            if (row.generation_assets.IsGlb)
            {
                try { candidate = await LoadModel(row); }
                catch (Exception error)
                {
                    if (!IsCurrent(row, loadEpoch)) return;
                    ScheduleRetry(row, error is InvalidOperationException ? error.Message : error.GetType().Name);
                    if (visible.TryGetValue(row.creature_id, out var old) &&
                        old.Environment == row.environment)
                        return; // Keep the last successful image/model in place.
                    candidate = await LoadImage(row, true);
                }
            }
            else candidate = await LoadImage(row, false);

            if (!IsCurrent(row, loadEpoch)) return;
            visible.TryGetValue(row.creature_id, out var previous);
            Transform previousPose = previous != null && previous.Environment == row.environment
                ? previous.Object.transform : null;
            bool placed = spawnPlanner && (candidate.Gltf != null
                ? spawnPlanner.TryPlaceModel(candidate.Object.transform, row.environment, previousPose)
                : spawnPlanner.TryPlace(candidate.Object.transform, row.environment, previousPose));
            if (!placed)
            {
                ScheduleRetry(row, "no clear spawn position");
                if (previousPose || !row.generation_assets.IsGlb || candidate.Fallback) return;
                DisposeView(candidate);
                candidate = null;
                candidate = await LoadImage(row, true);
                if (!IsCurrent(row, loadEpoch) ||
                    !spawnPlanner || !spawnPlanner.TryPlace(candidate.Object.transform, row.environment)) return;
            }

            Remove(row.creature_id);
            visible[row.creature_id] = candidate;
            candidate.Object.SetActive(true);
            if (candidate.Gltf != null) spawnPlanner.BeginWander(candidate.Object.transform, row.environment);
            Debug.Log("Unity exhibit ready: " + row.creature_id + " " + row.environment + " " +
                (candidate.Fallback ? "PNG fallback" : row.generation_assets.IsGlb ? "GLB" : "PNG"), this);
            if (!candidate.Fallback) retries.Remove(row.creature_id);
            candidate = null;
        }
        catch (Exception error)
        {
            if (IsCurrent(row, loadEpoch) &&
                (!retries.TryGetValue(row.creature_id, out var retry) ||
                 retry.Version != row.Version || retry.Next <= Time.realtimeSinceStartup)) ScheduleRetry(row, error is InvalidOperationException ? error.Message : error.GetType().Name);
        }
        finally
        {
            DisposeView(candidate);
            if (loadEpoch == epoch) pending.Remove(row.creature_id);
        }
    }

    private void ScheduleRetry(DisplayCreature row, string reason)
    {
        int count = 1;
        if (retries.TryGetValue(row.creature_id, out var retry) && retry.Version == row.Version)
            count = retry.Count + 1;
        retries[row.creature_id] = new Retry { Version = row.Version,
            Count = count % 3, Next = Time.realtimeSinceStartup + (count >= 3 ? 30f : PollSeconds) };
        if (count == 1) Debug.LogWarning("Exhibit asset pending: " + row.creature_id + " (" + reason + ")", this);
    }

    private void PrepareRequest(UnityWebRequest request)
    {
        request.timeout = 15;
        request.redirectLimit = 0;
        request.SetRequestHeader("Authorization", "Bearer " + token);
    }

    private View CreateView(DisplayCreature row)
    {
        var root = new GameObject("Exhibit " + row.creature_id);
        root.SetActive(false);
        root.transform.SetParent(transform, false);
        return new View { Object = root, Version = row.Version, Environment = row.environment };
    }

    private async Task<View> LoadImage(DisplayCreature row, bool fallback)
    {
        using (var request = UnityWebRequestTexture.GetTexture(AssetUri(row, fallback), true))
        {
            PrepareRequest(request);
            await request.SendWebRequest();
            if (request.result != UnityWebRequest.Result.Success || this == null || !isActiveAndEnabled)
                throw new InvalidOperationException("PNG request failed: HTTP " + request.responseCode);
            var texture = DownloadHandlerTexture.GetContent(request);
            if (texture == null) throw new InvalidOperationException("PNG decode failed");
            View view = null;
            try
            {
                view = CreateView(row);
                view.Fallback = fallback;
                view.Texture = texture;
                view.Sprite = Sprite.Create(texture, new Rect(0, 0, texture.width, texture.height),
                    new Vector2(0.5f, 0f), texture.height / 1.6f, 0, SpriteMeshType.FullRect);
                var renderer = view.Object.AddComponent<SpriteRenderer>();
                renderer.sprite = view.Sprite;
                return view;
            }
            catch
            {
                if (view == null) Destroy(texture);
                else DisposeView(view);
                throw;
            }
        }
    }

    private async Task<View> LoadModel(DisplayCreature row)
    {
        using (var request = UnityWebRequest.Get(AssetUri(row, false)))
        {
            PrepareRequest(request);
            await request.SendWebRequest();
            if (request.result != UnityWebRequest.Result.Success || this == null || !isActiveAndEnabled)
                throw new InvalidOperationException("GLB request failed: HTTP " + request.responseCode);
            byte[] model = request.downloadHandler.data;
            if (model == null || model.Length < 12 || model.LongLength != row.generation_assets.file_size ||
                model[0] != 'g' || model[1] != 'l' || model[2] != 'T' || model[3] != 'F')
                throw new InvalidOperationException("Invalid GLB");
            var view = CreateView(row);
            try
            {
                view.Gltf = new GltfImport(new EmbeddedOnly());
                if (!await view.Gltf.Load(model) || !await view.Gltf.InstantiateMainSceneAsync(view.Object.transform) ||
                    view.Object.GetComponentInChildren<Renderer>(true) == null)
                    throw new InvalidOperationException("GLB could not be instantiated");
                return view;
            }
            catch
            {
                DisposeView(view);
                throw;
            }
        }
    }

    private void Remove(string id)
    {
        if (!visible.TryGetValue(id, out var view)) return;
        visible.Remove(id);
        if (spawnPlanner && view.Object) spawnPlanner.EndWander(view.Object.transform);
        DisposeView(view);
    }

    private static void DisposeView(View view)
    {
        if (view == null) return;
        if (view.Object != null)
        {
            view.Object.SetActive(false);
            Destroy(view.Object);
        }
        if (view.Sprite != null) Destroy(view.Sprite);
        if (view.Texture != null) Destroy(view.Texture);
        view.Gltf?.Dispose();
    }

    private void OnDisable()
    {
        ++epoch;
        configured = false;
        StopAllCoroutines();
        snapshotInFlight = false;
        desired.Clear();
        pending.Clear();
        retries.Clear();
        snapshotUnavailable = false;
        foreach (View view in visible.Values)
        {
            if (spawnPlanner && view.Object) spawnPlanner.EndWander(view.Object.transform);
            DisposeView(view);
        }
        visible.Clear();
    }
}

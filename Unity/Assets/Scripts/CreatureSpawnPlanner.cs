using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

public class CreatureSpawnPlanner : MonoBehaviour
{
    [Serializable]
    public class EnvironmentSpawnConfig
    {
        public string environmentName;
        public Camera targetCamera;
        [Min(.1f)] public float minDistance = 5f;
        [Min(.5f)] public float maxDistance = 20f;
        [Range(.05f, .45f)] public float viewportMargin = .15f;
        public Vector2 verticalViewportRange = new Vector2(0f, 1f);
        public float verticalOffset;
        public bool snapToGround;
        public Transform sceneryRoot;
        public Transform groundSurface;
        public Transform surfaceLimit;
        public Transform[] additionalScenery;
    }

    [SerializeField] private EnvironmentSpawnConfig landConfig = new EnvironmentSpawnConfig { environmentName = "land", snapToGround = true };
    [SerializeField] private EnvironmentSpawnConfig caveConfig = new EnvironmentSpawnConfig { environmentName = "cave" };
    [SerializeField] private EnvironmentSpawnConfig oceanConfig = new EnvironmentSpawnConfig { environmentName = "ocean" };
    [SerializeField] private int maxAttempts = 20;

    private const int GroundLayer = 0;
    private const int ObstacleLayer = 1;
    private const int GroundMask = 1 << GroundLayer;
    private const int AllScenery = GroundMask | (1 << ObstacleLayer);
    private const float Pad = .055f;
    private readonly Collider[] hits = new Collider[1];
    private readonly Dictionary<EnvironmentSpawnConfig, Scenery> scenery = new Dictionary<EnvironmentSpawnConfig, Scenery>();

    private sealed class Scenery
    {
        public Scene Scene;
        public PhysicsScene Physics => Scene.GetPhysicsScene();
        public bool HasGround;
        public readonly Dictionary<Transform, Transform> Copies = new Dictionary<Transform, Transform>();
    }

    // Measure the inactive view once. Local renderer bounds include the offset of a GLB's
    // origin (or a sprite's bottom pivot), without enabling it before placement.
    public bool TryPlace(Transform target, string environment, Transform previous = null)
    {
        var cfg = GetConfig(environment);
        if (!target || cfg?.targetCamera == null || !TryMeasure(target, out var model)) return false;
        if (!scenery.TryGetValue(cfg, out var world))
        {
            world = BuildScenery(cfg);
            scenery.Add(cfg, world);
        }
        if (!world.HasGround) return false;
        if (previous && Accept(cfg, world.Physics, model, previous.position, previous.rotation))
        {
            target.SetPositionAndRotation(previous.position, previous.rotation);
            return true;
        }

        var cam = cfg.targetCamera;
        float min = Mathf.Max(cam.nearClipPlane + .5f, cfg.minDistance);
        float max = Mathf.Max(min + .5f, cfg.maxDistance);
        float low = Mathf.Max(cfg.viewportMargin, cfg.verticalViewportRange.x);
        float high = Mathf.Min(1f - cfg.viewportMargin, cfg.verticalViewportRange.y);
        if (high <= low) { low = cfg.viewportMargin; high = 1f - cfg.viewportMargin; }

        int randomAttempts = Mathf.Max(32, maxAttempts);
        // A deterministic grid also checks the gaps when random points miss, but every
        // grid candidate goes through the same checks. There is no unchecked fallback.
        for (int i = 0; i < randomAttempts + 60; i++)
        {
            int k = i - randomAttempts;
            float u = k < 0 ? UnityEngine.Random.value : (k % 5 + .5f) / 5;
            float v = k < 0 ? UnityEngine.Random.value : (k / 5 % 3 + .5f) / 3;
            float d = k < 0 ? UnityEngine.Random.value : (k / 15 + .5f) / 4;
            Vector3 p = cam.ViewportToWorldPoint(new Vector3(
                Mathf.Lerp(cfg.viewportMargin, 1f - cfg.viewportMargin, u), Mathf.Lerp(low, high, v), Mathf.Lerp(min, max, d)));
            Vector3 face = cam.transform.position - p;
            face.y = 0;
            Quaternion rotation = face.sqrMagnitude > .001f ? Quaternion.LookRotation(face) : Quaternion.identity;
            var rotated = RotateBounds(model, rotation);
            // The sampled point is the visible center, not an arbitrary source pivot.
            p -= rotated.center;
            p.y += cfg.verticalOffset;
            if (cfg.snapToGround)
            {
                var box = new Bounds(p + rotated.center, rotated.size);
                if (!GroundHeight(world.Physics, box, out float y)) continue;
                p.y += y + .045f - box.min.y;
            }
            if (!Accept(cfg, world.Physics, model, p, rotation)) continue;
            target.SetPositionAndRotation(p, rotation);
            return true;
        }
        return false;
    }

    private sealed class Wanderer
    {
        public Transform Target;
        public EnvironmentSpawnConfig Config;
        public PhysicsScene World;
        public Bounds Model;
        public Vector3 Home;
        public Vector3 Goal;
        public Quaternion Heading;
        public float Pause;
        public bool HasGoal;
    }

    private readonly List<Wanderer> wanderers = new List<Wanderer>();

    public void BeginWander(Transform target, string environment)
    {
        var cfg = GetConfig(environment);
        if (!target || cfg == null || !scenery.TryGetValue(cfg, out var world) ||
            !world.HasGround || !TryMeasure(target, out var bounds)) return;

        EndWander(target);
        wanderers.Add(new Wanderer
        {
            Target = target, Config = cfg, World = world.Physics, Model = bounds,
            Home = target.position + target.rotation * bounds.center,
            Pause = UnityEngine.Random.Range(.35f, 1.7f)
        });
    }

    public void EndWander(Transform target)
    {
        for (int i = wanderers.Count - 1; i >= 0; --i)
            if (!wanderers[i].Target || wanderers[i].Target == target) wanderers.RemoveAt(i);
    }

    private void LateUpdate() => AdvanceWanderers(Time.deltaTime);

    private void AdvanceWanderers(float deltaTime)
    {
        float dt = Mathf.Clamp(deltaTime, 0f, .05f);
        if (dt <= 0f) return;
        for (int i = wanderers.Count - 1; i >= 0; --i)
        {
            var w = wanderers[i];
            if (!w.Target || !w.Target.gameObject.activeInHierarchy || !w.World.IsValid())
            {
                wanderers.RemoveAt(i);
                continue;
            }
            Advance(w, dt);
        }
    }

    private void Advance(Wanderer w, float dt)
    {
        bool land = w.Config.snapToGround;
        bool cave = w.Config.environmentName == "cave";
        float speed = land ? .58f : cave ? .40f : .72f;
        float turnSpeed = land ? 96f : cave ? 85f : 75f;
        Vector3 center = w.Target.position + w.Target.rotation * w.Model.center;
        if (!w.HasGoal)
        {
            w.Pause -= dt;
            if (w.Pause > 0f) return;
            if (!FindWalkableSegment(w, center, land, cave))
            {
                w.Pause = UnityEngine.Random.Range(.55f, 1.2f);
                return;
            }
        }

        Quaternion rotation = Quaternion.RotateTowards(w.Target.rotation, w.Heading, turnSpeed * dt);
        Vector3 nextCenter = center;
        if (Quaternion.Angle(rotation, w.Heading) <= 3f)
        {
            Vector3 goal = w.Goal;
            if (land) goal.y = center.y;
            if (Vector3.Distance(center, goal) <= .045f)
            {
                w.HasGoal = false;
                w.Pause = UnityEngine.Random.Range(.5f, 1.45f);
                return;
            }
            nextCenter = Vector3.MoveTowards(center, goal, speed * dt);
        }

        if (TryMotionPose(w, nextCenter, rotation, out var pivot) &&
            (!land || IsGentleStep(w.Target.position, pivot)))
            w.Target.SetPositionAndRotation(pivot, rotation);
        else
        {
            w.HasGoal = false;
            w.Pause = UnityEngine.Random.Range(.35f, .9f);
        }
    }

    private bool FindWalkableSegment(Wanderer w, Vector3 center, bool land, bool cave)
    {
        float roam = land ? 2.8f : cave ? 2.05f : 3.45f;
        float reach = land ? 2.15f : cave ? 1.35f : 2.65f;
        float rise = land ? 0f : cave ? .30f : .53f;
        for (int k = 0; k < 12; k++)
        {
            float angle = UnityEngine.Random.Range(0f, Mathf.PI * 2f);
            var heading = new Vector3(Mathf.Cos(angle), 0f, Mathf.Sin(angle));
            var end = center + heading * UnityEngine.Random.Range(reach * .40f, reach);
            if (!land) end.y = Mathf.Clamp(center.y + UnityEngine.Random.Range(-rise, rise),
                w.Home.y - rise * 1.8f, w.Home.y + rise * 1.8f);
            var fromHome = end - w.Home;
            fromHome.y = 0f;
            if (fromHome.sqrMagnitude > roam * roam) continue;
            Quaternion rotation = Quaternion.LookRotation(heading);
            int turns = Mathf.Max(1, Mathf.CeilToInt(Quaternion.Angle(w.Target.rotation, rotation) / 22f));
            bool clear = true;
            for (int i = 1; i <= turns && clear; i++)
                clear = TryMotionPose(w, center, Quaternion.Slerp(w.Target.rotation, rotation, (float)i / turns), out _);
            if (!clear) continue;

            int steps = Mathf.Max(2, Mathf.CeilToInt(Vector3.Distance(center, end) / .20f));
            if (!TryMotionPose(w, center, rotation, out var last)) continue;
            for (int i = 1; i <= steps; i++)
            {
                if (!TryMotionPose(w, Vector3.Lerp(center, end, (float)i / steps), rotation, out var next) ||
                    land && !IsGentleStep(last, next))
                {
                    clear = false;
                    break;
                }
                last = next;
            }
            if (!clear) continue;
            w.Heading = rotation;
            w.Goal = end;
            w.HasGoal = true;
            return true;
        }
        return false;
    }

    private bool TryMotionPose(Wanderer w, Vector3 center, Quaternion rotation, out Vector3 pivot)
    {
        pivot = center - rotation * w.Model.center;
        if (w.Config.snapToGround)
        {
            var rotated = RotateBounds(w.Model, rotation);
            var box = new Bounds(pivot + rotated.center, rotated.size);
            if (!GroundHeight(w.World, box, out float y)) return false;
            pivot.y += y + .045f - box.min.y;
        }
        float depth = w.Config.targetCamera.WorldToViewportPoint(pivot + rotation * w.Model.center).z;
        return depth >= w.Config.minDistance - .48f && depth <= w.Config.maxDistance + .48f &&
            Accept(w.Config, w.World, w.Model, pivot, rotation);
    }

    private static bool IsGentleStep(Vector3 from, Vector3 to)
    {
        var delta = to - from;
        return Mathf.Abs(delta.y) <= .10f + new Vector2(delta.x, delta.z).magnitude * .65f;
    }

    private static bool TryMeasure(Transform target, out Bounds model)
    {
        model = default;
        bool found = false;
        Matrix4x4 local = target.worldToLocalMatrix;
        Vector3 scale = target.lossyScale;
        foreach (var r in target.GetComponentsInChildren<Renderer>(true))
        {
            if (!r.enabled) continue;
            Bounds b = r.localBounds;
            Matrix4x4 toModel = local * r.localToWorldMatrix;
            for (int corner = 0; corner < 8; corner++)
            {
                Vector3 v = Vector3.Scale(scale, toModel.MultiplyPoint3x4(Corner(b, corner)));
                if (!float.IsFinite(v.x) || !float.IsFinite(v.y) || !float.IsFinite(v.z)) return false;
                if (!found) { model = new Bounds(v, Vector3.zero); found = true; }
                else model.Encapsulate(v);
            }
        }
        return found && model.size.sqrMagnitude > .000001f;
    }

    private static Vector3 Corner(Bounds b, int i) => b.center + Vector3.Scale(b.extents, new Vector3(
        (i & 1) == 0 ? -1 : 1, (i & 2) == 0 ? -1 : 1, (i & 4) == 0 ? -1 : 1));

    private static Bounds RotateBounds(Bounds b, Quaternion rotation)
    {
        Bounds rotated = new Bounds(rotation * Corner(b, 0), Vector3.zero);
        for (int i = 1; i < 8; i++) rotated.Encapsulate(rotation * Corner(b, i));
        return rotated;
    }

    private bool Accept(EnvironmentSpawnConfig cfg, PhysicsScene world, Bounds model, Vector3 pivot, Quaternion rotation)
    {
        Bounds rotated = RotateBounds(model, rotation);
        Bounds box = new Bounds(rotated.center + pivot, rotated.size);
        if (!GroundHeight(world, box, out float ground) || box.min.y < ground + .02f) return false;
        if (cfg.snapToGround && box.min.y > ground + .15f) return false;
        if (cfg.surfaceLimit && box.max.y > cfg.surfaceLimit.position.y - .10f) return false;

        // Horizontal clearance and headroom; do not pad through the ground the feet rest on.
        Vector3 extents = box.extents + new Vector3(Pad, Pad * .5f, Pad);
        if (world.OverlapBox(box.center + Vector3.up * (Pad * .5f), extents, hits,
                Quaternion.identity, AllScenery, QueryTriggerInteraction.Ignore) != 0) return false;

        var cam = cfg.targetCamera;
        for (int i = 0; i < 8; i++)
        {
            Vector3 uv = cam.WorldToViewportPoint(pivot + rotation * Corner(model, i));
            if (uv.z <= cam.nearClipPlane || uv.z >= cam.farClipPlane ||
                uv.x < .018f || uv.x > .982f || uv.y < .018f || uv.y > .982f) return false;
        }
        // The center (and two interior points) must not be hidden by scenery.
        Vector3 right = cam.transform.right * Vector3.Dot(box.extents, Abs(cam.transform.right)) * .64f;
        return ClearSight(world, cam, box.center) &&
            ClearSight(world, cam, box.center + right) && ClearSight(world, cam, box.center - right);
    }

    private static Vector3 Abs(Vector3 v) => new Vector3(Mathf.Abs(v.x), Mathf.Abs(v.y), Mathf.Abs(v.z));

    private static bool ClearSight(PhysicsScene world, Camera camera, Vector3 point)
    {
        Vector3 from = camera.transform.position;
        Vector3 delta = point - from;
        return !world.Raycast(from, delta.normalized, Mathf.Max(0, delta.magnitude - .025f),
            AllScenery, QueryTriggerInteraction.Ignore);
    }

    private static bool GroundHeight(PhysicsScene world, Bounds b, out float highest)
    {
        highest = float.NegativeInfinity;
        for (int x = -1; x <= 1; x++)
        for (int z = -1; z <= 1; z++)
        {
            var from = new Vector3(b.center.x + x * b.extents.x, b.max.y + 22f, b.center.z + z * b.extents.z);
            if (!world.Raycast(from, Vector3.down, out RaycastHit hit, 100f, GroundMask, QueryTriggerInteraction.Ignore))
                return false;
            highest = Mathf.Max(highest, hit.point.y);
        }
        return true;
    }

    // A private physics scene includes rendered scenery that has no gameplay collider.
    // Its colliders cannot affect the exhibition or count another creature as a blocker.
    private static Scenery BuildScenery(EnvironmentSpawnConfig cfg)
    {
        var world = new Scenery { Scene = SceneManager.CreateScene("Spawn clearance - " + cfg.environmentName,
            new CreateSceneParameters(LocalPhysicsMode.Physics3D)) };
        if (cfg.groundSurface)
        {
            if (cfg.groundSurface.TryGetComponent<Terrain>(out var terrain) && terrain.terrainData)
            {
                var clone = CopyTransform(world, cfg.groundSurface).gameObject;
                clone.layer = GroundLayer;
                var terrainCollider = clone.AddComponent<TerrainCollider>();
                terrainCollider.terrainData = terrain.terrainData;
                world.HasGround = true;
                AddTrees(world, terrain, cfg);
            }
            else world.HasGround = AddMeshes(world, cfg.groundSurface, cfg, true) > 0;
        }
        if (cfg.sceneryRoot) AddMeshes(world, cfg.sceneryRoot, cfg, false);
        if (cfg.additionalScenery != null)
            foreach (var root in cfg.additionalScenery) if (root) AddMeshes(world, root, cfg, false);
        Physics.SyncTransforms();
        return world;
    }

    private static int AddMeshes(Scenery world, Transform root, EnvironmentSpawnConfig cfg, bool ground)
    {
        int count = 0;
        foreach (var mf in root.GetComponentsInChildren<MeshFilter>())
        {
            if (!mf.sharedMesh || !mf.TryGetComponent<MeshRenderer>(out var renderer) || !renderer.enabled) continue;
            if (!ground && (cfg.groundSurface && mf.transform.IsChildOf(cfg.groundSurface) ||
                cfg.surfaceLimit && mf.transform.IsChildOf(cfg.surfaceLimit) || IsEffect(mf.name))) continue;
            if (!ground && renderer.bounds.SqrDistance(cfg.targetCamera.transform.position) >
                Mathf.Pow(cfg.maxDistance * 1.8f + 5f, 2f)) continue;
            var clone = CopyTransform(world, mf.transform).gameObject;
            if (clone.GetComponent<Collider>()) continue;
            clone.layer = ground ? GroundLayer : ObstacleLayer;
            clone.AddComponent<MeshCollider>().sharedMesh = mf.sharedMesh;
            count++;
        }
        return count;
    }

    private static bool IsEffect(string label) =>
        label.StartsWith("Sea - ", StringComparison.Ordinal) ||
        label == "Left - Puddle" || label == "Cave - Wet Rock Fringe" || label == "Ceiling drip";

    private static Transform CopyTransform(Scenery world, Transform source)
    {
        if (world.Copies.TryGetValue(source, out var existing)) return existing;
        var clone = new GameObject(source.name);
        SceneManager.MoveGameObjectToScene(clone, world.Scene);
        if (source.parent) clone.transform.SetParent(CopyTransform(world, source.parent), false);
        clone.transform.SetLocalPositionAndRotation(source.localPosition, source.localRotation);
        clone.transform.localScale = source.localScale;
        world.Copies.Add(source, clone.transform);
        return clone.transform;
    }

    private static void AddTrees(Scenery world, Terrain terrain, EnvironmentSpawnConfig cfg)
    {
        var data = terrain.terrainData;
        var prototypes = data.treePrototypes;
        Vector3 camPosition = cfg.targetCamera.transform.position;
        float range = cfg.maxDistance * 1.8f + 4f;
        foreach (var tree in data.treeInstances)
        {
            Vector3 p = terrain.transform.TransformPoint(Vector3.Scale(tree.position, data.size));
            if ((p - camPosition).sqrMagnitude > range * range || tree.prototypeIndex >= prototypes.Length) continue;
            var prefab = prototypes[tree.prototypeIndex].prefab;
            if (!prefab) continue;
            var renderers = prefab.GetComponentsInChildren<Renderer>();
            if (renderers.Length == 0) continue;
            Bounds b = renderers[0].bounds;
            foreach (var r in renderers) b.Encapsulate(r.bounds);
            float height = Mathf.Max(.25f, b.size.y * tree.heightScale);
            float width = Mathf.Max(.16f, Mathf.Min(b.size.x, b.size.z) * tree.widthScale);
            // Terrain instances need their own clearance even if the tree prefab has no collider.
            var trunk = new GameObject("Terrain tree clearance");
            SceneManager.MoveGameObjectToScene(trunk, world.Scene);
            trunk.layer = ObstacleLayer;
            trunk.transform.position = p;
            var stem = trunk.AddComponent<CapsuleCollider>();
            stem.radius = Mathf.Clamp(width * .115f, .09f, .65f);
            stem.height = Mathf.Max(2f * stem.radius, height * .66f);
            stem.center = Vector3.up * stem.height * .5f;
            var canopy = trunk.AddComponent<BoxCollider>();
            canopy.size = new Vector3(width * .74f, height * .48f, width * .74f);
            canopy.center = Vector3.up * (height * .71f);
        }
    }

    private EnvironmentSpawnConfig GetConfig(string environment)
    {
        switch (environment?.Trim().ToLowerInvariant())
        {
            case "land": return landConfig;
            case "cave": return caveConfig;
            case "sea":
            case "ocean": return oceanConfig;
            default: return null;
        }
    }

    private void OnDestroy()
    {
        foreach (var world in scenery.Values)
            if (Application.isPlaying && world.Scene.IsValid() && world.Scene.isLoaded)
                SceneManager.UnloadSceneAsync(world.Scene);
    }
}

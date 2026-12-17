using UnityEngine;

[DisallowMultipleComponent]
public sealed class ExhibitCaveDrip : MonoBehaviour
{
    [SerializeField] private Transform droplet;
    [SerializeField] private Renderer puddle;
    [SerializeField] private Transform dripOrigin;
    [SerializeField, Min(.1f)] private float fallHeight = 3f;

    private const float FallTime = .69f;
    private const float Cycle = 4.7f;
    private static readonly int ImpactAge = Shader.PropertyToID("_ImpactAge");
    private MaterialPropertyBlock properties;
    private float startedAt;

    private void OnEnable()
    {
        startedAt = Time.time;
        properties ??= new MaterialPropertyBlock();
        Update();
    }

    private void Update()
    {
        if (droplet == null || puddle == null) return;
        float phase = Mathf.Repeat(Time.time - startedAt + 3.82f, Cycle);
        float t = phase / FallTime;
        if (t < 1f)
        {
            Vector3 impact = puddle.transform.position;
            Vector3 release = dripOrigin != null ? dripOrigin.position : impact + Vector3.up * fallHeight;
            droplet.position = Vector3.LerpUnclamped(release, impact, t * t);
            if (!droplet.gameObject.activeSelf) droplet.gameObject.SetActive(true);
        }
        else if (droplet.gameObject.activeSelf) droplet.gameObject.SetActive(false);
        properties.SetFloat(ImpactAge, phase - FallTime);
        puddle.SetPropertyBlock(properties);
    }

    private void OnDisable()
    {
        if (droplet != null) droplet.gameObject.SetActive(false);
        if (puddle != null) puddle.SetPropertyBlock(null);
    }
}

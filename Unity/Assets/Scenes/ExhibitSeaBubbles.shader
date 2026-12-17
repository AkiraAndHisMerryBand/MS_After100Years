Shader "Exhibition/Sea Bubbles"
{
 Properties
 {
  _RiseHeight("Column height", Float) = 10
  _ColumnWidth("Column width", Float) = 3.6
  _BeatOffset("Offset between groups", Float) = 0
  _Foreground("Foreground bubbles", Range(0, 1)) = 0
 }
 SubShader
 {
  Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Transparent" "Queue"="Transparent+12" }
  Pass
  {
   Tags { "LightMode"="SRPDefaultUnlit" }
   Cull Off
   ZWrite Off
   Blend One OneMinusSrcAlpha
   HLSLPROGRAM
   #pragma vertex Vert
   #pragma fragment Frag
   #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
   CBUFFER_START(UnityPerMaterial)
   float _RiseHeight;
   float _ColumnWidth;
   float _BeatOffset;
   float _Foreground;
   CBUFFER_END
   struct Attributes { float4 positionOS : POSITION; float2 uv : TEXCOORD0; };
   struct Varyings { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; };
   Varyings Vert(Attributes v)
   {
    Varyings o;
    o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
    o.uv = v.uv;
    return o;
   }
   half4 Frag(Varyings i) : SV_Target
   {
    float time = _Time.y + 1.8 + _BeatOffset;
    float cycle = floor(time / 18.4);
    float withinCycle = frac(time / 18.4) * 18.4;
    half alpha = 0;
    [unroll] for (int burst = 0; burst < 3; burst++)
    {
     float start = (burst == 0 ? 0.0 : (burst == 1 ? 5.1 : 12.0));
     start += 0.42 * sin(cycle * 2.13 + burst * 1.6);
     [unroll] for (int bubble = 0; bubble < 4; bubble++)
     {
      if (bubble >= lerp(burst + 2, 1 + (burst == 1 ? 1 : 0), _Foreground)) continue;
      float seed = bubble * 2.37 + burst * 3.51 + cycle * 0.68;
      float life = 4.6 + 0.65 * sin(seed + 0.6);
      float age = (withinCycle - start - bubble * 0.29) / life;
      if (age < 0.0 || age >= 1.0) continue;
      float u = 0.47 + sin(seed) * 0.16 + 0.11 * sin(age * 7.0 + seed) * age;
      float v = 0.07 + 0.85 * age;
      float2 d = (i.uv - float2(u, v)) * float2(_ColumnWidth, _RiseHeight);
      float r = (0.075 + 0.055 * (0.5 + 0.5 * sin(seed * 1.7))) * (1.0 + 0.28 * age) * lerp(1.0, 0.64, _Foreground);
      float radial = length(d) / r;
      float rim = smoothstep(0.55, 0.83, radial) * (1 - smoothstep(0.87, 1.20, radial));
      float glint = 1 - smoothstep(0.10, 0.43, length(d / r - float2(-0.28, 0.37)));
      float lifetime = smoothstep(0.0, 0.13, age) * (1 - smoothstep(0.72, 1.0, age));
      alpha = max(alpha, (0.17 * rim + 0.36 * glint) * lifetime * lerp(1.0, 0.76, _Foreground));
     }
    }
    return half4(half3(0.56, 0.79, 0.86) * alpha, alpha);
   }
   ENDHLSL
  }
 }
}
Shader "Exhibition/Sea Sunshafts"
{
    Properties
    {
        _Tint("Light color", Color) = (0.64, 0.83, 0.94, 0.38)
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Transparent" "Queue"="Transparent+10" }
        Pass
        {
            Name "Sea Sunshafts"
            Tags { "LightMode"="SRPDefaultUnlit" }
            Cull Off
            ZWrite Off
            Blend One One

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
            half4 _Tint;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                half4 color : COLOR;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                half strength : TEXCOORD1;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.uv = v.uv;
                o.strength = v.color.a;
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                float height = i.uv.y;
                float t = _Time.y;
                float sway = (0.13 * sin(height * 4.1 - t * .72) + 0.08 * sin(height * 7.6 + t * .57))
                             * smoothstep(0, .5, height);
                float x = (i.uv.x - 0.5) * 2 - sway;
                float spread = 0.70 + .14 * sin(height * 3.5 - t * .65) + .12 * height;
                float envelope = 1 - smoothstep(.05, max(.38, spread), abs(x + .07 * sin(t * .57)));
                float fine = 0.85 + .15 * sin(x * 9.0 + height * 4.0 - t * .79);
                float shimmer = 0.76 + 0.24 * sin(height * 3.9 + t * .91);
                float upper = smoothstep(0, .19, height);
                float fadeBelow = 1 - smoothstep(.41, .98, height);
                half alpha = _Tint.a * envelope * upper * fadeBelow * fine * shimmer * smoothstep(.82, .98, i.strength);
                return half4(_Tint.rgb * alpha, 0);
            }
            ENDHLSL
        }
    }
}

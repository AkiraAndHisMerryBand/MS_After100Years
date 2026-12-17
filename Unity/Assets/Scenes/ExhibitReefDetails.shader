Shader "Exhibition/Reef Details"
{
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" "Queue"="Geometry" }
        Pass
        {
            Tags { "LightMode"="UniversalForwardOnly" }
            Cull Off
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes { float4 positionOS : POSITION; half3 normalOS : NORMAL; half2 tint : TEXCOORD0; };
            struct Varyings { float4 positionCS : SV_POSITION; float3 positionWS : TEXCOORD0; half3 normalWS : TEXCOORD1; half2 tint : TEXCOORD2; };
            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.tint = v.tint;
                return o;
            }
            half4 Frag(Varyings i, FRONT_FACE_TYPE facing : FRONT_FACE_SEMANTIC) : SV_Target
            {
                half variation = saturate(i.tint.y);
                half3 coral = lerp(half3(.23,.13,.21), half3(.56,.33,.33), variation);
                half3 weeds = lerp(half3(.041,.14,.12), half3(.16,.38,.28), variation);
                half3 shell = lerp(half3(.16,.22,.24), half3(.52,.54,.47), variation);
                half3 baseColor = i.tint.x < .5 ? coral : i.tint.x < 1.5 ? weeds : shell;
                half3 normal = normalize(i.normalWS) * IS_FRONT_VFACE(facing, 1, -1);
                half light = .55 + .45 * saturate(dot(normal, normalize(half3(-.52,.72,.46))));
                float3 p = i.positionWS;
                float grain = sin(dot(p, float3(91.7,64.3,87.2))) * sin(dot(p, float3(47.3,-53.6,62.1)));
                float depth = distance(p, _WorldSpaceCameraPos);
                float haze = smoothstep(13, 48, depth);
                if (i.tint.x >= 2.5)
                {
                    // Table coral has separate stem, upper, underside and accent masks.
                    // Preserve distant water haze, but keep local shading readable.
                    half3 navy = lerp(half3(.013,.022,.055), half3(.053,.071,.135), variation);
                    half3 blueViolet = lerp(half3(.12,.111,.25), half3(.36,.30,.57), variation);
                    // Offset the underwater color filter on this small rim, not on the scene lights.
                    half3 coralRim = lerp(blueViolet, half3(3.0,.12,.054), smoothstep(0, .88, variation));
                    half3 tableColor = i.tint.x < 3.5 ? navy * .79
                        : i.tint.x < 4.5 ? blueViolet : i.tint.x < 5.5 ? navy : coralRim;
                    half tableLight = .52 + .48 * saturate(dot(normal, normalize(half3(-.52,.72,.46))));
                    return half4(lerp(tableColor * (tableLight + .09 * grain), half3(.035,.108,.15), haze * (i.tint.x >= 5.5 ? .31 : .57)), 1);
                }
                return half4(lerp(baseColor * (light + .04 * grain), half3(.045,.155,.19), haze), 1);
            }
            ENDHLSL
        }
        Pass
        {
            Tags { "LightMode"="DepthOnly" }
            Cull Off
            ZWrite On
            ColorMask R
            HLSLPROGRAM
            #pragma vertex ReefDepthVertex
            #pragma fragment ReefDepthFragment
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            float4 ReefDepthVertex(float4 p : POSITION) : SV_POSITION { return TransformObjectToHClip(p.xyz); }
            half ReefDepthFragment(float4 p : SV_POSITION) : SV_Target { return p.z; }
            ENDHLSL
        }
    }
}

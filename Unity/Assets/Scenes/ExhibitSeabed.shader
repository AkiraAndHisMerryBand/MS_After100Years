Shader "Exhibition/Seabed"
{
    Properties
    {
        _BaseMap("Sediment albedo", 2D) = "white" {}
        _BumpMap("Sediment normal", 2D) = "bump" {}
        _BaseColor("Silt tint", Color) = (0.57, 0.66, 0.57, 1)
        _CoolSilt("Cool silt tint", Color) = (0.36, 0.51, 0.49, 1)
        _WaterHaze("Distant water", Color) = (0.045, 0.155, 0.19, 1)
    }

    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" "Queue"="Geometry" }
        Pass
        {
            Name "Seabed"
            Tags { "LightMode"="UniversalForwardOnly" }
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile _ _ADDITIONAL_LIGHTS
            #pragma multi_compile _ _CLUSTER_LIGHT_LOOP
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"

            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            TEXTURE2D(_BumpMap);
            SAMPLER(sampler_BumpMap);
            CBUFFER_START(UnityPerMaterial)
            float4 _BaseMap_ST;
            float4 _BaseColor;
            float4 _CoolSilt;
            float4 _WaterHaze;
            CBUFFER_END

            struct Attributes
            {
                float4 positionOS : POSITION;
                float3 normalOS : NORMAL;
                float4 tangentOS : TANGENT;
                float2 uv : TEXCOORD0;
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                half3 normalWS : TEXCOORD1;
                half4 tangentWS : TEXCOORD2;
                float2 uv : TEXCOORD3;
            };

            Varyings Vert(Attributes v)
            {
                Varyings o;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.positionCS = TransformWorldToHClip(o.positionWS);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                o.tangentWS = half4(TransformObjectToWorldDir(v.tangentOS.xyz), v.tangentOS.w * GetOddNegativeScale());
                o.uv = TRANSFORM_TEX(v.uv, _BaseMap);
                return o;
            }

            half4 Frag(Varyings i) : SV_Target
            {
                half3 n = normalize(i.normalWS);
                half3 t = normalize(i.tangentWS.xyz);
                half3 b = cross(n, t) * i.tangentWS.w;
                half3 detail = UnpackNormalScale(SAMPLE_TEXTURE2D(_BumpMap, sampler_BumpMap, i.uv), 0.72);
                half3 surface = normalize(t * detail.x + b * detail.y + n * detail.z);

                float2 p = i.positionWS.xz;
                float drift = 0.5 + 0.25 * sin(dot(p, float2(.34, .22)) + 0.62 * sin(p.y * .74))
                                  + 0.25 * sin(dot(p, float2(-.21, .41)));
                half3 silt = lerp(_CoolSilt.rgb, _BaseColor.rgb, smoothstep(.12, .91, drift));
                half3 sediment = SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, i.uv).rgb;
                half light = 0.53 + 0.47 * saturate(dot(surface, normalize(half3(-.52, .72, .46))));
                float ripple = sin(dot(p, float2(1.85, 1.32)) + 1.65 * sin(dot(p, float2(.9, -.65))));
                light += 0.10 * smoothstep(.78, 1, ripple) * drift;
                // World-space sand ripples fade into silt; no stretched decals in the swim corridor.
                float sandPhase = dot(p, float2(3.85, 6.35))
                                  + 1.45 * sin(dot(p, float2(.81, -.49))) + .58 * sin(p.y * 1.14);
                float sandPatch = smoothstep(.08, .8, drift) * smoothstep(.58, .94, n.y);
                float depth = distance(_WorldSpaceCameraPos, i.positionWS);
                float rippleBed = sin(sandPhase) * sandPatch * (1 - smoothstep(17, 36, depth));
                sediment *= 1 + rippleBed * .14;
                float haze = smoothstep(13, 68, depth);
                half3 fill = 0;
                #if defined(_ADDITIONAL_LIGHTS)
                    InputData inputData = (InputData)0;
                    inputData.normalizedScreenSpaceUV = GetNormalizedScreenSpaceUV(i.positionCS);
                    inputData.positionWS = i.positionWS;
                    uint lightsCount = GetAdditionalLightsCount();
                    LIGHT_LOOP_BEGIN(lightsCount)
                        Light extra = GetAdditionalLight(lightIndex, i.positionWS);
                        fill += extra.color * extra.distanceAttenuation * saturate(dot(surface, extra.direction));
                    LIGHT_LOOP_END
                #endif
                half3 litSediment = sediment * (silt * light + min(fill, half3(.055, .12, .24)));
                // A narrow patch of refracted light where the light opens onto the channel.
                float2 q = (p - float2(-219.8, 256.4)) / float2(7, 6);
                float patch = 1 - smoothstep(.08, 1, dot(q, q));
                float wave = sin(dot(p, float2(1.27, .93)) + .95 * sin(dot(p, float2(-.58, .82)) - _Time.y * .8));
                float crossWave = sin(dot(p, float2(-.71, 1.36)) + _Time.y * .65);
                float caustic = smoothstep(.70, .98, wave) * smoothstep(.12, .88, crossWave);
                litSediment += half3(.025, .073, .106) * patch * caustic;
                return half4(lerp(litSediment, _WaterHaze.rgb, haze), 1);
            }
            ENDHLSL
        }

        UsePass "Universal Render Pipeline/Lit/DepthOnly"
    }
}

Shader "Exhibition/Cave Puddle"
{
    Properties
    {
        _ImpactAge("Seconds since impact", Float) = -1
        [Toggle] _Droplet("Transparent droplet", Float) = 0
        [Toggle] _WetSurround("Wet rock fringe", Float) = 0
        _WallReflection("Soft rock reflection", 2D) = "gray" {}
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "Queue"="Transparent" "RenderType"="Transparent" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            Blend SrcAlpha OneMinusSrcAlpha
            ZWrite Off
            Cull Off
            Offset -1, -1

            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            TEXTURE2D(_WallReflection);
            SAMPLER(sampler_WallReflection);
            CBUFFER_START(UnityPerMaterial)
              float _ImpactAge;
              float _Droplet;
              float _WetSurround;
            CBUFFER_END

            struct In { float4 positionOS : POSITION; float2 uv : TEXCOORD0; float3 normalOS : NORMAL; };
            struct Out { float4 positionCS : SV_POSITION; float2 uv : TEXCOORD0; float3 normalWS : TEXCOORD1; float3 positionWS : TEXCOORD2; };
            Out Vert(In v)
            {
                Out o;
                o.positionCS = TransformObjectToHClip(v.positionOS.xyz);
                o.uv = v.uv;
                o.positionWS = TransformObjectToWorld(v.positionOS.xyz);
                o.normalWS = TransformObjectToWorldNormal(v.normalOS);
                return o;
            }

            half4 Frag(Out i) : SV_Target
            {
                if (_Droplet > .5)
                {
                    half3 n = normalize(i.normalWS);
                    half3 v = SafeNormalize(GetWorldSpaceViewDir(i.positionWS));
                    half edge = pow(1.0 - saturate(abs(dot(n, v))), 3.0);
                    half glint = pow(saturate(dot(reflect(-v,n), normalize(half3(.4,.8,-.35)))), 24.0);
                    return half4(half3(.29,.42,.54) + .21 * glint, .035 + .23 * edge + .33 * glint);
                }
                float2 p = i.uv * 2.0 - 1.0;
                float angle = atan2(p.y, p.x + 0.00001);
                float r = length(p);
                float border = .86 + .067 * sin(angle * 3.0 + .8) + .041 * sin(angle * 7.0);
                float fill = 1.0 - smoothstep(border - .21, border, r);
                if (_WetSurround > .5)
                {
                    float edge = border + .047 * sin(angle * 11.0 + 1.7);
                    float damp = 1.0 - smoothstep(.22, edge, r);
                    half strata = .84 + .16 * sin(i.positionWS.x * 17.1 + i.positionWS.z * 12.6 + .4 * sin(i.positionWS.z * 25.0));
                    return half4(.022, .031, .043, damp * strata * .41);
                }
                float rim = smoothstep(border - .20, border - .09, r) * fill;
                float d = length(p * float2(1.0, .71));
                float age = _ImpactAge;
                float wave = 0.0;
                if (age >= 0.0 && age < 1.55)
                {
                    float f = 1.0 - smoothstep(.32, 1.55, age);
                    float a = abs(d - (.035 + age * .54));
                    float b = abs(d - (.035 + max(0.0, age - .21) * .54));
                    wave = (exp(-a * a * 710.0) + .48 * smoothstep(.21, .33, age) * exp(-b * b * 880.0)) * f;
                }
                float w = .5 + .5 * sin(p.x * 5.0 + p.y * 12.0 + _Time.y * .73);
                half3 color = lerp(half3(.028, .041, .054), half3(.071, .086, .10), w * .46);
                color += half3(.022, .037, .051) * rim + half3(.15, .22, .285) * wave;
                float gleam = exp(-abs(p.x * .37 + p.y * .77 + .12) * 7.0) * (1.0 - smoothstep(.18, .81, r));
                color += half3(.11, .145, .18) * gleam;
                float3 sight = SafeNormalize(GetWorldSpaceViewDir(i.positionWS));
                half fresnel = pow(1.0 - saturate(sight.y), 3.0);
                half distant = smoothstep(-.24, .76, p.x) * (1.0 - smoothstep(.62,.91,abs(p.y)));
                float shimmer = .018 * sin(p.y * 12.0 + _Time.y * .56) + wave * .025;
                float2 reflectedUV = float2(.53 + p.y * .25 + shimmer, .39 - p.x * .19 + shimmer);
                half3 wall = SAMPLE_TEXTURE2D_LOD(_WallReflection,sampler_WallReflection,reflectedUV,4.7).rgb;
                half wallTone = dot(wall, half3(.2126,.7152,.0722));
                half reflection = distant * (.24 + .60 * fresnel);
                color = lerp(color, half3(.12,.165,.21) * (.63 + wallTone), reflection);
                return half4(color, fill * (.31 + rim * .055 + gleam * .15 + wave * .25 + reflection * .23));
            }
            ENDHLSL
        }
    }
}

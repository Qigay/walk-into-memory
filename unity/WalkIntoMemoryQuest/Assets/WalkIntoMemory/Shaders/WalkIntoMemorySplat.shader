// Quest splat shader.
// Projection is adapted from SplatXR (MIT, Princeton PSI Lab), which adapts
// GaussianSplats3D by Mark Kellogg (MIT). Reveal, edge, wind and reach are
// ported from this project's visionOS Metal shaders. Reveal noise and the
// Magic / Unroll / Twister motion follow Spark (MIT, World Labs).
Shader "WalkIntoMemory/Splat"
{
    Properties
    {
        _Transparency ("Transparency", Range(0, 1)) = 1
    }
    SubShader
    {
        Tags { "Queue" = "Transparent" "RenderType" = "Transparent" "IgnoreProjector" = "True" }
        ZWrite Off
        ZTest LEqual
        Cull Off
        Blend One OneMinusSrcAlpha

        Pass
        {
            CGPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #pragma target 3.5
            #include "UnityCG.cginc"

            struct appdata
            {
                float4 vertex : POSITION;
                float3 centerPos : TEXCOORD1;
                float3 color : TEXCOORD2;
                float opacity : TEXCOORD3;
                float3 cov0 : TEXCOORD5;
                float3 cov3 : TEXCOORD6;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct v2f
            {
                float4 vertex : SV_POSITION;
                float4 colorOpacity : TEXCOORD0;
                float2 local : TEXCOORD1;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            float _Transparency;
            float _RevealEnabled, _RevealProgress, _RevealStyle;
            float _RevealNoise, _RevealFront, _RevealSeed, _RevealTravel;
            float4 _RevealOrigin, _RevealDirection, _RevealUp;
            float _RevealNear, _RevealFar, _RevealLow, _RevealHigh, _RevealRadius;
            float _RevealQ[17];
            float _EdgeEnabled, _EdgeTime, _EdgeAmp, _EdgeWidth, _EdgeExp, _EdgeMix;
            float4 _EdgeM0, _EdgeM1, _EdgeM2, _EdgeT, _EdgeA, _EdgeBox;
            float4 _TouchA, _TouchB, _TouchAmount, _TouchUp;
            float _WindOn;
            float4 _Wind, _WindDir, _WindBox, _WindWater;

            float revealHash(float3 p)
            {
                p = frac(p * 0.3183099 + 0.1) * 17.0;
                return frac(p.x * p.y * p.z);
            }

            float revealNoise(float3 p)
            {
                float3 cell = floor(p);
                float3 f = frac(p);
                f = f * f * (3.0 - 2.0 * f);
                float x00 = lerp(revealHash(cell), revealHash(cell + float3(1, 0, 0)), f.x);
                float x10 = lerp(revealHash(cell + float3(0, 1, 0)), revealHash(cell + float3(1, 1, 0)), f.x);
                float x01 = lerp(revealHash(cell + float3(0, 0, 1)), revealHash(cell + float3(1, 0, 1)), f.x);
                float x11 = lerp(revealHash(cell + float3(0, 1, 1)), revealHash(cell + float3(1, 1, 1)), f.x);
                return lerp(lerp(x00, x10, f.y), lerp(x01, x11, f.y), f.z);
            }

            float3x3 revealRotation(float3 axis, float angle)
            {
                float c = cos(angle), s = sin(angle), t = 1.0 - c;
                float x = axis.x, y = axis.y, z = axis.z;
                return float3x3(
                    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
                    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
                    t * x * z - s * y, t * y * z + s * x, t * z * z + c);
            }

            void scaleCov(inout float3 c0, inout float3 c3, float g2)
            {
                c0 *= g2;
                c3 *= g2;
            }

            void rotateCov(inout float3 c0, inout float3 c3, float3 axis, float angle)
            {
                float3x3 R = revealRotation(axis, angle);
                float3x3 C = float3x3(c0.x, c0.y, c0.z, c0.y, c3.x, c3.y, c0.z, c3.y, c3.z);
                float3x3 M = mul(mul(R, C), transpose(R));
                c0 = float3(M[0][0], M[0][1], M[0][2]);
                c3 = float3(M[1][1], M[1][2], M[2][2]);
            }

            float quantile(float d)
            {
                if (d >= _RevealQ[16]) return 1.0;
                if (d <= _RevealQ[0]) return 0.0;
                [unroll]
                for (int i = 0; i < 16; i++)
                {
                    float a = _RevealQ[i];
                    float b = _RevealQ[i + 1];
                    if (d <= b) return (float(i) + saturate((d - a) / max(1e-5, b - a))) / 16.0;
                }
                return 1.0;
            }

            void applyReveal(inout float3 pos, inout float3 c0, inout float3 c3, inout float alpha)
            {
                float progress = saturate(_RevealProgress);
                if (_RevealEnabled < 0.5 || progress >= 0.999) return;
                if (progress <= 0.001) { alpha = 0.0; return; }
                float3 origin = _RevealOrigin.xyz;
                float3 forward = _RevealDirection.xyz;
                float3 up = _RevealUp.xyz;
                float3 p = pos;
                if (_RevealStyle < 1.5)
                {
                    float pct = quantile(dot(p - origin, forward));
                    float regional = revealNoise(p * _RevealNoise);
                    float grain = revealHash(p * 73.19 + float3(3.1, 7.2, 1.7));
                    float arrival = clamp(pct * 0.68 + 0.055 * regional + 0.025 * grain, 0.0, 1.0 - 0.24);
                    float ph = saturate((progress - arrival) / 0.24);
                    if (ph <= 0.0) { alpha = 0.0; return; }
                    if (ph >= 1.0) return;
                    float e = ph * ph * ph * (ph * (ph * 6.0 - 15.0) + 10.0);
                    float g = lerp(0.12, 1.0, e);
                    alpha *= smoothstep(0.0, 0.55, ph);
                    float3 drift = float3(revealHash(p * 47.31 + float3(1.8, 8.3, 2.4)),
                                          revealHash(p * 59.73 + float3(6.4, 2.1, 9.5)), grain) * 2.0 - 1.0;
                    float rem = 1.0 - e;
                    pos = p + (0.35 * drift + 0.65 * forward - 0.25 * up) * _RevealTravel * rem * rem;
                    scaleCov(c0, c3, g * g);
                    return;
                }
                float3 center = origin + forward * (0.5 * (_RevealNear + _RevealFar)) + up * (0.5 * (_RevealLow + _RevealHigh));
                float3 q = p - center;
                float height = dot(q, up);
                float3 radial = q - up * height;
                float radius = max(0.001, _RevealRadius);
                float radialPhase = saturate(length(radial) / radius);
                float heightPhase = saturate((dot(p - origin, up) - _RevealLow) / max(0.001, _RevealHigh - _RevealLow));
                float grain = revealHash(p * 73.19 + float3(3.1, 7.2, 1.7));
                float3 scatter = float3(grain, revealHash(p * 47.31 + float3(1.8, 8.3, 2.4)), revealHash(p * 59.73 + float3(6.4, 2.1, 9.5))) * 2.0 - 1.0;
                float opacity = 1.0;
                float growth = 1.0;
                float angle = 0.0;
                float3 position = p;
                if (_RevealStyle < 2.5)
                {
                    float3 right = cross(up, forward);
                    if (dot(right, right) < 0.0001) right = cross(up, abs(up.x) < 0.9 ? float3(1, 0, 0) : float3(0, 0, 1));
                    right = normalize(right);
                    float3 tangent = normalize(cross(right, up));
                    float angular = atan2(dot(radial, right), dot(radial, tangent)) / (2.0 * 3.14159265) + 0.5;
                    opacity = smoothstep(angular * 0.20, angular * 0.20 + 0.03, progress);
                    float phase = saturate((progress - 0.18 - radialPhase * 0.58) / 0.24);
                    growth = smoothstep(0.0, 1.0, phase);
                    float border = abs((progress - 0.18) / 0.58 - radialPhase);
                    float3 bounded = q * min(1.0, radius / max(length(q), 0.001));
                    position -= bounded * (0.20 * exp(-20.0 * border) * (1.0 - growth));
                    position += scatter * _RevealTravel * 2.0 * (1.0 - growth);
                }
                else
                {
                    float arrival = _RevealStyle < 3.5
                        ? heightPhase * 0.70 + grain * 0.03
                        : radialPhase * 0.68 + grain * 0.04;
                    float phase = saturate((progress - arrival) / max(0.04, _RevealFront));
                    if (phase <= 0.0) { alpha = 0.0; return; }
                    if (phase >= 1.0) return;
                    opacity = smoothstep(0.0, 0.12, phase);
                    if (_RevealStyle < 3.5)
                    {
                        growth = smoothstep(0.25, 1.0, phase);
                        angle = (heightPhase * 8.0 - 4.0) * 3.14159265 * exp(-3.0 * phase) * (1.0 - phase);
                        position = center + mul(revealRotation(up, angle), q) * lerp(0.2, 1.0, smoothstep(0.0, 1.0, phase));
                    }
                    else
                    {
                        float s = smoothstep(0.0, 1.0, phase);
                        float rise = pow(s, 0.5 + 2.0 * grain);
                        float h = max(0.25, _RevealHigh - _RevealLow);
                        float y = lerp(-h * 0.65, height, rise);
                        float3 r = radial * lerp(0.5, 1.0, rise);
                        angle = progress * 8.0 * (1.0 - s) * 0.2 + (y / h) * 20.0 * (1.0 - s) * exp(-length(r) / radius);
                        position = center + mul(revealRotation(up, angle), r) + up * y;
                        growth = pow(s, 12.0);
                    }
                }
                alpha *= opacity;
                float remaining = 1.0 - growth;
                float seed = _RevealSeed * _RevealSeed * remaining * remaining;
                if (_RevealStyle >= 2.5) rotateCov(c0, c3, up, angle);
                scaleCov(c0, c3, growth * growth);
                c0.x += seed;
                c3.x += seed;
                c3.z += seed;
                pos = position;
            }

            bool edgeScreen(float3 p, out float X, out float Y, out float depth)
            {
                depth = dot(_EdgeM2.xyz, p) + _EdgeT.z;
                X = 0.0;
                Y = 0.0;
                if (depth < 0.05) return false;
                float px = dot(_EdgeM0.xyz, p) + _EdgeT.x;
                float py = dot(_EdgeM1.xyz, p) + _EdgeT.y;
                X = _EdgeA.x * px / depth + _EdgeA.y;
                Y = _EdgeA.z * py / depth + _EdgeA.w;
                return true;
            }

            float edgeProfile(float a, float edge, float w, float nn)
            {
                float s = clamp((edge - 0.005 - w * 0.18 * (nn + 1.0) - a) / w, 0.0, 1.0);
                float g = s * s * (3.0 - 2.0 * s);
                return g * (2.0 - g);
            }

            void applyEdge(inout float3 color, inout float alpha, float3 p)
            {
                if (_EdgeEnabled < 0.5) return;
                float X, Y, depth;
                if (!edgeScreen(p, X, Y, depth)) return;
                float mixv = saturate(_EdgeMix);
                float w = lerp(_EdgeExp, _EdgeWidth, mixv);
                float wy = w * _EdgeA.z / max(_EdgeA.x, 1e-3);
                float breath = 0.5 + 0.5 * sin(_EdgeTime * (2.0 * 3.14159265 / 6.0));
                float edge = 1.0 - _EdgeAmp * breath * mixv;
                float ax = abs(X), ay = abs(Y);
                if (ax < edge - 0.01 - 1.37 * w && ay < edge - 0.01 - 1.37 * wy) return;
                float n1 = revealNoise(float3(X * 1.7, Y * 1.7, 0.05 * _EdgeTime));
                float n2 = revealNoise(float3(X * 4.3 + 3.7, Y * 4.3 + 1.3, 0.09 * _EdgeTime + 5.0));
                float nn = (0.7 * n1 + 0.3 * n2) * 2.0 - 1.0;
                float f = edgeProfile(ax, edge, w, nn) * edgeProfile(ay, edge, wy, nn);
                float bx = min(smoothstep(_EdgeBox.x - 0.08, _EdgeBox.x, X), 1.0 - smoothstep(_EdgeBox.y, _EdgeBox.y + 0.08, X));
                float by = min(smoothstep(_EdgeBox.z - 0.08, _EdgeBox.z, Y), 1.0 - smoothstep(_EdgeBox.w, _EdgeBox.w + 0.08, Y));
                f = max(f, bx * by * mixv);
                if (f >= 0.999) return;
                if (mixv > 0.001) color *= lerp(1.0, f, mixv);
                alpha *= lerp(f, sqrt(f), mixv);
            }

            void applyWind(inout float3 pos, inout float3 color, float3 p)
            {
                if (_WindOn < 0.5 || _Wind.y <= 0.001 || _EdgeEnabled < 0.5) return;
                float X, Y, depth;
                if (!edgeScreen(p, X, Y, depth) || depth < 0.3) return;
                float h = _Wind.z + _Wind.w * p.y;
                float leafy = smoothstep(0.0, 0.07, color.g - 0.5 * (color.r + color.b));
                float wTree = smoothstep(1.2, 4.0, h) * lerp(0.35, 1.0, leafy);
                float wBush = leafy * smoothstep(0.25, 1.0, h) * 0.8;
                float wGrass = leafy * (1.0 - smoothstep(0.3, 0.8, h)) * 0.3;
                float w = max(wTree, max(wBush, wGrass));
                float sx = min(smoothstep(_WindBox.x - 0.06, _WindBox.x, X), 1.0 - smoothstep(_WindBox.y, _WindBox.y + 0.06, X));
                float sy = min(smoothstep(_WindBox.z - 0.06, _WindBox.z, Y), 1.0 - smoothstep(_WindBox.w, _WindBox.w + 0.06, Y));
                float sz = 1.0 - smoothstep(_WindDir.w - 1.0, _WindDir.w + 1.0, depth);
                w *= 1.0 - sx * sy * sz;
                float t = _Wind.x;
                if (w > 0.002)
                {
                    float A = _Wind.y * min(0.25, 0.012 + 0.0035 * depth) * w;
                    float phase = revealNoise(p * 0.6) * 6.2831853;
                    float2 dir = _WindDir.xy;
                    float gust = 0.55 + 0.45 * revealNoise(float3(t * 0.23, 3.1, 7.7));
                    float wave = revealNoise(float3(p.x * 0.12 - t * 0.9 * dir.x, p.z * 0.12 - t * 0.9 * dir.y, 1.3));
                    float sway = 0.5 * sin(t * 1.7 + phase) + 0.25 * sin(t * 2.9 + phase * 1.7)
                               + 0.5 * (revealNoise(p * 0.9 + float3(0.0, t * 0.7, 0.0)) - 0.5);
                    float flutter = 0.15 * leafy * sin(t * 6.0 + revealHash(p * 37.0) * 6.2831853);
                    float m = gust * (0.6 * sway + 0.8 * (wave - 0.35));
                    pos += A * float3(dir.x * m + flutter, 0.25 * sin(t * 4.1 + phase * 3.0) * leafy, dir.y * m);
                }
                float wx = min(smoothstep(_WindWater.x - 0.05, _WindWater.x, X), 1.0 - smoothstep(_WindWater.y, _WindWater.y + 0.05, X));
                float wy = min(smoothstep(_WindWater.z - 0.03, _WindWater.z, Y), 1.0 - smoothstep(_WindWater.w, _WindWater.w + 0.03, Y));
                float water = wx * wy * (1.0 - leafy) * (1.0 - smoothstep(0.15, 0.6, h)) * (1.0 - sx * sy * sz);
                if (_WindDir.z > 0.0 && water > 0.01)
                {
                    float r = revealNoise(float3(p.x * 2.5 + t * 0.4, p.z * 4.0 - t * 0.6, t * 0.3));
                    color *= 1.0 + _WindDir.z * _Wind.y * water * (r - 0.5) * 2.0;
                }
            }

            float touchFactor(float3 p, float3 center, float radius, float amount, float feather, float time)
            {
                if (amount <= 0.001 || radius <= 0.0) return 0.0;
                float d = length(p - center);
                float fw = max(radius * feather, 1e-3);
                if (d > radius + 1.5 * fw) return 0.0;
                float n = revealNoise(p * (2.5 / radius) + float3(0.0, time * 0.15, 0.0)) - 0.5;
                return amount * (1.0 - smoothstep(radius - fw, radius + fw, d + n * fw * 1.6));
            }

            void applyTouch(inout float3 pos, inout float3 c0, inout float3 c3, inout float alpha, float3 p)
            {
                float time = _TouchAmount.w;
                float ka = touchFactor(p, _TouchA.xyz, _TouchA.w, _TouchAmount.x, _TouchAmount.z, time);
                float kb = touchFactor(p, _TouchB.xyz, _TouchB.w, _TouchAmount.y, _TouchAmount.z, time);
                float k = max(ka, kb);
                if (k <= 0.001) return;
                float3 c = ka >= kb ? _TouchA.xyz : _TouchB.xyz;
                float3 outDir = p - c;
                float len = length(outDir);
                outDir = len > 1e-4 ? outDir / len : float3(0, 0, 0);
                float3 up = _TouchUp.xyz;
                float3 jitter = float3(revealHash(p * 41.3), revealHash(p * 53.7 + 2.1), revealHash(p * 67.9 + 5.3)) * 2.0 - 1.0;
                float3 drift = normalize(outDir * 0.6 + up * 0.45 + jitter * 0.35 + float3(1e-4, 0, 0));
                float ease = k * k;
                pos += drift * (_TouchUp.w * ease * (0.6 + 0.4 * sin(time * 0.7 + revealHash(p * 13.1) * 6.2831853)));
                float shrink = 1.0 - 0.45 * ease;
                scaleCov(c0, c3, shrink * shrink);
                float fade = 1.0 - k;
                alpha *= fade * sqrt(fade);
            }

            v2f vert(appdata v)
            {
                UNITY_SETUP_INSTANCE_ID(v);
                v2f o;
                UNITY_INITIALIZE_OUTPUT(v2f, o);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.vertex = float4(0.0, 0.0, 2.0, 1.0);
                o.local = sqrt(8.0) * v.vertex.xy;
                o.colorOpacity = float4(0, 0, 0, 0);

                // Mesh stores Unity y-up. Effects run in the pipeline's y-down frame.
                float3 scene = float3(v.centerPos.x, -v.centerPos.y, v.centerPos.z);
                float3 c0 = float3(v.cov0.x, -v.cov0.y, v.cov0.z);
                float3 c3 = float3(v.cov3.x, -v.cov3.y, v.cov3.z);
                float3 pos = scene;
                float3 color = v.color;
                float alpha = v.opacity * _Transparency;
                float3 original = scene;
                applyReveal(pos, c0, c3, alpha);
                applyEdge(color, alpha, original);
                applyWind(pos, color, original);
                applyTouch(pos, c0, c3, alpha, original);
                if (alpha * 255.0 <= 1.0) return o;

                float3 unityCenter = float3(pos.x, -pos.y, pos.z);
                float3 uc0 = float3(c0.x, -c0.y, c0.z);
                float3 uc3 = float3(c3.x, -c3.y, c3.z);
                float4 worldCenter = mul(UNITY_MATRIX_M, float4(unityCenter, 1.0));
                float4 viewCenter = mul(UNITY_MATRIX_V, worldCenter);
                float4 clipCenter = mul(UNITY_MATRIX_P, viewCenter);
                float clip = 1.2 * clipCenter.w;
                if (clipCenter.z < -clip || clipCenter.x < -clip || clipCenter.x > clip || clipCenter.y < -clip || clipCenter.y > clip)
                    return o;

                float focal = 0.5 * _ScreenParams.y * unity_CameraProjection._m11;
                float3x3 MV = mul((float3x3)UNITY_MATRIX_V, (float3x3)UNITY_MATRIX_M);
                float invZ = 1.0 / viewCenter.z;
                float s = invZ * invZ;
                float3 J0 = float3(focal * invZ, 0.0, -(focal * viewCenter.x) * s);
                float3 J1 = float3(0.0, focal * invZ, -(focal * viewCenter.y) * s);
                float3 T0 = mul(J0, MV);
                float3 T1 = mul(J1, MV);
                float3x3 Vrk = float3x3(uc0.x, uc0.y, uc0.z, uc0.y, uc3.x, uc3.y, uc0.z, uc3.y, uc3.z);
                float3 VrkT0 = mul(Vrk, T0);
                float3 VrkT1 = mul(Vrk, T1);
                float a = dot(T0, VrkT0) + 0.3;
                float b = dot(T0, VrkT1);
                float d = dot(T1, VrkT1) + 0.3;
                float D = a * d - b * b;
                float traceOver2 = 0.5 * (a + d);
                float term2 = sqrt(max(0.1, traceOver2 * traceOver2 - D));
                float eigen1 = traceOver2 + term2;
                float eigen2 = traceOver2 - term2;
                if (eigen2 <= 0.0) return o;
                float2 eigenVector1 = normalize(float2(b, eigen1 - a));
                float2 eigenVector2 = float2(eigenVector1.y, -eigenVector1.x);
                float sqrt8 = sqrt(8.0);
                float2 basis1 = eigenVector1 * min(sqrt8 * sqrt(eigen1), 1024.0);
                float2 basis2 = eigenVector2 * min(sqrt8 * sqrt(eigen2), 1024.0);
                float pixelToView = viewCenter.z / focal;
                float2 viewOffset = (v.vertex.x * basis1 + v.vertex.y * basis2) * pixelToView;
                o.vertex = clipCenter
                    + UNITY_MATRIX_P._m00_m10_m20_m30 * viewOffset.x
                    + UNITY_MATRIX_P._m01_m11_m21_m31 * viewOffset.y;
                o.colorOpacity = float4(GammaToLinearSpace(saturate(color)), alpha);
                return o;
            }

            fixed4 frag(v2f i) : SV_Target
            {
                float A = dot(i.local, i.local);
                if (A > 8.0) discard;
                float opacity = exp(-0.5 * A) * i.colorOpacity.a;
                return fixed4(i.colorOpacity.rgb * opacity, opacity);
            }
            ENDCG
        }
    }
}

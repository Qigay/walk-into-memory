using UnityEngine;

namespace WalkIntoMemory.Quest
{
    /// <summary>
    /// Show/hide, immersion and reveal parameters shared by input and the splat shader.
    /// Timing matches the visionOS client: 3 s reveal, 1.5 s surround, 2 s edge.
    /// </summary>
    public sealed class MemorySession
    {
        public const double RevealDuration = 3.0;
        public const double SurroundDuration = 1.5;
        public const double EdgeDuration = 2.0;

        public bool editing = true;
        public bool revealed = true;
        public bool immersive;
        public double visibilityStart = double.NegativeInfinity;
        public float visibilityFrom = 1f;
        public int selectedStyle = 1;
        public int activeStyle = 1;
        public double immersionStart = double.NegativeInfinity;
        public float immersionFromSurround;
        public float immersionFromEdge;
        public string message = "Loading the sample scene…";
        public string gesture = "Preparing input…";

        public Vector4 touchA;
        public Vector4 touchB;
        public Vector2 touchAmount;
        public Vector3 touchUp = new Vector3(0f, -1f, 0f);
        public float touchDrift = 0.05f;
        public bool windOn;
        public float windLevel;

        public Vector3 revealOrigin;
        public Vector3 revealDirection = new Vector3(0f, 0f, 1f);
        public Vector3 revealUp = new Vector3(0f, -1f, 0f);
        public float revealNear;
        public float revealFar = 4f;
        public float revealLow = -1f;
        public float revealHigh = 1f;
        public float revealRadius = 2f;
        public readonly float[] revealQ = new float[17];

        public bool effects;
        public float[] edgeFrame;
        public SceneSidecar.Wind wind;
        public float cameraHeight = 1.6f;
        public bool placed;
        public int sourceCount;
        public int keptCount;

        public float Visibility(double now)
        {
            if (double.IsNegativeInfinity(visibilityStart)) return revealed ? 1f : 0f;
            float elapsed = Mathf.Clamp01((float)((now - visibilityStart) / RevealDuration));
            float eased = elapsed * elapsed * (3f - 2f * elapsed);
            return visibilityFrom + ((revealed ? 1f : 0f) - visibilityFrom) * eased;
        }

        public void SetVisibility(bool visible, double now)
        {
            visibilityFrom = Visibility(now);
            if (visibilityFrom <= 0.0001f || visibilityFrom >= 0.9999f)
                activeStyle = selectedStyle;
            visibilityStart = now;
            revealed = visible;
        }

        public (float surround, float edge) Immersion(double now)
        {
            float target = immersive ? 1f : 0f;
            if (double.IsNegativeInfinity(immersionStart)) return (target, target);
            float surround = immersionFromSurround + (target - immersionFromSurround) * Ease((now - immersionStart) / SurroundDuration);
            float edge = immersionFromEdge + (target - immersionFromEdge) * Ease((now - immersionStart) / EdgeDuration);
            return (surround, edge);
        }

        public void ToggleImmersion(double now)
        {
            var current = Immersion(now);
            immersionFromSurround = current.surround;
            immersionFromEdge = current.edge;
            immersive = !immersive;
            immersionStart = now;
        }

        public void SetStyle(int style, double now)
        {
            selectedStyle = Mathf.Clamp(style, 1, 4);
            float v = Visibility(now);
            if (v <= 0.001f || v >= 0.999f) activeStyle = selectedStyle;
            message = "Reveal: " + StyleName(selectedStyle);
        }

        public static string StyleName(int style) => style switch
        {
            1 => "Spread",
            2 => "Magic",
            3 => "Unroll",
            4 => "Twister",
            _ => "Spread",
        };

        public void CaptureReveal(SplatCloud cloud, Transform scene, Camera camera)
        {
            if (cloud == null || cloud.count == 0 || camera == null) return;
            Vector3 origin = ToScene(scene, camera.transform.position);
            Vector3 forward = ToSceneDir(scene, camera.transform.forward);
            Vector3 up = ToSceneDir(scene, Vector3.up);
            if (forward.sqrMagnitude < 1e-6f) forward = Vector3.forward;
            if (up.sqrMagnitude < 1e-6f) up = new Vector3(0f, -1f, 0f);
            revealOrigin = origin;
            revealDirection = forward.normalized;
            revealUp = up.normalized;

            int samples = Mathf.Min(4096, cloud.count);
            var depth = new float[samples];
            float low = float.PositiveInfinity, high = float.NegativeInfinity, radius = 0.05f;
            Vector3 center = origin + forward * 0.5f;
            for (int i = 0; i < samples; i++)
            {
                Vector3 p = cloud.scene[(i * cloud.count) / samples];
                depth[i] = Vector3.Dot(p - origin, revealDirection);
                float h = Vector3.Dot(p - origin, revealUp);
                if (h < low) low = h;
                if (h > high) high = h;
                Vector3 radial = p - center;
                radial -= revealUp * Vector3.Dot(radial, revealUp);
                float r = radial.magnitude;
                if (r > radius) radius = r;
            }
            System.Array.Sort(depth);
            for (int i = 0; i < 17; i++)
            {
                float t = (samples - 1) * (i / 16f);
                int a = Mathf.FloorToInt(t);
                int b = Mathf.Min(a + 1, samples - 1);
                revealQ[i] = Mathf.Lerp(depth[a], depth[b], t - a);
            }
            revealNear = depth[0];
            revealFar = depth[samples - 1];
            if (revealFar - revealNear < 0.05f) revealFar = revealNear + 0.05f;
            revealLow = float.IsInfinity(low) ? -1f : low;
            revealHigh = float.IsInfinity(high) ? 1f : high;
            revealRadius = Mathf.Max(0.2f, radius);
        }

        public static Vector3 ToScene(Transform scene, Vector3 world)
        {
            Vector3 local = scene.InverseTransformPoint(world);
            return new Vector3(local.x, -local.y, local.z);
        }

        public static Vector3 ToSceneDir(Transform scene, Vector3 worldDir)
        {
            Vector3 local = scene.InverseTransformDirection(worldDir);
            return new Vector3(local.x, -local.y, local.z);
        }

        static float Ease(double x)
        {
            float s = Mathf.Clamp01((float)x);
            return s * s * s * (s * (s * 6f - 15f) + 10f);
        }
    }
}

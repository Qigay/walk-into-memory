using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Rendering;

namespace WalkIntoMemory.Quest
{
    /// <summary>
    /// Draws a splat cloud with the same quad layout as SplatXR's BaseRenderer
    /// (4 vertices, center and covariance in UV channels) and a CPU distance sort.
    /// CPU sort is the Quest 3 path: Adreno GPU radix sorts in other Unity splat
    /// packages have corrupted the draw order. The shader adds this project's
    /// reveal, edge, wind and reach effects on top of that projection.
    /// </summary>
    [RequireComponent(typeof(MeshFilter), typeof(MeshRenderer))]
    public sealed class SplatSceneRenderer : MonoBehaviour
    {
        const float ResortDistance = 0.01f;
        const float MinResortInterval = 0.12f;

        public int drawBudget = SplatBudgets.Comfort;

        SplatCloud cloud;
        int[] active = System.Array.Empty<int>();
        int activeCount;
        Mesh mesh;
        Material material;
        Vector3[] quad;
        int[] indices;
        Vector3[] centers, colors, cov0, cov3;
        Vector4[] opacity;
        Task sortTask;
        bool sorting;
        int sortGeneration;
        int completedGeneration = -1;
        Vector3 sortedCamera;
        int sortedCount;
        Bounds sortedBounds;
        Vector3 lastSortCamera;
        Vector3 lastSortPosition;
        Quaternion lastSortRotation;
        Vector3 lastSortScale;
        float lastSortTime = -999f;
        bool meshReady;

        public int ActiveCount => activeCount;
        public SplatCloud Cloud => cloud;

        public void SetCloud(SplatCloud value)
        {
            cloud = value;
            sortGeneration++;
            SelectActive();
            ForceSort();
        }

        public void SetBudget(int budget)
        {
            drawBudget = Mathf.Clamp(budget, 1, SplatBudgets.Pipeline);
            if (cloud == null) return;
            sortGeneration++;
            SelectActive();
            ForceSort();
        }

        void Awake()
        {
            mesh = new Mesh { name = "WalkIntoMemory Splats", indexFormat = IndexFormat.UInt32 };
            mesh.MarkDynamic();
            GetComponent<MeshFilter>().sharedMesh = mesh;
            var renderer = GetComponent<MeshRenderer>();
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            renderer.lightProbeUsage = LightProbeUsage.Off;
            renderer.reflectionProbeUsage = ReflectionProbeUsage.Off;
            renderer.allowOcclusionWhenDynamic = false;
            renderer.motionVectorGenerationMode = MotionVectorGenerationMode.ForceNoMotion;

            var source = Resources.Load<Material>("WalkIntoMemorySplat");
            if (source != null) material = new Material(source);
            else
            {
                var shader = Shader.Find("WalkIntoMemory/Splat");
                if (shader == null)
                {
                    Debug.LogError("[WalkIntoMemory] Splat shader is missing. The scene cannot draw.");
                    return;
                }
                material = new Material(shader);
            }
            material.renderQueue = 3010;
            material.enableInstancing = true;
            renderer.sharedMaterial = material;
        }

        void OnDestroy()
        {
            if (mesh != null) Destroy(mesh);
            if (material != null) Destroy(material);
        }

        void SelectActive()
        {
            int keep = Mathf.Min(drawBudget, cloud.count);
            if (cloud.count <= keep)
            {
                if (active.Length < cloud.count) active = new int[cloud.count];
                for (int i = 0; i < cloud.count; i++) active[i] = i;
                activeCount = cloud.count;
                return;
            }
            var score = new float[cloud.count];
            var order = new int[cloud.count];
            for (int i = 0; i < cloud.count; i++)
            {
                Vector3 a = cloud.cov0[i];
                Vector3 b = cloud.cov3[i];
                score[i] = cloud.opacity[i] * Mathf.Sqrt(Mathf.Max(1e-8f, a.x + b.x + b.z));
                order[i] = i;
            }
            System.Array.Sort(score, order, Comparer.Instance);
            if (active.Length < keep) active = new int[keep];
            for (int i = 0; i < keep; i++) active[i] = order[i];
            activeCount = keep;
        }

        sealed class Comparer : System.Collections.Generic.IComparer<float>
        {
            public static readonly Comparer Instance = new Comparer();
            public int Compare(float x, float y) => y.CompareTo(x);
        }

        public void Tick(Camera camera, MemorySession session)
        {
            if (material == null || cloud == null || camera == null) return;
            ApplyUniforms(session);
            if (sorting)
            {
                if (sortTask != null && sortTask.IsCompleted)
                {
                    sorting = false;
                    bool failed = sortTask.IsFaulted;
                    if (failed)
                        Debug.LogError("[WalkIntoMemory] Splat sort failed: " + sortTask.Exception?.GetBaseException().Message);
                    else if (completedGeneration == sortGeneration)
                        Upload();
                    else if (cloud != null)
                    {
                        SelectActive();
                        ForceSort();
                    }
                    sortTask = null;
                }
                return;
            }
            if (NeedsSort(camera)) KickSort(camera);
        }

        void ForceSort()
        {
            lastSortTime = -999f;
        }

        bool NeedsSort(Camera camera)
        {
            if (!meshReady || activeCount == 0) return activeCount > 0;
            bool moved = transform.position != lastSortPosition || transform.rotation != lastSortRotation || transform.localScale != lastSortScale;
            if (moved) return Time.time - lastSortTime > MinResortInterval;
            return Time.time - lastSortTime > MinResortInterval
                   && (camera.transform.position - lastSortCamera).sqrMagnitude > ResortDistance * ResortDistance;
        }

        void KickSort(Camera camera)
        {
            EnsureBuffers(activeCount);
            int count = activeCount;
            int generation = sortGeneration;
            var subset = new int[count];
            System.Array.Copy(active, subset, count);
            var scene = cloud.scene;
            var color = cloud.color;
            var opac = cloud.opacity;
            var c0 = cloud.cov0;
            var c3 = cloud.cov3;
            Vector3 cameraPos = camera.transform.position;
            Matrix4x4 matrix = transform.localToWorldMatrix;
            var dstCenters = centers;
            var dstColors = colors;
            var dstOpacity = opacity;
            var dstCov0 = cov0;
            var dstCov3 = cov3;
            sorting = true;
            sortTask = Task.Run(() =>
            {
                var keys = new (int index, float dist)[count];
                for (int i = 0; i < count; i++)
                {
                    Vector3 s = scene[subset[i]];
                    Vector3 world = matrix.MultiplyPoint3x4(new Vector3(s.x, -s.y, s.z));
                    keys[i] = (subset[i], (world - cameraPos).sqrMagnitude);
                }
                System.Array.Sort(keys, (a, b) => b.dist.CompareTo(a.dist));
                Vector3 min = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
                Vector3 max = new Vector3(float.MinValue, float.MinValue, float.MinValue);
                for (int i = 0; i < count; i++)
                {
                    int src = keys[i].index;
                    Vector3 s = scene[src];
                    Vector3 local = new Vector3(s.x, -s.y, s.z);
                    min = Vector3.Min(min, local);
                    max = Vector3.Max(max, local);
                    Vector3 col = color[src];
                    float a = opac[src];
                    Vector3 ca = c0[src];
                    Vector3 cb = c3[src];
                    int bse = i * 4;
                    for (int k = 0; k < 4; k++)
                    {
                        dstCenters[bse + k] = local;
                        dstColors[bse + k] = col;
                        dstOpacity[bse + k] = new Vector4(a, 0f, 0f, 0f);
                        dstCov0[bse + k] = ca;
                        dstCov3[bse + k] = cb;
                    }
                }
                sortedCamera = cameraPos;
                sortedCount = count;
                sortedBounds = count == 0 ? new Bounds(Vector3.zero, Vector3.one) : new Bounds((min + max) * 0.5f, (max - min) + Vector3.one * 0.5f);
                completedGeneration = generation;
            });
        }

        void EnsureBuffers(int count)
        {
            int verts = count * 4;
            if (centers != null && centers.Length == verts) return;
            centers = new Vector3[verts];
            colors = new Vector3[verts];
            opacity = new Vector4[verts];
            cov0 = new Vector3[verts];
            cov3 = new Vector3[verts];
            quad = new Vector3[verts];
            indices = new int[count * 6];
            for (int i = 0; i < count; i++)
            {
                int v = i * 4;
                quad[v] = new Vector3(-1f, -1f, 0f);
                quad[v + 1] = new Vector3(1f, -1f, 0f);
                quad[v + 2] = new Vector3(-1f, 1f, 0f);
                quad[v + 3] = new Vector3(1f, 1f, 0f);
                int t = i * 6;
                indices[t] = v;
                indices[t + 1] = v + 2;
                indices[t + 2] = v + 1;
                indices[t + 3] = v + 2;
                indices[t + 4] = v + 3;
                indices[t + 5] = v + 1;
            }
            meshReady = false;
        }

        void Upload()
        {
            int count = sortedCount;
            if (quad == null || count * 4 != quad.Length) return;
            if (!meshReady)
            {
                mesh.Clear();
                mesh.indexFormat = IndexFormat.UInt32;
                mesh.SetVertices(quad);
                mesh.SetIndices(indices, MeshTopology.Triangles, 0, false);
                meshReady = true;
            }
            mesh.SetUVs(1, centers);
            mesh.SetUVs(2, colors);
            mesh.SetUVs(3, opacity);
            mesh.SetUVs(5, cov0);
            mesh.SetUVs(6, cov3);
            mesh.bounds = sortedBounds;
            lastSortCamera = sortedCamera;
            lastSortPosition = transform.position;
            lastSortRotation = transform.rotation;
            lastSortScale = transform.localScale;
            lastSortTime = Time.time;
        }

        void ApplyUniforms(MemorySession session)
        {
            double now = Time.realtimeSinceStartupAsDouble;
            float scale = Mathf.Max(0.001f, transform.lossyScale.x);
            float visibility = session.Visibility(now);
            var immersion = session.Immersion(now);
            material.SetFloat("_RevealEnabled", 1f);
            material.SetFloat("_RevealProgress", visibility);
            material.SetFloat("_RevealStyle", session.activeStyle);
            material.SetFloat("_RevealNoise", 1.3f * scale);
            material.SetFloat("_RevealFront", 0.24f);
            material.SetFloat("_RevealSeed", 0.003f / scale);
            material.SetFloat("_RevealTravel", 0.045f / scale);
            material.SetVector("_RevealOrigin", session.revealOrigin);
            material.SetVector("_RevealDirection", session.revealDirection);
            material.SetVector("_RevealUp", session.revealUp);
            material.SetFloat("_RevealNear", session.revealNear);
            material.SetFloat("_RevealFar", session.revealFar);
            material.SetFloat("_RevealLow", session.revealLow);
            material.SetFloat("_RevealHigh", session.revealHigh);
            material.SetFloat("_RevealRadius", session.revealRadius);
            material.SetFloatArray("_RevealQ", session.revealQ);
            material.SetFloat("_RevealQ", session.revealQ[0]);

            bool edge = session.effects && session.edgeFrame != null;
            material.SetFloat("_EdgeEnabled", edge ? 1f : 0f);
            if (edge)
            {
                float[] f = session.edgeFrame;
                material.SetVector("_EdgeM0", new Vector4(f[0], f[1], f[2], 0f));
                material.SetVector("_EdgeM1", new Vector4(f[3], f[4], f[5], 0f));
                material.SetVector("_EdgeM2", new Vector4(f[6], f[7], f[8], 0f));
                material.SetVector("_EdgeT", new Vector4(f[9], f[10], f[11], 0f));
                material.SetVector("_EdgeA", new Vector4(f[12], f[13], f[14], f[15]));
                material.SetVector("_EdgeBox", new Vector4(f[16], f[17], f[18], f[19]));
            }
            float time = (float)(now % 3600.0);
            material.SetFloat("_EdgeTime", time);
            material.SetFloat("_EdgeAmp", 0.015f);
            material.SetFloat("_EdgeWidth", 0.17f);
            material.SetFloat("_EdgeExp", 0.05f);
            material.SetFloat("_EdgeMix", edge ? immersion.edge : 0f);

            material.SetVector("_TouchA", session.touchA);
            material.SetVector("_TouchB", session.touchB);
            material.SetVector("_TouchAmount", new Vector4(session.touchAmount.x, session.touchAmount.y, 0.45f, time));
            material.SetVector("_TouchUp", new Vector4(session.touchUp.x, session.touchUp.y, session.touchUp.z, session.touchDrift));

            bool wind = edge && session.wind != null && session.windLevel > 0.001f;
            material.SetFloat("_WindOn", wind ? 1f : 0f);
            if (session.wind != null)
            {
                var w = session.wind;
                material.SetVector("_Wind", new Vector4(time, session.windLevel, w.ground, w.up));
                material.SetVector("_WindDir", new Vector4(0.96f, 0.28f, w.waterBox != null && w.waterBox.Length == 4 ? 0.08f : 0f, w.stillDepth));
                material.SetVector("_WindBox", new Vector4(w.stillBox[0], w.stillBox[1], w.stillBox[2], w.stillBox[3]));
                if (w.waterBox != null && w.waterBox.Length == 4)
                    material.SetVector("_WindWater", new Vector4(w.waterBox[0], w.waterBox[1], w.waterBox[2], w.waterBox[3]));
                else
                    material.SetVector("_WindWater", new Vector4(2f, 2f, 2f, 2f));
            }
        }
    }
}

using System;
using System.IO;
using System.IO.Compression;
using UnityEngine;

namespace WalkIntoMemory.Quest
{
    /// <summary>
    /// Pipeline sidecar (`walk-into-memory.scene` version 1) written next to each .spz.
    /// </summary>
    [Serializable]
    public class SceneSidecar
    {
        [Serializable]
        public class Wind
        {
            public float ground;
            public float up = -1f;
            public float[] stillBox;
            public float stillDepth;
            public float[] waterBox;
        }

        public string format;
        public int version;
        public float cameraHeight;
        public float[] edgeFrame;
        public Wind wind;

        public bool HasEdge => edgeFrame != null && edgeFrame.Length >= 24 && AllFinite(edgeFrame);
        public bool HasWind => HasEdge && wind != null && wind.stillBox != null && wind.stillBox.Length == 4;

        public static SceneSidecar TryParse(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try
            {
                var side = JsonUtility.FromJson<SceneSidecar>(json);
                if (side == null || side.version != 1) return null;
                return side;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[WalkIntoMemory] Sidecar ignored: " + e.Message);
                return null;
            }
        }

        static bool AllFinite(float[] values)
        {
            for (int i = 0; i < values.Length; i++)
                if (float.IsNaN(values[i]) || float.IsInfinity(values[i])) return false;
            return true;
        }
    }

    /// <summary>Gaussians in the pipeline's y-down camera frame, plus Unity-space covariance.</summary>
    public sealed class SplatCloud
    {
        public int count;
        public Vector3[] scene;
        public Vector3[] color;
        public float[] opacity;
        public Vector3[] cov0;
        public Vector3[] cov3;
        public SceneSidecar sidecar;
        public string sourceName;

        public bool Effects => sidecar != null && sidecar.HasEdge;
    }

    public static class SplatBudgets
    {
        public const int Pipeline = 560000;
        public const int Comfort = 200000;
        public const int Light = 80000;
        public const int ReadCap = 1500000;
    }

    /// <summary>
    /// Reads pipeline SPZ (the same layout as <c>pipeline/wim/spz.py</c>) and binary or ASCII 3DGS PLY.
    /// SPZ comes back y-down / z-forward. Covariance is stored after the Y flip into Unity's y-up frame.
    /// </summary>
    public static class SplatFile
    {
        const float SH0 = 0.28209479177387814f;

        public static SplatCloud Load(byte[] data, string extension, int keepBudget, SceneSidecar sidecar, string name)
        {
            if (data == null || data.Length < 16) throw new InvalidDataException("Scene file is empty.");
            keepBudget = Mathf.Clamp(keepBudget, 1, SplatBudgets.Pipeline);
            string ext = (extension ?? "").ToLowerInvariant();
            if (ext == ".spz") return FromRaw(ReadSpz(data), keepBudget, sidecar, name);
            if (ext == ".ply") return FromRaw(ReadPly(data), keepBudget, sidecar, name);
            if (ext == ".splat" || ext == ".sog")
                throw new NotSupportedException(ext + " is not loaded on Quest in this client. Export .spz or .ply with the pipeline.");
            throw new NotSupportedException("Unsupported scene type " + ext + ". Use .spz or .ply.");
        }

        struct Raw
        {
            public int count;
            public Vector3[] scene;
            public Vector3[] color;
            public float[] opacity;
            public Vector3[] scale;
            public Vector4[] rot; // xyzw
        }

        static SplatCloud FromRaw(Raw raw, int keepBudget, SceneSidecar sidecar, string name)
        {
            int n = raw.count;
            var score = new float[n];
            var order = new int[n];
            int alive = 0;
            for (int i = 0; i < n; i++)
            {
                float a = raw.opacity[i];
                if (a < 1f / 255f) continue;
                Vector3 s = raw.scale[i];
                if (s.x < 1e-6f && s.y < 1e-6f && s.z < 1e-6f) continue;
                score[alive] = a * (s.x + s.y + s.z);
                order[alive] = i;
                alive++;
            }
            if (alive == 0) throw new InvalidDataException("No visible Gaussians in " + name);
            if (alive > keepBudget)
            {
                Array.Sort(score, order, 0, alive, ComparerDesc.Instance);
                alive = keepBudget;
            }

            var cloud = new SplatCloud
            {
                count = alive,
                scene = new Vector3[alive],
                color = new Vector3[alive],
                opacity = new float[alive],
                cov0 = new Vector3[alive],
                cov3 = new Vector3[alive],
                sidecar = sidecar,
                sourceName = name,
            };
            for (int i = 0; i < alive; i++)
            {
                int src = order[i];
                cloud.scene[i] = raw.scene[src];
                cloud.color[i] = raw.color[src];
                cloud.opacity[i] = raw.opacity[src];
                Vector4 q = raw.rot[src];
                CovUnity(raw.scale[src], q, out cloud.cov0[i], out cloud.cov3[i]);
            }
            return cloud;
        }

        sealed class ComparerDesc : System.Collections.Generic.IComparer<float>
        {
            public static readonly ComparerDesc Instance = new ComparerDesc();
            public int Compare(float x, float y) => y.CompareTo(x);
        }

        static void CovUnity(Vector3 scale, Vector4 q, out Vector3 c0, out Vector3 c3)
        {
            float w = q.w, x = q.x, y = q.y, z = q.z;
            float n2 = w * w + x * x + y * y + z * z;
            if (n2 < 1e-12f) { w = 1f; x = y = z = 0f; n2 = 1f; }
            float inv = 1f / Mathf.Sqrt(n2);
            w *= inv; x *= inv; y *= inv; z *= inv;
            float xx = x * x, yy = y * y, zz = z * z;
            float xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
            float r00 = 1f - 2f * (yy + zz), r01 = 2f * (xy - wz), r02 = 2f * (xz + wy);
            float r10 = 2f * (xy + wz), r11 = 1f - 2f * (xx + zz), r12 = 2f * (yz - wx);
            float r20 = 2f * (xz - wy), r21 = 2f * (yz + wx), r22 = 1f - 2f * (xx + yy);
            float s0 = scale.x * scale.x, s1 = scale.y * scale.y, s2 = scale.z * scale.z;
            float cxx = r00 * r00 * s0 + r01 * r01 * s1 + r02 * r02 * s2;
            float cxy = r00 * r10 * s0 + r01 * r11 * s1 + r02 * r12 * s2;
            float cxz = r00 * r20 * s0 + r01 * r21 * s1 + r02 * r22 * s2;
            float cyy = r10 * r10 * s0 + r11 * r11 * s1 + r12 * r12 * s2;
            float cyz = r10 * r20 * s0 + r11 * r21 * s1 + r12 * r22 * s2;
            float czz = r20 * r20 * s0 + r21 * r21 * s1 + r22 * r22 * s2;
            // Y reflection into Unity: negate the xy and yz terms.
            c0 = new Vector3(cxx, -cxy, cxz);
            c3 = new Vector3(cyy, -cyz, czz);
        }

        static Raw ReadSpz(byte[] compressed)
        {
            byte[] raw = Gunzip(compressed);
            if (raw.Length < 16 || U32(raw, 0) != 0x5053474E) throw new InvalidDataException("Not an SPZ file.");
            int version = U32(raw, 4);
            int n = U32(raw, 8);
            int sh = raw[12];
            int fb = raw[13];
            if (version != 2) throw new InvalidDataException("Unsupported SPZ version " + version + " (this client reads version 2).");
            if (n <= 0 || n > SplatBudgets.ReadCap)
                throw new InvalidDataException($"SPZ has {n} Gaussians. This Quest client reads at most {SplatBudgets.ReadCap:N0} and draws at most {SplatBudgets.Pipeline:N0}. Re-export with --target {SplatBudgets.Pipeline}.");
            int shCoeffs = sh switch { 0 => 0, 1 => 3, 2 => 8, 3 => 15, _ => -1 };
            if (shCoeffs < 0) throw new InvalidDataException("Unsupported SPZ spherical-harmonic degree " + sh);
            int need = 16 + n * (9 + 1 + 3 + 3 + 3);
            if (raw.Length < need) throw new InvalidDataException("SPZ file is truncated.");
            if (sh != 0)
                Debug.LogWarning("[WalkIntoMemory] SPZ has SH degree " + sh + ". Quest rendering uses the base color only.");

            var rawCloud = NewRaw(n);
            int off = 16;
            float denom = Mathf.Pow(2f, fb);
            for (int i = 0; i < n; i++)
            {
                int x = S24(raw, off); int y = S24(raw, off + 3); int z = S24(raw, off + 6);
                off += 9;
                // Pipeline reader: stored right-up-back, returned y-down / z-forward.
                rawCloud.scene[i] = new Vector3(x / denom, -(y / denom), -(z / denom));
            }
            for (int i = 0; i < n; i++) rawCloud.opacity[i] = raw[off++] / 255f;
            for (int i = 0; i < n; i++)
            {
                float r = (raw[off] / 255f - 0.5f) / 0.15f;
                float g = (raw[off + 1] / 255f - 0.5f) / 0.15f;
                float b = (raw[off + 2] / 255f - 0.5f) / 0.15f;
                off += 3;
                rawCloud.color[i] = new Vector3(Mathf.Clamp01(0.5f + SH0 * r), Mathf.Clamp01(0.5f + SH0 * g), Mathf.Clamp01(0.5f + SH0 * b));
            }
            for (int i = 0; i < n; i++)
            {
                float sx = Mathf.Exp(raw[off] / 16f - 10f);
                float sy = Mathf.Exp(raw[off + 1] / 16f - 10f);
                float sz = Mathf.Exp(raw[off + 2] / 16f - 10f);
                off += 3;
                rawCloud.scale[i] = new Vector3(sx, sy, sz);
            }
            for (int i = 0; i < n; i++)
            {
                float rx = raw[off] / 127.5f - 1f;
                float ry = raw[off + 1] / 127.5f - 1f;
                float rz = raw[off + 2] / 127.5f - 1f;
                off += 3;
                float w = Mathf.Sqrt(Mathf.Clamp01(1f - (rx * rx + ry * ry + rz * rz)));
                // Undo the writer's y/z flip: quat (w, rx, -ry, -rz).
                rawCloud.rot[i] = new Vector4(rx, -ry, -rz, w);
            }
            return rawCloud;
        }

        static Raw ReadPly(byte[] data)
        {
            int headerEnd = FindHeaderEnd(data);
            if (headerEnd < 0) throw new InvalidDataException("PLY header is missing end_header.");
            string header = System.Text.Encoding.ASCII.GetString(data, 0, headerEnd);
            bool binary = header.Contains("binary_little_endian");
            bool ascii = header.Contains("format ascii");
            if (header.Contains("binary_big_endian"))
                throw new InvalidDataException("Big-endian PLY is not supported. Re-export little-endian.");
            if (!binary && !ascii) throw new InvalidDataException("PLY format is not ASCII or binary little-endian.");

            var elements = new System.Collections.Generic.List<PlyElement>();
            PlyElement current = null;
            foreach (string rawLine in header.Split('\n'))
            {
                string line = rawLine.Trim('\r').Trim();
                if (line.StartsWith("element "))
                {
                    string[] p = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    current = new PlyElement { name = p[1], count = int.Parse(p[2]) };
                    elements.Add(current);
                }
                else if (line.StartsWith("property ") && current != null)
                {
                    if (line.StartsWith("property list"))
                        throw new InvalidDataException("PLY list properties are not supported in this Quest reader.");
                    string[] p = line.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                    current.props.Add(new PlyProp { type = p[1], name = p[2] });
                }
            }
            int vertexIndex = elements.FindIndex(e => e.name == "vertex");
            if (vertexIndex < 0) throw new InvalidDataException("PLY has no vertex element.");
            var vertex = elements[vertexIndex];
            if (vertex.count <= 0 || vertex.count > SplatBudgets.ReadCap)
                throw new InvalidDataException($"PLY has {vertex.count} vertices. This Quest client reads at most {SplatBudgets.ReadCap:N0} and draws at most {SplatBudgets.Pipeline:N0}.");

            int[] map = new int[14];
            for (int i = 0; i < map.Length; i++) map[i] = -1;
            string[] wanted = { "x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3" };
            for (int i = 0; i < vertex.props.Count; i++)
            {
                int slot = Array.IndexOf(wanted, vertex.props[i].name);
                if (slot >= 0) map[slot] = i;
            }
            for (int i = 0; i < wanted.Length; i++)
                if (map[i] < 0) throw new InvalidDataException("PLY is missing 3DGS property " + wanted[i]);

            var rawCloud = NewRaw(vertex.count);
            if (binary)
            {
                int cursor = headerEnd;
                for (int e = 0; e < vertexIndex; e++) cursor += elements[e].count * elements[e].Stride;
                int stride = vertex.Stride;
                if (cursor + (long)vertex.count * stride > data.Length)
                    throw new InvalidDataException("PLY vertex block is truncated.");
                var vals = new float[vertex.props.Count];
                for (int i = 0; i < vertex.count; i++)
                {
                    int at = cursor;
                    for (int p = 0; p < vertex.props.Count; p++)
                        vals[p] = ReadProp(data, ref at, vertex.props[p].type);
                    cursor += stride;
                    FillPlyRow(rawCloud, i, vals, map);
                }
            }
            else
            {
                string body = System.Text.Encoding.ASCII.GetString(data, headerEnd, data.Length - headerEnd);
                var lines = body.Split('\n');
                int line = 0;
                for (int e = 0; e < vertexIndex; e++) line += elements[e].count;
                for (int i = 0; i < vertex.count; i++)
                {
                    while (line < lines.Length && lines[line].Trim().Length == 0) line++;
                    if (line >= lines.Length) throw new InvalidDataException("ASCII PLY ended early.");
                    string[] parts = lines[line++].Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                    var vals = new float[vertex.props.Count];
                    for (int p = 0; p < vals.Length && p < parts.Length; p++)
                        float.TryParse(parts[p], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out vals[p]);
                    FillPlyRow(rawCloud, i, vals, map);
                }
            }
            return rawCloud;
        }

        static void FillPlyRow(Raw raw, int i, float[] v, int[] map)
        {
            raw.scene[i] = new Vector3(v[map[0]], v[map[1]], v[map[2]]);
            float r = v[map[3]], g = v[map[4]], b = v[map[5]];
            raw.color[i] = new Vector3(Mathf.Clamp01(0.5f + SH0 * r), Mathf.Clamp01(0.5f + SH0 * g), Mathf.Clamp01(0.5f + SH0 * b));
            float o = v[map[6]];
            raw.opacity[i] = 1f / (1f + Mathf.Exp(-Mathf.Clamp(o, -30f, 30f)));
            raw.scale[i] = new Vector3(Mathf.Exp(v[map[7]]), Mathf.Exp(v[map[8]]), Mathf.Exp(v[map[9]]));
            raw.rot[i] = new Vector4(v[map[11]], v[map[12]], v[map[13]], v[map[10]]);
        }

        static Raw NewRaw(int n)
        {
            return new Raw
            {
                count = n,
                scene = new Vector3[n],
                color = new Vector3[n],
                opacity = new float[n],
                scale = new Vector3[n],
                rot = new Vector4[n],
            };
        }

        sealed class PlyElement
        {
            public string name;
            public int count;
            public readonly System.Collections.Generic.List<PlyProp> props = new System.Collections.Generic.List<PlyProp>();
            public int Stride
            {
                get
                {
                    int s = 0;
                    foreach (var p in props) s += PropSize(p.type);
                    return s;
                }
            }
        }

        struct PlyProp { public string type, name; }

        static int PropSize(string type) => type switch
        {
            "float" or "float32" => 4,
            "double" or "float64" => 8,
            "uchar" or "uint8" => 1,
            "char" or "int8" => 1,
            "short" or "int16" => 2,
            "ushort" or "uint16" => 2,
            "int" or "int32" => 4,
            "uint" or "uint32" => 4,
            _ => throw new InvalidDataException("Unsupported PLY property type " + type),
        };

        static float ReadProp(byte[] data, ref int at, string type)
        {
            float value;
            switch (type)
            {
                case "float":
                case "float32":
                    value = BitConverter.ToSingle(data, at); at += 4; break;
                case "double":
                case "float64":
                    value = (float)BitConverter.ToDouble(data, at); at += 8; break;
                case "uchar":
                case "uint8":
                    value = data[at]; at += 1; break;
                case "char":
                case "int8":
                    value = (sbyte)data[at]; at += 1; break;
                default:
                    value = BitConverter.ToInt32(data, at); at += PropSize(type); break;
            }
            return value;
        }

        static int FindHeaderEnd(byte[] data)
        {
            var marker = System.Text.Encoding.ASCII.GetBytes("end_header");
            for (int i = 0; i + marker.Length + 1 < data.Length; i++)
            {
                bool match = true;
                for (int k = 0; k < marker.Length; k++) if (data[i + k] != marker[k]) { match = false; break; }
                if (!match) continue;
                int end = i + marker.Length;
                if (end < data.Length && data[end] == '\r') end++;
                if (end < data.Length && data[end] == '\n') end++;
                return end;
            }
            return -1;
        }

        static byte[] Gunzip(byte[] data)
        {
            using var input = new MemoryStream(data);
            using var gz = new GZipStream(input, CompressionMode.Decompress);
            using var output = new MemoryStream();
            gz.CopyTo(output);
            return output.ToArray();
        }

        static int U32(byte[] d, int o) => d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24);

        static int S24(byte[] d, int o)
        {
            int p = d[o] | (d[o + 1] << 8) | (d[o + 2] << 16);
            if ((p & 0x800000) != 0) p -= 0x1000000;
            return p;
        }
    }
}

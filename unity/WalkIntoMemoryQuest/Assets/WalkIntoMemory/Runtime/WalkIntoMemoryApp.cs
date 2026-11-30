using System;
using System.Collections;
using System.IO;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.XR;
using UnityEngine.Networking;
using UnityEngine.UI;

namespace WalkIntoMemory.Quest
{
    /// <summary>
    /// Quest 3 / 3S client. Loads a pipeline .spz or .ply plus its JSON sidecar,
    /// draws it with the SplatXR-style renderer, and runs the photo gestures.
    /// </summary>
    public sealed class WalkIntoMemoryApp : MonoBehaviour
    {
        static readonly int[] Budgets = { SplatBudgets.Light, SplatBudgets.Comfort, SplatBudgets.Pipeline };

        MemorySession session;
        MemoryGestures gestures;
        QuestRig rig;
        SplatSceneRenderer splats;
        Transform sceneRoot;
        Text hud;
        int budgetIndex = 1;
        bool wasEdit, wasHide, wasImmerse, wasWind, wasBudget, wasFlip, wasStyle;
        bool wasDigit1, wasDigit2, wasDigit3, wasDigit4;
        SplatCloud loaded;

        void Awake()
        {
            session = new MemorySession();
            gestures = new MemoryGestures();
            var rigGo = new GameObject("Quest Rig");
            rig = rigGo.AddComponent<QuestRig>();
            rig.Build();

            var sceneGo = new GameObject("Splat Scene");
            sceneRoot = sceneGo.transform;
            splats = sceneGo.AddComponent<SplatSceneRenderer>();
            splats.drawBudget = Budgets[budgetIndex];
            BuildHud();
            StartCoroutine(LoadRoutine());
        }

        void Update()
        {
            if (rig.Camera == null) return;
            rig.TickFlyCamera();
            double now = Time.realtimeSinceStartupAsDouble;
            PollShortcuts(now);
            TryPlace(now);
            QuestInput.Read(out HandSample left, out HandSample right);
            gestures.Tick(session, sceneRoot, rig.Camera, left, right, now);
            var immersion = session.Immersion(now);
            if (!session.immersive)
            {
                rig.SetPassthrough(true);
                rig.SetFade(0f);
            }
            else
            {
                rig.SetFade(immersion.surround);
                if (immersion.surround >= 0.999f) rig.SetPassthrough(false);
            }
            splats.Tick(rig.Camera, session);
            if (hud != null)
            {
                hud.text = session.message + "\n" + session.gesture
                    + $"\n{splats.ActiveCount:N0} drawn / {session.keptCount:N0} kept"
                    + $"  ·  budget {splats.drawBudget:N0}  ·  {MemorySession.StyleName(session.selectedStyle)}"
                    + (session.immersive ? "  ·  full immersion" : "  ·  mixed reality");
            }
        }

        void TryPlace(double now)
        {
            if (session.placed || loaded == null) return;
            var cam = rig.Camera.transform;
            bool ready = !rig.XrActive || cam.position.y > 0.25f || Time.unscaledTime > 1.2f;
            if (!ready) return;
            Vector3 forward = cam.forward;
            forward.y = 0f;
            if (forward.sqrMagnitude < 1e-4f) forward = Vector3.forward;
            forward.Normalize();
            float y = session.effects ? session.cameraHeight : cam.position.y;
            sceneRoot.SetPositionAndRotation(new Vector3(cam.position.x, y, cam.position.z), Quaternion.LookRotation(forward, Vector3.up));
            session.placed = true;
            session.CaptureReveal(loaded, sceneRoot, rig.Camera);
            session.message = session.effects
                ? "Standing in the photo. Pinch both hands to place it, then X or E to lock."
                : "Scene loaded without a sidecar. Edge, wind and reach are off.";
        }

        void PollShortcuts(double now)
        {
            var keyboard = Keyboard.current;
            if (Edge((keyboard != null && keyboard.eKey.isPressed) || ControllerDown(true, c => c.primaryButton), ref wasEdit))
            {
                session.editing = !session.editing;
                session.message = session.editing
                    ? "Edit mode · pinch with both hands to move, rotate and scale."
                    : "Placement locked · pinch once to gather the scene away.";
            }
            if (Edge(keyboard != null && keyboard.vKey.isPressed, ref wasHide))
            {
                session.SetVisibility(!session.revealed, now);
                session.CaptureReveal(loaded, sceneRoot, rig.Camera);
                session.message = session.revealed ? "Scene appearing…" : "Scene gathering away…";
            }
            if (Edge(keyboard != null && keyboard.iKey.isPressed, ref wasImmerse))
            {
                session.ToggleImmersion(now);
                session.message = session.immersive ? "Immersion on." : "Mixed reality on.";
            }
            if (Edge(keyboard != null && keyboard.fKey.isPressed, ref wasWind))
                gestures.RequestWind();
            if (Edge((keyboard != null && keyboard.bKey.isPressed) || ControllerDown(false, c => c.secondaryButton), ref wasBudget))
            {
                budgetIndex = (budgetIndex + 1) % Budgets.Length;
                splats.SetBudget(Budgets[budgetIndex]);
                session.message = "Draw budget " + Budgets[budgetIndex].ToString("N0") + " (cap 560,000).";
            }
            if (Edge(keyboard != null && keyboard.gKey.isPressed, ref wasFlip))
            {
                sceneRoot.rotation = Quaternion.Euler(180f, 0f, 0f) * sceneRoot.rotation;
                session.message = "Turned the scene 180° around X.";
            }
            if (Edge(ControllerDown(true, c => c.secondaryButton), ref wasStyle))
                session.SetStyle(session.selectedStyle % 4 + 1, now);
            if (Edge(keyboard != null && keyboard.digit1Key.isPressed, ref wasDigit1)) session.SetStyle(1, now);
            if (Edge(keyboard != null && keyboard.digit2Key.isPressed, ref wasDigit2)) session.SetStyle(2, now);
            if (Edge(keyboard != null && keyboard.digit3Key.isPressed, ref wasDigit3)) session.SetStyle(3, now);
            if (Edge(keyboard != null && keyboard.digit4Key.isPressed, ref wasDigit4)) session.SetStyle(4, now);
        }

        static bool Edge(bool down, ref bool was)
        {
            bool pressed = down && !was;
            was = down;
            return pressed;
        }

        static bool ControllerDown(bool left, Func<XRController, UnityEngine.InputSystem.Controls.ButtonControl> button)
        {
            var usage = left ? UnityEngine.InputSystem.CommonUsages.LeftHand : UnityEngine.InputSystem.CommonUsages.RightHand;
            foreach (var device in InputSystem.devices)
            {
                if (device is XRController controller && controller.usages.Contains(usage))
                {
                    var control = button(controller);
                    if (control != null && control.isPressed) return true;
                }
            }
            return false;
        }

        IEnumerator LoadRoutine()
        {
            string path = SceneLocator.Choose();
            session.message = "Loading " + Path.GetFileName(path) + "…";
            byte[] bytes = null;
            string error = null;
            yield return ReadBytes(path, (data, fail) => { bytes = data; error = fail; });
            if (bytes == null)
            {
                session.message = "Could not read a scene. " + error;
                yield break;
            }
            string jsonPath = Path.ChangeExtension(path, ".json");
            string json = null;
            yield return ReadText(jsonPath, text => json = text);
            var sidecar = SceneSidecar.TryParse(json);
            string ext = Path.GetExtension(path);
            string name = Path.GetFileName(path);
            SplatCloud cloud = null;
            Exception failure = null;
            var task = Task.Run(() =>
            {
                try { cloud = SplatFile.Load(bytes, ext, SplatBudgets.Pipeline, sidecar, name); }
                catch (Exception e) { failure = e; }
            });
            while (!task.IsCompleted) yield return null;
            if (failure != null || cloud == null)
            {
                session.message = "Scene failed: " + (failure != null ? failure.Message : "empty");
                Debug.LogError("[WalkIntoMemory] " + session.message);
                yield break;
            }
            loaded = cloud;
            session.keptCount = cloud.count;
            session.sourceCount = cloud.count;
            session.effects = cloud.Effects;
            session.edgeFrame = cloud.sidecar != null ? cloud.sidecar.edgeFrame : null;
            session.wind = cloud.sidecar != null && cloud.sidecar.HasWind ? cloud.sidecar.wind : null;
            if (cloud.sidecar != null && cloud.sidecar.cameraHeight > 0.2f)
                session.cameraHeight = cloud.sidecar.cameraHeight;
            splats.SetCloud(cloud);
            session.CaptureReveal(cloud, sceneRoot, rig.Camera);
            string sidecarNote = session.effects ? "sidecar on" : "no sidecar";
            session.message = $"Loaded {cloud.count:N0} Gaussians ({sidecarNote}).";
            Debug.Log($"[WalkIntoMemory] {session.message} from {path}");
        }

        void BuildHud()
        {
            var canvasGo = new GameObject("Status");
            canvasGo.transform.SetParent(rig.Camera.transform, false);
            canvasGo.transform.localPosition = new Vector3(0f, -0.22f, 1.05f);
            canvasGo.transform.localRotation = Quaternion.identity;
            canvasGo.transform.localScale = Vector3.one * 0.0011f;
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.WorldSpace;
            var rect = canvasGo.GetComponent<RectTransform>();
            rect.sizeDelta = new Vector2(980f, 280f);
            var textGo = new GameObject("Label");
            textGo.transform.SetParent(canvasGo.transform, false);
            var label = textGo.AddComponent<Text>();
            label.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (label.font == null) label.font = Resources.GetBuiltinResource<Font>("Arial.ttf");
            label.fontSize = 28;
            label.color = new Color(0.93f, 0.95f, 0.92f, 0.92f);
            label.alignment = TextAnchor.MiddleCenter;
            label.horizontalOverflow = HorizontalWrapMode.Wrap;
            label.verticalOverflow = VerticalWrapMode.Overflow;
            var labelRect = label.rectTransform;
            labelRect.anchorMin = Vector2.zero;
            labelRect.anchorMax = Vector2.one;
            labelRect.offsetMin = new Vector2(16f, 8f);
            labelRect.offsetMax = new Vector2(-16f, -8f);
            hud = label;
        }

        static IEnumerator ReadBytes(string path, Action<byte[], string> done)
        {
            if (string.IsNullOrEmpty(path)) { done(null, "no path"); yield break; }
            if (path.Contains("://"))
            {
                using var req = UnityWebRequest.Get(path);
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success) done(null, req.error);
                else done(req.downloadHandler.data, null);
            }
            else if (!File.Exists(path)) done(null, "missing " + path);
            else done(File.ReadAllBytes(path), null);
        }

        static IEnumerator ReadText(string path, Action<string> done)
        {
            if (string.IsNullOrEmpty(path)) { done(null); yield break; }
            if (path.Contains("://"))
            {
                using var req = UnityWebRequest.Get(path);
                yield return req.SendWebRequest();
                done(req.result == UnityWebRequest.Result.Success ? req.downloadHandler.text : null);
            }
            else done(File.Exists(path) ? File.ReadAllText(path) : null);
        }
    }

    public static class SceneLocator
    {
        public static string Choose()
        {
            try
            {
                string dir = Path.Combine(Application.persistentDataPath, "Scenes");
                Directory.CreateDirectory(dir);
                string note = Path.Combine(dir, "scene.txt");
                if (File.Exists(note))
                {
                    string name = File.ReadAllText(note).Trim();
                    string chosen = Path.Combine(dir, name);
                    if (File.Exists(chosen)) return chosen;
                }
                string best = null;
                DateTime bestTime = DateTime.MinValue;
                foreach (string file in Directory.GetFiles(dir))
                {
                    string ext = Path.GetExtension(file).ToLowerInvariant();
                    if (ext != ".spz" && ext != ".ply") continue;
                    var time = File.GetLastWriteTimeUtc(file);
                    if (best == null || time > bestTime) { best = file; bestTime = time; }
                }
                if (best != null) return best;
            }
            catch (Exception e)
            {
                Debug.LogWarning("[WalkIntoMemory] Scene folder: " + e.Message);
            }
            return Path.Combine(Application.streamingAssetsPath, "Scenes/sample.spz");
        }
    }
}

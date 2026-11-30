using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.XR;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.Management;
using Unity.XR.CoreUtils;

namespace WalkIntoMemory.Quest
{
    /// <summary>
    /// Floor-level OpenXR origin, passthrough camera, and an editor fly camera.
    /// Passthrough uses AR Foundation's camera background (Unity OpenXR: Meta).
    /// Full immersion turns that background off after the surround fade.
    /// </summary>
    public sealed class QuestRig : MonoBehaviour
    {
        public Camera Camera { get; private set; }
        public bool XrActive { get; private set; }
        public bool PassthroughOn { get; private set; } = true;

        ARCameraBackground background;
        Renderer fadeRenderer;
        Material fadeMaterial;
        float yaw;
        float pitch;

        public void Build()
        {
            var originGo = new GameObject("XR Origin");
            var origin = originGo.AddComponent<XROrigin>();
            var offset = new GameObject("Camera Offset");
            offset.transform.SetParent(originGo.transform, false);

            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            camGo.transform.SetParent(offset.transform, false);
            Camera = camGo.AddComponent<Camera>();
            Camera.clearFlags = CameraClearFlags.SolidColor;
            Camera.backgroundColor = new Color(0.07f, 0.08f, 0.09f, 1f);
            Camera.nearClipPlane = 0.05f;
            Camera.farClipPlane = 80f;
            camGo.AddComponent<AudioListener>();

            var driver = camGo.AddComponent<TrackedPoseDriver>();
            var position = new InputAction("head-position", InputActionType.Value, "<XRHMD>/centerEyePosition");
            var rotation = new InputAction("head-rotation", InputActionType.Value, "<XRHMD>/centerEyeRotation");
            position.Enable();
            rotation.Enable();
            driver.positionInput = new InputActionProperty(position);
            driver.rotationInput = new InputActionProperty(rotation);

            origin.CameraFloorOffsetObject = offset;
            origin.Camera = Camera;
            origin.RequestedTrackingOriginMode = XROrigin.TrackingOriginMode.Floor;
            origin.CameraYOffset = 1.6f;

            var fadeGo = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            fadeGo.name = "Immersion Fade";
            fadeGo.transform.SetParent(camGo.transform, false);
            fadeGo.transform.localScale = Vector3.one * 30f;
            Destroy(fadeGo.GetComponent<Collider>());
            fadeRenderer = fadeGo.GetComponent<Renderer>();
            var fadeShader = Shader.Find("WalkIntoMemory/Fade");
            fadeMaterial = fadeShader != null ? new Material(fadeShader) : new Material(Shader.Find("Sprites/Default"));
            fadeMaterial.color = new Color(0f, 0f, 0f, 0f);
            fadeRenderer.sharedMaterial = fadeMaterial;
            fadeRenderer.enabled = false;

#if UNITY_ANDROID && !UNITY_EDITOR
            var session = new GameObject("AR Session");
            session.AddComponent<ARSession>();
            camGo.AddComponent<ARCameraManager>();
            background = camGo.AddComponent<ARCameraBackground>();
            SetPassthrough(true);
#else
            Camera.transform.position = new Vector3(0f, 1.55f, 0f);
#endif
        }

        public void SetPassthrough(bool on)
        {
            PassthroughOn = on;
            if (background != null) background.enabled = on;
            if (Camera == null) return;
            Camera.clearFlags = CameraClearFlags.SolidColor;
            if (Application.platform == RuntimePlatform.Android && !Application.isEditor)
                Camera.backgroundColor = on ? new Color(0f, 0f, 0f, 0f) : Color.black;
            else
                Camera.backgroundColor = on ? new Color(0.07f, 0.08f, 0.09f, 1f) : Color.black;
        }

        public void SetFade(float alpha)
        {
            if (fadeRenderer == null) return;
            alpha = Mathf.Clamp01(alpha);
            fadeRenderer.enabled = alpha > 0.001f;
            if (fadeMaterial != null) fadeMaterial.color = new Color(0f, 0f, 0f, alpha);
        }

        public void TickFlyCamera()
        {
            XrActive = XRGeneralSettings.Instance != null &&
                       XRGeneralSettings.Instance.Manager != null &&
                       XRGeneralSettings.Instance.Manager.activeLoader != null;
            if (XrActive || Camera == null) return;
            var mouse = Mouse.current;
            var keyboard = Keyboard.current;
            if (mouse != null && mouse.rightButton.isPressed)
            {
                Vector2 delta = mouse.delta.ReadValue();
                yaw += delta.x * 0.12f;
                pitch = Mathf.Clamp(pitch - delta.y * 0.12f, -80f, 80f);
                Camera.transform.rotation = Quaternion.Euler(pitch, yaw, 0f);
            }
            if (keyboard == null) return;
            Vector3 move = Vector3.zero;
            if (keyboard.wKey.isPressed) move += Camera.transform.forward;
            if (keyboard.sKey.isPressed) move -= Camera.transform.forward;
            if (keyboard.dKey.isPressed) move += Camera.transform.right;
            if (keyboard.aKey.isPressed) move -= Camera.transform.right;
            if (keyboard.spaceKey.isPressed) move += Vector3.up;
            if (keyboard.qKey.isPressed) move += Vector3.down;
            if (move.sqrMagnitude > 0f)
                Camera.transform.position += move.normalized * (2.2f * Time.deltaTime);
        }
    }
}

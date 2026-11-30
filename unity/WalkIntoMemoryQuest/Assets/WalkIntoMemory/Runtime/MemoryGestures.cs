using UnityEngine;
using UnityEngine.InputSystem;
using UnityEngine.InputSystem.XR;
using UnityEngine.XR.Hands;

namespace WalkIntoMemory.Quest
{
    public struct HandSample
    {
        public bool present;
        public Vector3 pinchPos;
        public float gap;
        public float curl;
        public bool reach;
        public Vector3 reachPos;
    }

    /// <summary>
    /// Ports the visionOS pinch, two-hand grab, reach and fist rules onto Quest hands,
    /// with controller triggers and grips as a fallback when a hand is not tracked.
    /// </summary>
    public sealed class MemoryGestures
    {
        const float PinchEngage = 0.035f;
        const float PinchRelease = 0.055f;
        const float TapRelease = 0.045f;
        const double DoublePinchWindow = 0.45;
        const float MinSpan = 0.12f;
        const float MinScale = 0.1f;
        const float MaxScale = 10f;
        const double Damping = 0.025;
        const double MaxGap = 0.15;

        bool leftPinching, rightPinching, pinchArmed = true, rightTapDown, rightSinglePending;
        double rightTapFirst = double.NaN;
        bool lastEditing = true;
        Grab grab;

        readonly bool[] fistHeld = new bool[2];
        readonly double[] fistHold = new double[2];
        readonly bool[] fistArmed = { true, true };
        double windClock = double.NaN;
        double windOnSince;
        float windProgress;
        bool windOn;
        ulong windRequest;

        readonly float[] touchHold = new float[2];
        readonly float[] touchAmount = new float[2];
        readonly float[] touchGrowth = new float[2];
        readonly float[] touchRadius = new float[2];
        readonly Vector3[] touchCenter = new Vector3[2];
        readonly double[] touchLastPinch = new double[2];
        double touchClock = double.NaN;

        public ulong WindRequests => windRequest;

        public void RequestWind() => windRequest++;

        public void Tick(MemorySession session, Transform sceneRoot, Camera camera, HandSample left, HandSample right, double now)
        {
            if (session.editing != lastEditing)
            {
                lastEditing = session.editing;
                grab = null;
                pinchArmed = false;
            }

            bool leftFist = left.present && left.curl >= 0f && left.curl < 0.62f;
            bool rightFist = right.present && right.curl >= 0f && right.curl < 0.62f;
            bool haveLeft = left.present && !leftFist;
            bool haveRight = right.present && !rightFist;
            if (haveLeft)
                leftPinching = left.gap < (leftPinching ? PinchRelease : PinchEngage);
            else leftPinching = false;
            if (haveRight)
                rightPinching = right.gap < (rightPinching ? PinchRelease : PinchEngage);
            else rightPinching = false;
            if (!leftPinching && !rightPinching) pinchArmed = true;

            if (!session.editing && !double.IsNegativeInfinity(session.visibilityStart) &&
                now - session.visibilityStart >= MemorySession.RevealDuration)
            {
                session.visibilityStart = double.NegativeInfinity;
                session.visibilityFrom = session.revealed ? 1f : 0f;
                session.message = session.revealed ? "Scene is here." : "Scene is gathered away.";
            }

            bool singleDue = false;
            if (!double.IsNaN(rightTapFirst) && now - rightTapFirst > DoublePinchWindow)
            {
                rightTapFirst = double.NaN;
                singleDue = rightSinglePending;
                rightSinglePending = false;
            }
            bool tapDown = haveRight && right.gap < (rightTapDown ? TapRelease : PinchEngage);
            if (tapDown && !rightTapDown && !leftPinching && session.keptCount > 0)
            {
                if (!double.IsNaN(rightTapFirst))
                {
                    rightTapFirst = double.NaN;
                    rightSinglePending = false;
                    session.ToggleImmersion(now);
                    session.message = session.immersive
                        ? "Immersion: the room fades, then the view goes fully virtual."
                        : "Mixed reality: passthrough is back.";
                }
                else
                {
                    rightTapFirst = now;
                    rightSinglePending = !session.editing && pinchArmed;
                }
            }
            rightTapDown = tapDown;

            bool immediate = pinchArmed && leftPinching;
            if (!session.editing && session.keptCount > 0 && (immediate || singleDue))
            {
                session.SetVisibility(!session.revealed, now);
                var loaded = sceneRoot != null ? sceneRoot.GetComponent<SplatSceneRenderer>() : null;
                if (camera != null && loaded != null) session.CaptureReveal(loaded.Cloud, sceneRoot, camera);
                session.message = session.revealed ? "Scene appearing…" : "Scene gathering away…";
                pinchArmed = false;
            }

            if (session.editing && session.keptCount > 0 && leftPinching && rightPinching && haveLeft && haveRight)
            {
                Vector3 mid = (left.pinchPos + right.pinchPos) * 0.5f;
                float distance = Vector3.Distance(left.pinchPos, right.pinchPos);
                Vector3 direction = (right.pinchPos - left.pinchPos) / Mathf.Max(distance, 1e-5f);
                if (distance >= MinSpan)
                {
                    if (grab != null)
                    {
                        double dt = now - grab.time;
                        if (dt > 0 && dt < MaxGap)
                        {
                            float factor = 1f - Mathf.Exp((float)(-dt / Damping));
                            float targetScale = Mathf.Clamp(grab.startScale * distance / grab.distance, MinScale, MaxScale);
                            Quaternion targetOri = Quaternion.FromToRotation(grab.startDirection, direction) * grab.startOrientation;
                            grab.filteredMid += (mid - grab.filteredMid) * factor;
                            grab.filteredScale += (targetScale - grab.filteredScale) * factor;
                            grab.filteredOri = Quaternion.Slerp(grab.filteredOri, targetOri, factor);
                            grab.time = now;
                            sceneRoot.localScale = Vector3.one * grab.filteredScale;
                            sceneRoot.rotation = grab.filteredOri;
                            Vector3 offset = sceneRoot.rotation * (grab.localPivot * grab.filteredScale);
                            sceneRoot.position = grab.filteredMid - offset;
                            session.gesture = "Holding · move, rotate and scale with both hands.";
                        }
                        else grab = null;
                    }
                    else
                    {
                        grab = new Grab
                        {
                            distance = distance,
                            localPivot = sceneRoot.InverseTransformPoint(mid),
                            startScale = sceneRoot.localScale.x,
                            startDirection = direction,
                            startOrientation = sceneRoot.rotation,
                            filteredMid = mid,
                            filteredScale = sceneRoot.localScale.x,
                            filteredOri = sceneRoot.rotation,
                            time = now,
                        };
                    }
                }
                else
                {
                    grab = null;
                    session.gesture = "Move your hands a little further apart, then pinch.";
                }
            }
            else
            {
                grab = null;
                session.gesture = session.editing
                    ? "Edit mode · pinch both hands to move, rotate and scale. X or E locks."
                    : session.revealed
                        ? "Viewing · pinch once to hide. Right hand twice: mixed reality / full immersion."
                        : "Hidden · pinch once to bring the scene back.";
            }

            UpdateTouch(session, sceneRoot, camera, left, right, leftFist, rightFist, now);
            UpdateWind(session, left, right, now);
        }

        void UpdateWind(MemorySession session, HandSample left, HandSample right, double now)
        {
            float dt = (float)Mathf.Clamp((float)(now - (double.IsNaN(windClock) ? now : windClock)), 0f, 0.1f);
            windClock = now;
            bool available = session.effects && session.wind != null;
            bool toggle = false;
            if (windRequest != sessionWindSeen)
            {
                sessionWindSeen = windRequest;
                if (available) toggle = true;
                else session.message = "Wind needs the scene's .json sidecar.";
            }
            var hands = new[] { left, right };
            for (int i = 0; i < 2; i++)
            {
                if (!hands[i].present || hands[i].curl < 0f) { fistHeld[i] = false; fistHold[i] = 0; continue; }
                fistHeld[i] = hands[i].curl < (fistHeld[i] ? 0.7f : 0.55f);
                if (fistHeld[i])
                {
                    fistHold[i] += dt;
                    if (fistArmed[i] && fistHold[i] >= 0.3 && available && session.revealed)
                    {
                        fistArmed[i] = false;
                        toggle = true;
                    }
                    else if (fistArmed[i] && fistHold[i] >= 0.3 && !available)
                    {
                        fistArmed[i] = false;
                        session.message = "Wind needs the scene's .json sidecar.";
                    }
                }
                else
                {
                    fistHold[i] = 0;
                    fistArmed[i] = true;
                }
            }
            if (!available) { windOn = false; windProgress = 0f; }
            if (toggle)
            {
                windOn = !windOn;
                if (windOn) windOnSince = now;
                session.message = windOn ? "The wind picks up." : "The wind settles.";
            }
            if (windOn && now - windOnSince > 14.0) windOn = false;
            windProgress = windOn ? Mathf.Min(1f, windProgress + dt / 1.5f) : Mathf.Max(0f, windProgress - dt / 3f);
            float p = windProgress;
            float level = p * p * (3f - 2f * p);
            if (windOn)
            {
                float x = (float)(now - windOnSince - 1.2) / 0.6f;
                level *= 1f + 0.35f * Mathf.Exp(-x * x);
            }
            session.windOn = windOn;
            session.windLevel = level;
        }

        ulong sessionWindSeen;

        void UpdateTouch(MemorySession session, Transform sceneRoot, Camera camera, HandSample left, HandSample right, bool leftFist, bool rightFist, double now)
        {
            float dt = Mathf.Clamp((float)(now - (double.IsNaN(touchClock) ? now : touchClock)), 0f, 0.1f);
            touchClock = now;
            bool active = session.effects && session.revealed && camera != null && sceneRoot != null;
            float scale = Mathf.Max(sceneRoot != null ? sceneRoot.lossyScale.x : 1f, 1e-3f);
            var hands = new[] { left, right };
            var fists = new[] { leftFist, rightFist };
            var cloud = sceneRoot != null ? sceneRoot.GetComponent<SplatSceneRenderer>()?.Cloud : null;
            for (int i = 0; i < 2; i++)
            {
                Vector3 target = default;
                bool hit = false;
                float depth = 0f;
                if (active && hands[i].present && hands[i].reach && !fists[i] && hands[i].curl > 0.62f)
                {
                    if (hands[i].gap < 0.045f) touchLastPinch[i] = now;
                    Vector3 head = camera.transform.position;
                    Vector3 fwd = camera.transform.forward;
                    Vector3 toHand = hands[i].reachPos - head;
                    float along = Vector3.Dot(toHand, fwd);
                    bool pinchedRecently = now - touchLastPinch[i] < 0.8;
                    if (hands[i].gap > 0.06f && along > 0.33f && !pinchedRecently && cloud != null)
                    {
                        Vector3 local = MemorySession.ToScene(sceneRoot, hands[i].reachPos);
                        Vector3 dir = MemorySession.ToSceneDir(sceneRoot, toHand.normalized);
                        Vector3 headLocal = MemorySession.ToScene(sceneRoot, head);
                        float near = 0.3f / scale;
                        float best = float.PositiveInfinity;
                        bool touching = false;
                        int samples = Mathf.Min(4096, cloud.count);
                        for (int s = 0; s < samples; s++)
                        {
                            Vector3 q = cloud.scene[(s * cloud.count) / samples];
                            Vector3 v = q - local;
                            if (v.sqrMagnitude < near * near) { touching = true; break; }
                            float t = Vector3.Dot(v, dir);
                            if (t > 0f && t < best && (v - dir * t).magnitude < 0.08f * t + 0.05f / scale) best = t;
                        }
                        if (touching) { target = local; hit = true; }
                        else if (!float.IsInfinity(best)) { target = local + dir * best; hit = true; }
                        if (hit) depth = Vector3.Distance(headLocal, target);
                    }
                }
                if (hit)
                {
                    touchHold[i] += dt;
                    if (touchAmount[i] < 0.003f) touchCenter[i] = target;
                    else touchCenter[i] += (target - touchCenter[i]) * (1f - Mathf.Exp(-dt / 0.25f));
                    if (touchHold[i] > 0.3f)
                    {
                        touchAmount[i] += (1f - touchAmount[i]) * (1f - Mathf.Exp(-dt / 1f));
                        touchGrowth[i] = Mathf.Min(1f, touchGrowth[i] + dt / 6f);
                    }
                    float g = touchGrowth[i];
                    touchRadius[i] = Mathf.Max((0.15f + 0.2f * g) / scale, depth * (0.04f + 0.08f * g));
                }
                else
                {
                    touchHold[i] = 0f;
                    touchAmount[i] *= Mathf.Exp(-dt / 1f);
                    touchGrowth[i] *= Mathf.Exp(-dt / 2f);
                    if (touchAmount[i] < 0.003f) { touchAmount[i] = 0f; touchGrowth[i] = 0f; }
                }
            }
            session.touchA = new Vector4(touchCenter[0].x, touchCenter[0].y, touchCenter[0].z, touchRadius[0]);
            session.touchB = new Vector4(touchCenter[1].x, touchCenter[1].y, touchCenter[1].z, touchRadius[1]);
            session.touchAmount = new Vector2(touchAmount[0], touchAmount[1]);
            if (sceneRoot != null)
            {
                Vector3 up = MemorySession.ToSceneDir(sceneRoot, Vector3.up);
                session.touchUp = up.sqrMagnitude > 1e-8f ? up.normalized : new Vector3(0f, -1f, 0f);
                session.touchDrift = 0.05f / scale;
            }
        }

        sealed class Grab
        {
            public float distance;
            public Vector3 localPivot;
            public float startScale;
            public Vector3 startDirection;
            public Quaternion startOrientation;
            public Vector3 filteredMid;
            public float filteredScale;
            public Quaternion filteredOri;
            public double time;
        }
    }

    public static class QuestInput
    {
        static readonly System.Collections.Generic.List<XRHandSubsystem> Hands = new System.Collections.Generic.List<XRHandSubsystem>();

        public static void Read(out HandSample left, out HandSample right)
        {
            left = default;
            right = default;
            SubsystemManager.GetSubsystems(Hands);
            XRHandSubsystem hands = null;
            for (int i = 0; i < Hands.Count; i++)
                if (Hands[i].running) { hands = Hands[i]; break; }
            if (hands != null)
            {
                FillHand(hands.leftHand, ref left);
                FillHand(hands.rightHand, ref right);
            }
            FillController(CommonUsages.LeftHand, ref left);
            FillController(CommonUsages.RightHand, ref right);
            FillKeyboard(ref left, ref right);
        }

        static void FillHand(XRHand hand, ref HandSample sample)
        {
            if (!hand.isTracked) return;
            if (!TryJoint(hand, XRHandJointID.ThumbTip, out Vector3 thumb) ||
                !TryJoint(hand, XRHandJointID.IndexTip, out Vector3 index)) return;
            sample.present = true;
            sample.pinchPos = (thumb + index) * 0.5f;
            sample.gap = Vector3.Distance(thumb, index);
            sample.curl = Curl(hand);
            if (TryJoint(hand, XRHandJointID.MiddleProximal, out Vector3 knuckle) &&
                TryJoint(hand, XRHandJointID.MiddleTip, out Vector3 middle))
            {
                sample.reach = true;
                sample.reachPos = knuckle * 0.5f + index * 0.25f + middle * 0.25f;
            }
        }

        static void FillController(UnityEngine.InputSystem.Utilities.InternedString usage, ref HandSample sample)
        {
            if (sample.present) return;
            XRController controller = null;
            foreach (var device in InputSystem.devices)
            {
                if (device is XRController candidate && candidate.usages.Contains(usage))
                {
                    controller = candidate;
                    break;
                }
            }
            if (controller == null || controller.isTracked == null || !controller.isTracked.isPressed) return;
            float trigger = controller.trigger != null ? controller.trigger.ReadValue() : 0f;
            float grip = controller.grip != null ? controller.grip.ReadValue() : 0f;
            sample.present = true;
            sample.pinchPos = controller.devicePosition != null ? controller.devicePosition.ReadValue() : Vector3.zero;
            sample.gap = 0.08f - trigger * 0.065f;
            sample.curl = grip > 0.7f ? 0.4f : 0.95f;
            sample.reach = false;
        }

        static void FillKeyboard(ref HandSample left, ref HandSample right)
        {
            var keyboard = Keyboard.current;
            if (keyboard == null || (left.present && right.present)) return;
            var cam = Camera.main;
            if (cam == null) return;
            Vector3 origin = cam.transform.position + cam.transform.forward * 0.45f;
            if (!left.present && keyboard.leftCtrlKey.isPressed)
            {
                left.present = true;
                left.pinchPos = origin - cam.transform.right * 0.14f;
                left.gap = 0.02f;
                left.curl = 0.95f;
            }
            if (!right.present && keyboard.rightCtrlKey.isPressed)
            {
                right.present = true;
                right.pinchPos = origin + cam.transform.right * 0.14f;
                right.gap = 0.02f;
                right.curl = 0.95f;
            }
        }

        static bool TryJoint(XRHand hand, XRHandJointID id, out Vector3 position)
        {
            if (hand.GetJoint(id).TryGetPose(out Pose pose))
            {
                position = pose.position;
                return true;
            }
            position = default;
            return false;
        }

        static float Curl(XRHand hand)
        {
            var fingers = new[]
            {
                new[] { XRHandJointID.IndexProximal, XRHandJointID.IndexIntermediate, XRHandJointID.IndexDistal, XRHandJointID.IndexTip },
                new[] { XRHandJointID.MiddleProximal, XRHandJointID.MiddleIntermediate, XRHandJointID.MiddleDistal, XRHandJointID.MiddleTip },
                new[] { XRHandJointID.RingProximal, XRHandJointID.RingIntermediate, XRHandJointID.RingDistal, XRHandJointID.RingTip },
                new[] { XRHandJointID.LittleProximal, XRHandJointID.LittleIntermediate, XRHandJointID.LittleDistal, XRHandJointID.LittleTip },
            };
            float worst = 0f;
            bool any = false;
            foreach (var finger in fingers)
            {
                if (!TryJoint(hand, finger[0], out Vector3 a) || !TryJoint(hand, finger[1], out Vector3 b) ||
                    !TryJoint(hand, finger[2], out Vector3 c) || !TryJoint(hand, finger[3], out Vector3 d)) continue;
                float chain = Vector3.Distance(a, b) + Vector3.Distance(b, c) + Vector3.Distance(c, d);
                if (chain < 1e-4f) continue;
                worst = Mathf.Max(worst, Vector3.Distance(a, d) / chain);
                any = true;
            }
            return any ? worst : -1f;
        }
    }
}

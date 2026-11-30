using System;
using System.Reflection;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace WalkIntoMemory.Quest.Editor
{
    /// <summary>
    /// Locks the Android player settings to the Quest 3 stack and, when the XR
    /// packages have finished importing, enables OpenXR with multiview.
    /// </summary>
    public static class QuestProjectSetup
    {
        const string OnceKey = "WalkIntoMemory.Quest.Configured";

        [InitializeOnLoadMethod]
        static void AfterLoad()
        {
            EditorApplication.delayCall += () => Apply(false);
        }

        [MenuItem("Walk Into Memory/Configure Quest 3 Android")]
        public static void ConfigureAndSwitch()
        {
            Apply(true);
        }

        [MenuItem("Walk Into Memory/Apply Quest Settings (keep current build target)")]
        public static void ConfigureOnly()
        {
            Apply(false);
            EditorPrefs.SetBool(OnceKey, true);
        }

        static void Apply(bool switchTarget)
        {
            if (PlayerSettings.companyName != "xibihe") PlayerSettings.companyName = "xibihe";
            if (PlayerSettings.productName != "Walk Into Memory Quest") PlayerSettings.productName = "Walk Into Memory Quest";
            if (PlayerSettings.GetApplicationIdentifier(BuildTargetGroup.Android) != "com.example.WalkIntoMemoryQuest")
                PlayerSettings.SetApplicationIdentifier(BuildTargetGroup.Android, "com.example.WalkIntoMemoryQuest");
            if (PlayerSettings.colorSpace != ColorSpace.Linear) PlayerSettings.colorSpace = ColorSpace.Linear;
            if (PlayerSettings.stereoRenderingPath != StereoRenderingPath.Instancing)
                PlayerSettings.stereoRenderingPath = StereoRenderingPath.Instancing;
            if (PlayerSettings.GetScriptingBackend(BuildTargetGroup.Android) != ScriptingImplementation.IL2CPP)
                PlayerSettings.SetScriptingBackend(BuildTargetGroup.Android, ScriptingImplementation.IL2CPP);
            if (PlayerSettings.Android.targetArchitectures != AndroidArchitecture.ARM64)
                PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
            if (PlayerSettings.Android.minSdkVersion != AndroidSdkVersions.AndroidApiLevel32)
                PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel32;
            if (PlayerSettings.Android.targetSdkVersion != AndroidSdkVersions.AndroidApiLevel34)
                PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevel34;
            var vulkan = new[] { GraphicsDeviceType.Vulkan };
            var apis = PlayerSettings.GetGraphicsAPIs(BuildTarget.Android);
            if (PlayerSettings.GetUseDefaultGraphicsAPIs(BuildTarget.Android) || apis == null || apis.Length != 1 || apis[0] != GraphicsDeviceType.Vulkan)
            {
                PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
                PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, vulkan);
            }
            if (!PlayerSettings.preserveFramebufferAlpha) PlayerSettings.preserveFramebufferAlpha = true;
            if (PlayerSettings.defaultInterfaceOrientation != UIOrientation.LandscapeLeft)
                PlayerSettings.defaultInterfaceOrientation = UIOrientation.LandscapeLeft;

            bool xr = TryEnableOpenXr();
            if (!xr)
            {
                Debug.LogWarning("[WalkIntoMemory] XR packages are not ready yet. After they import, run Walk Into Memory → Configure Quest 3 Android. " +
                                 "Then in Project Settings → XR Plug-in Management → Android enable OpenXR, set Stereo Rendering Mode to Multiview, " +
                                 "and enable Meta Quest Support, Hand Tracking, and the Meta Quest camera / passthrough feature.");
            }

            if (!switchTarget) return;
            if (EditorUserBuildSettings.activeBuildTarget == BuildTarget.Android)
            {
                Debug.Log("[WalkIntoMemory] Android player settings are set (IL2CPP, ARM64, Vulkan, Single Pass Instanced).");
                return;
            }
            try
            {
                bool switched = EditorUserBuildSettings.SwitchActiveBuildTarget(BuildTargetGroup.Android, BuildTarget.Android);
                Debug.Log(switched
                    ? "[WalkIntoMemory] Switched the build target to Android."
                    : "[WalkIntoMemory] Could not switch to Android. Install Android Build Support, the SDK/NDK and OpenJDK in Unity Hub.");
            }
            catch (Exception e)
            {
                Debug.LogWarning("[WalkIntoMemory] Android build target was not switched: " + e.Message);
            }
        }

        static bool TryEnableOpenXr()
        {
            try
            {
                return TryEnableOpenXrUnsafe();
            }
            catch (Exception e)
            {
                Debug.LogWarning("[WalkIntoMemory] OpenXR setup was skipped: " + e.Message);
                return false;
            }
        }

        static bool TryEnableOpenXrUnsafe()
        {
            Type general = FindType("UnityEditor.XR.Management.XRGeneralSettingsPerBuildTarget");
            Type managerType = FindType("UnityEngine.XR.Management.XRManagerSettings");
            Type settingsType = FindType("UnityEngine.XR.Management.XRGeneralSettings");
            Type loaderType = FindType("UnityEngine.XR.OpenXR.OpenXRLoader");
            if (general == null || managerType == null || settingsType == null || loaderType == null) return false;

            object group = BuildTargetGroup.Android;
            MethodInfo getter = general.GetMethod("XRGeneralSettingsForBuildTarget", BindingFlags.Public | BindingFlags.Static);
            if (getter == null) return false;
            object settings = getter.Invoke(null, new[] { group });
            if (settings == null)
            {
                settings = ScriptableObject.CreateInstance(settingsType);
                var manager = ScriptableObject.CreateInstance(managerType);
                var managerProp = settingsType.GetProperty("Manager");
                managerProp?.SetValue(settings, manager);
                MethodInfo setter = general.GetMethod("SetSettingsForBuildTarget", BindingFlags.Public | BindingFlags.Static);
                setter?.Invoke(null, new[] { group, settings });
                settings = getter.Invoke(null, new[] { group });
            }
            if (settings == null) return false;
            var assigned = settingsType.GetProperty("Manager")?.GetValue(settings);
            if (assigned == null) return false;
            var loaders = managerType.GetProperty("activeLoaders")?.GetValue(assigned) as System.Collections.IEnumerable;
            bool hasOpenXr = false;
            if (loaders != null)
            {
                foreach (var loader in loaders)
                    if (loader != null && loaderType.IsInstanceOfType(loader)) hasOpenXr = true;
            }
            if (!hasOpenXr)
            {
                var loader = ScriptableObject.CreateInstance(loaderType);
                MethodInfo add = managerType.GetMethod("TryAddLoader", new[] { FindType("UnityEngine.XR.Management.XRLoader") ?? loaderType.BaseType });
                if (add == null)
                {
                    foreach (var method in managerType.GetMethods())
                        if (method.Name == "TryAddLoader") { add = method; break; }
                }
                add?.Invoke(assigned, new[] { loader });
            }

            Type openXrSettings = FindType("UnityEngine.XR.OpenXR.OpenXRSettings");
            if (openXrSettings == null) return true;
            MethodInfo get = openXrSettings.GetMethod("GetSettingsForBuildTargetGroup", BindingFlags.Public | BindingFlags.Static);
            object oxr = get != null ? get.Invoke(null, new[] { group }) : openXrSettings.GetProperty("ActiveBuildTargetInstance")?.GetValue(null);
            if (oxr == null) return true;
            PropertyInfo mode = oxr.GetType().GetProperty("renderMode");
            if (mode != null)
            {
                foreach (var name in new[] { "MultiView", "Multiview", "SinglePassInstanced" })
                {
                    try
                    {
                        mode.SetValue(oxr, Enum.Parse(mode.PropertyType, name));
                        break;
                    }
                    catch (ArgumentException) { }
                }
            }
            MethodInfo features = oxr.GetType().GetMethod("GetFeatures");
            var list = features?.Invoke(oxr, null) as System.Collections.IEnumerable;
            if (list == null) return true;
            foreach (var feature in list)
            {
                if (feature == null) continue;
                string n = feature.GetType().Name;
                if (n.IndexOf("MetaQuest", StringComparison.OrdinalIgnoreCase) < 0 &&
                    n.IndexOf("HandTracking", StringComparison.OrdinalIgnoreCase) < 0 &&
                    n.IndexOf("Passthrough", StringComparison.OrdinalIgnoreCase) < 0 &&
                    n.IndexOf("Camera", StringComparison.OrdinalIgnoreCase) < 0 &&
                    n.IndexOf("Oculus", StringComparison.OrdinalIgnoreCase) < 0)
                    continue;
                var enabled = feature.GetType().GetProperty("enabled");
                enabled?.SetValue(feature, true);
                Debug.Log("[WalkIntoMemory] Enabled OpenXR feature " + n);
            }
            return true;
        }

        static Type FindType(string fullName)
        {
            foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type type = assembly.GetType(fullName);
                if (type != null) return type;
            }
            return null;
        }
    }
}

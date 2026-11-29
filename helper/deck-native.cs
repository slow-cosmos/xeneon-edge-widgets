// Xeneon Edge 스트림덱용 Windows 기능 (오디오 장치·볼륨·키 입력)
// Windows PowerShell 5.1의 Add-Type으로 컴파일돼요. (C# 5 문법만 사용)
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace XE
{
    [StructLayout(LayoutKind.Sequential)]
    public struct PROPERTYKEY { public Guid fmtid; public int pid; }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    public struct PROPVARIANT { [FieldOffset(0)] public short vt; [FieldOffset(8)] public IntPtr p; }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
        [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        [PreserveSig] int RegisterEndpointNotificationCallback(IntPtr client);
        [PreserveSig] int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int Item(int index, out IMMDevice device);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out int state);
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetAt(int index, out PROPERTYKEY key);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        [PreserveSig] int Commit();
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume
    {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr notify);
        [PreserveSig] int GetChannelCount(out int count);
        [PreserveSig] int SetMasterVolumeLevel(float levelDB, ref Guid ctx);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        [PreserveSig] int GetMasterVolumeLevel(out float levelDB);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(int ch, float levelDB, ref Guid ctx);
        [PreserveSig] int SetChannelVolumeLevelScalar(int ch, float level, ref Guid ctx);
        [PreserveSig] int GetChannelVolumeLevel(int ch, out float levelDB);
        [PreserveSig] int GetChannelVolumeLevelScalar(int ch, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    // 기본 재생 장치를 바꾸는 Windows 내부 인터페이스 (설정 앱도 이걸 써요)
    [Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig
    {
        [PreserveSig] int GetMixFormat(IntPtr a, IntPtr b);
        [PreserveSig] int GetDeviceFormat(IntPtr a, int b, IntPtr c);
        [PreserveSig] int ResetDeviceFormat(IntPtr a);
        [PreserveSig] int SetDeviceFormat(IntPtr a, IntPtr b, IntPtr c);
        [PreserveSig] int GetProcessingPeriod(IntPtr a, int b, IntPtr c, IntPtr d);
        [PreserveSig] int SetProcessingPeriod(IntPtr a, IntPtr b);
        [PreserveSig] int GetShareMode(IntPtr a, IntPtr b);
        [PreserveSig] int SetShareMode(IntPtr a, IntPtr b);
        [PreserveSig] int GetPropertyValue(IntPtr a, IntPtr b, IntPtr c);
        [PreserveSig] int SetPropertyValue(IntPtr a, IntPtr b, IntPtr c);
        [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string deviceId, int role);
        [PreserveSig] int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string deviceId, int visible);
    }

    public static class Audio
    {
        static IMMDeviceEnumerator Enumr()
        {
            return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")));
        }

        static string Name(IMMDevice d)
        {
            IPropertyStore ps;
            if (d.OpenPropertyStore(0, out ps) != 0) return "";
            PROPERTYKEY k = new PROPERTYKEY();
            k.fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"); k.pid = 14;
            PROPVARIANT v;
            if (ps.GetValue(ref k, out v) != 0 || v.p == IntPtr.Zero) return "";
            return Marshal.PtrToStringUni(v.p);
        }

        static string DefaultId(IMMDeviceEnumerator e)
        {
            IMMDevice d; string id = "";
            if (e.GetDefaultAudioEndpoint(0, 1, out d) == 0) d.GetId(out id);
            return id;
        }

        // 활성 재생 장치 목록: "id\t이름\t기본여부" 한 줄씩
        public static string List()
        {
            IMMDeviceEnumerator e = Enumr();
            IMMDeviceCollection col; e.EnumAudioEndpoints(0, 1, out col);
            int n; col.GetCount(out n);
            string def = DefaultId(e);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < n; i++)
            {
                IMMDevice d; col.Item(i, out d);
                string id; d.GetId(out id);
                sb.Append(id).Append('\t').Append(Name(d)).Append('\t').Append(id == def ? "1" : "0").Append('\n');
            }
            return sb.ToString();
        }

        static void SetDefault(string id)
        {
            IPolicyConfig pc = (IPolicyConfig)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")));
            pc.SetDefaultEndpoint(id, 0); pc.SetDefaultEndpoint(id, 1); pc.SetDefaultEndpoint(id, 2);
        }

        // 다음 장치로 전환. names가 주어지면 그 이름이 들어간 장치들 사이에서만 돌아가요.
        public static string Cycle(string namesCsv)
        {
            IMMDeviceEnumerator e = Enumr();
            IMMDeviceCollection col; e.EnumAudioEndpoints(0, 1, out col);
            int n; col.GetCount(out n);
            List<string> ids = new List<string>(); List<string> names = new List<string>();
            string[] filters = string.IsNullOrEmpty(namesCsv) ? new string[0] : namesCsv.Split('|');
            for (int i = 0; i < n; i++)
            {
                IMMDevice d; col.Item(i, out d);
                string id; d.GetId(out id); string nm = Name(d);
                bool ok = filters.Length == 0;
                foreach (string f in filters) if (f.Length > 0 && nm.IndexOf(f, StringComparison.OrdinalIgnoreCase) >= 0) ok = true;
                if (ok) { ids.Add(id); names.Add(nm); }
            }
            if (ids.Count == 0) return "ERR\t전환할 장치를 찾지 못했어요";
            string def = DefaultId(e);
            int cur = ids.IndexOf(def);
            int next = (cur + 1) % ids.Count;
            SetDefault(ids[next]);
            return "OK\t" + names[next];
        }

        static IAudioEndpointVolume Vol()
        {
            IMMDeviceEnumerator e = Enumr();
            IMMDevice d; e.GetDefaultAudioEndpoint(0, 1, out d);
            Guid iid = typeof(IAudioEndpointVolume).GUID; object o;
            d.Activate(ref iid, 23, IntPtr.Zero, out o);
            return (IAudioEndpointVolume)o;
        }

        // "볼륨(0~100)\t음소거(1/0)\t장치이름"
        public static string Get()
        {
            IMMDeviceEnumerator e = Enumr();
            IMMDevice d; e.GetDefaultAudioEndpoint(0, 1, out d);
            IAudioEndpointVolume v = Vol(); float f; bool m;
            v.GetMasterVolumeLevelScalar(out f); v.GetMute(out m);
            string mic = "-";
            try { mic = MicGet().Split('\t')[0]; } catch (Exception) { }
            return Math.Round(f * 100) + "\t" + (m ? "1" : "0") + "\t" + Name(d) + "\t" + mic;
        }

        // 기본 녹음 장치(마이크) 음소거
        static IAudioEndpointVolume MicVol(out string name)
        {
            IMMDeviceEnumerator e = Enumr();
            IMMDevice d; name = "";
            if (e.GetDefaultAudioEndpoint(1, 0, out d) != 0 || d == null) return null;
            name = Name(d);
            Guid iid = typeof(IAudioEndpointVolume).GUID; object o;
            if (d.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return null;
            return (IAudioEndpointVolume)o;
        }

        // "음소거(1/0/-)\t마이크이름"
        public static string MicGet()
        {
            string name; IAudioEndpointVolume v = MicVol(out name);
            if (v == null) return "-\t";
            bool m; v.GetMute(out m);
            return (m ? "1" : "0") + "\t" + name;
        }

        public static string ToggleMic()
        {
            string name; IAudioEndpointVolume v = MicVol(out name);
            if (v == null) return "-\t";
            Guid g = Guid.Empty; bool m;
            v.GetMute(out m); v.SetMute(!m, ref g);
            return MicGet();
        }

        public static string SetVolume(int pct)
        {
            if (pct < 0) pct = 0; if (pct > 100) pct = 100;
            Guid g = Guid.Empty; IAudioEndpointVolume v = Vol();
            v.SetMasterVolumeLevelScalar(pct / 100f, ref g);
            if (pct > 0) v.SetMute(false, ref g);
            return Get();
        }

        public static string ToggleMute()
        {
            Guid g = Guid.Empty; IAudioEndpointVolume v = Vol(); bool m;
            v.GetMute(out m); v.SetMute(!m, ref g);
            return Get();
        }
    }

    public static class Keys
    {
        [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
        [DllImport("user32.dll")] static extern uint MapVirtualKey(uint code, uint mapType);
        // 확장 키 (Win, 방향키, 미디어 키 등)
        static uint Ext(int k) { return (k == 0x5B || k == 0x5C || (k >= 0x21 && k <= 0x2E) || (k >= 0xA6 && k <= 0xB7)) ? 1u : 0u; }

        // 가상 키 코드들을 순서대로 누르고 거꾸로 떼요 (예: Alt=0x12, F10=0x79)
        public static void Combo(int[] vks)
        {
            // 스캔 코드도 같이 보내요 (스캔 코드로 단축키를 읽는 앱이 있어서)
            foreach (int k in vks) keybd_event((byte)k, (byte)MapVirtualKey((uint)k, 0), Ext(k), UIntPtr.Zero);
            System.Threading.Thread.Sleep(60);
            for (int i = vks.Length - 1; i >= 0; i--) keybd_event((byte)vks[i], (byte)MapVirtualKey((uint)vks[i], 0), Ext(vks[i]) | 2, UIntPtr.Zero);
        }
    }
}

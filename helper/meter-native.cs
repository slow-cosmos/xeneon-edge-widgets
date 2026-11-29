// 시계 위젯용: 지금 PC에서 나오는 소리 크기(0~1)를 읽어요 (Windows CoreAudio 피크 미터)
// 도우미가 필요할 때만 따로 실행하는 PowerShell 안에서 컴파일돼요. (C# 5 문법만 사용)
using System;
using System.Runtime.InteropServices;

namespace XEMeter
{
    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    }

    [Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioMeterInformation
    {
        [PreserveSig] int GetPeakValue(out float peak);
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumeratorCom { }

    public static class M
    {
        static IAudioMeterInformation meter;
        static DateTime at = DateTime.MinValue;

        static void Open()
        {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCom();
            IMMDevice dev;
            if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0 || dev == null) { meter = null; return; }
            Guid iid = typeof(IAudioMeterInformation).GUID;
            object o;
            if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) { meter = null; return; }
            meter = (IAudioMeterInformation)o;
            at = DateTime.Now;
        }

        // 기본 출력 장치가 바뀔 수 있어서 3초마다 다시 잡아요
        public static float Peak()
        {
            try
            {
                if (meter == null || (DateTime.Now - at).TotalSeconds > 3) Open();
                if (meter == null) return 0f;
                float p;
                if (meter.GetPeakValue(out p) != 0) { meter = null; return 0f; }
                return p;
            }
            catch { meter = null; return 0f; }
        }
    }
}

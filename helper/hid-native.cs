// 로프리 2.4G 리시버 배터리 읽기용 (도우미가 필요할 때만 따로 컴파일해요)
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace XEHid
{
    // HID 장치 (로프리 2.4G 리시버 배터리 등)
    public static class Hid
    {
        [StructLayout(LayoutKind.Sequential)] struct SP_DEVICE_INTERFACE_DATA { public int cbSize; public Guid InterfaceClassGuid; public int Flags; public IntPtr Reserved; }
        [StructLayout(LayoutKind.Sequential)] struct HIDD_ATTRIBUTES { public int Size; public ushort VendorID; public ushort ProductID; public ushort VersionNumber; }
        [StructLayout(LayoutKind.Sequential)] struct HIDP_CAPS
        {
            public ushort Usage; public ushort UsagePage; public ushort InputReportByteLength; public ushort OutputReportByteLength; public ushort FeatureReportByteLength;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)] public ushort[] Reserved;
            public ushort a1, a2, a3, a4, a5, a6, a7, a8, a9, a10;
        }
        [DllImport("hid.dll")] static extern void HidD_GetHidGuid(out Guid g);
        [DllImport("hid.dll")] static extern bool HidD_GetAttributes(Microsoft.Win32.SafeHandles.SafeFileHandle h, ref HIDD_ATTRIBUTES a);
        [DllImport("hid.dll")] static extern bool HidD_GetPreparsedData(Microsoft.Win32.SafeHandles.SafeFileHandle h, out IntPtr pp);
        [DllImport("hid.dll")] static extern bool HidD_FreePreparsedData(IntPtr pp);
        [DllImport("hid.dll")] static extern int HidP_GetCaps(IntPtr pp, ref HIDP_CAPS caps);
        [DllImport("hid.dll", CharSet = CharSet.Unicode)] static extern bool HidD_GetProductString(Microsoft.Win32.SafeHandles.SafeFileHandle h, StringBuilder b, int len);
        [DllImport("setupapi.dll", SetLastError = true)] static extern IntPtr SetupDiGetClassDevs(ref Guid g, IntPtr e, IntPtr hwnd, int flags);
        [DllImport("setupapi.dll", SetLastError = true)] static extern bool SetupDiEnumDeviceInterfaces(IntPtr set, IntPtr info, ref Guid g, int idx, ref SP_DEVICE_INTERFACE_DATA d);
        [DllImport("setupapi.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr set, ref SP_DEVICE_INTERFACE_DATA d, IntPtr detail, int size, out int req, IntPtr info);
        [DllImport("setupapi.dll")] static extern bool SetupDiDestroyDeviceInfoList(IntPtr set);
        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);

        class Dev { public string Path; public ushort Vid, Pid, Page, Usage, InLen, OutLen; public string Name; }

        static List<string> Paths()
        {
            var list = new List<string>();
            Guid g; HidD_GetHidGuid(out g);
            IntPtr set = SetupDiGetClassDevs(ref g, IntPtr.Zero, IntPtr.Zero, 0x12);
            if (set == new IntPtr(-1)) return list;
            try
            {
                for (int i = 0; ; i++)
                {
                    var d = new SP_DEVICE_INTERFACE_DATA(); d.cbSize = Marshal.SizeOf(d);
                    if (!SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, i, ref d)) break;
                    int req; SetupDiGetDeviceInterfaceDetail(set, ref d, IntPtr.Zero, 0, out req, IntPtr.Zero);
                    if (req <= 0) continue;
                    IntPtr buf = Marshal.AllocHGlobal(req);
                    try
                    {
                        Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);
                        if (SetupDiGetDeviceInterfaceDetail(set, ref d, buf, req, out req, IntPtr.Zero))
                            list.Add(Marshal.PtrToStringUni(new IntPtr(buf.ToInt64() + 4)));
                    }
                    finally { Marshal.FreeHGlobal(buf); }
                }
            }
            finally { SetupDiDestroyDeviceInfoList(set); }
            return list;
        }

        static Dev Info(string path)
        {
            using (var h = CreateFile(path, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero))
            {
                if (h.IsInvalid) return null;
                var dv = new Dev(); dv.Path = path;
                var a = new HIDD_ATTRIBUTES(); a.Size = Marshal.SizeOf(a);
                if (HidD_GetAttributes(h, ref a)) { dv.Vid = a.VendorID; dv.Pid = a.ProductID; }
                IntPtr pp;
                if (HidD_GetPreparsedData(h, out pp))
                {
                    var c = new HIDP_CAPS(); c.Reserved = new ushort[17];
                    HidP_GetCaps(pp, ref c); HidD_FreePreparsedData(pp);
                    dv.Page = c.UsagePage; dv.Usage = c.Usage; dv.InLen = c.InputReportByteLength; dv.OutLen = c.OutputReportByteLength;
                }
                var sb = new StringBuilder(128);
                dv.Name = HidD_GetProductString(h, sb, 256) ? sb.ToString() : "";
                return dv;
            }
        }

        // 진단용: 제조사 전용(0xFF00 이상) HID 장치 목록
        public static string List()
        {
            var sb = new StringBuilder();
            foreach (var p in Paths())
            {
                Dev d = null; try { d = Info(p); } catch { }
                if (d == null || d.Page < 0xFF00) continue;
                sb.AppendFormat("{0:X4}:{1:X4}\t{2:X4}:{3:X4}\t{4}\tin{5}/out{6}\n", d.Vid, d.Pid, d.Page, d.Usage, d.Name, d.InLen, d.OutLen);
            }
            return sb.ToString();
        }

        static byte[] Frame(byte cmd, int len)
        {
            var f = new byte[Math.Max(17, len)];
            f[0] = 0x08; f[1] = cmd; f[5] = 0x80;
            int sum = 0; for (int i = 0; i < 16; i++) sum += f[i];
            f[16] = (byte)((0x55 - sum) & 0xFF);
            return f;
        }

        // 요청들을 보낸 뒤, 원하는 명령의 답이 올 때까지 읽어요 (읽기는 한 번에 하나만)
        static byte[] Ask(System.IO.FileStream fs, byte[] cmds, byte want, int inLen, int outLen)
        {
            foreach (var c in cmds) { var frame = Frame(c, outLen); fs.Write(frame, 0, Math.Max(outLen, 17)); }
            var buf = new byte[Math.Max(inLen, 17)];
            DateTime end = DateTime.Now.AddMilliseconds(1500);
            while (DateTime.Now < end)
            {
                IAsyncResult ar = fs.BeginRead(buf, 0, buf.Length, null, null);
                int left = (int)(end - DateTime.Now).TotalMilliseconds;
                if (left < 1 || !ar.AsyncWaitHandle.WaitOne(left)) return null;
                int n = fs.EndRead(ar);
                if (n < 17 || buf[0] != 0x08 || buf[1] != want) continue;
                int sum = 0; for (int i = 0; i < 17; i++) sum += buf[i];
                if ((sum & 0xFF) != 0x55) continue;
                var r = new byte[17]; Array.Copy(buf, r, 17); return r;
            }
            return null;
        }

        // 로프리 2.4G 리시버(제조사 전용 FF02 인터페이스)에 배터리를 물어봐요
        // 결과: "OK<tab>퍼센트<tab>충전(0/1)<tab>이름" 또는 "NONE<tab>이유"
        public static string Lofree()
        {
            var seen = new StringBuilder();
            foreach (var p in Paths())
            {
                Dev d = null; try { d = Info(p); } catch { }
                if (d == null || d.Page != 0xFF02) continue;
                seen.AppendFormat("{0:X4}:{1:X4} {2} in{3}/out{4}; ", d.Vid, d.Pid, d.Name, d.InLen, d.OutLen);
                try
                {
                    using (var h = CreateFile(p, 0xC0000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero))
                    {
                        if (h.IsInvalid) continue;
                        using (var fs = new System.IO.FileStream(h, System.IO.FileAccess.ReadWrite, 64, true))
                        {
                            var r = Ask(fs, new byte[] { 0x03, 0x04 }, 0x04, d.InLen, d.OutLen);
                            if (r != null && r[6] <= 100) return "OK\t" + r[6] + "\t" + (r[7] == 1 ? 1 : 0) + "\t" + (d.Name == "" ? "Lofree" : d.Name);
                        }
                    }
                }
                catch (Exception e) { seen.Append("err " + e.Message + "; "); }
            }
            return "NONE\t" + (seen.Length > 0 ? seen.ToString() : "FF02 장치 없음");
        }
    }
}

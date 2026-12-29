// The sound of one program with all that belongs to it, and the list of programs that have sound.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivated { void Done(IntPtr operation); }
[ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgile { }
[ComVisible(true)]
class Activated : IActivated, IAgile { public readonly ManualResetEvent Ready = new ManualResetEvent(false); public void Done(IntPtr operation) { Ready.Set(); } }

unsafe static class Sound
{
    [DllImport("ole32.dll")] static extern int CoCreateInstance(Guid* clsid, IntPtr outer, int context, Guid* iid, IntPtr* o);
    [DllImport("mmdevapi.dll", CharSet = CharSet.Unicode)] static extern int ActivateAudioInterfaceAsync(string path, Guid* iid, void* how, IActivated done, IntPtr* operation);
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref Entry e);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref Entry e);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Entry { public int size; public uint usage, pid; public IntPtr heap; public uint module, threads, parent; public int priority; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe; }

    static Dictionary<uint, Entry> All()
    {
        var all = new Dictionary<uint, Entry>();
        var snap = CreateToolhelp32Snapshot(2, 0);
        var e = new Entry { size = Marshal.SizeOf(typeof(Entry)) };
        for (var more = Process32FirstW(snap, ref e); more; more = Process32NextW(snap, ref e)) all[e.pid] = e;
        CloseHandle(snap);
        return all;
    }
    /// <summary>A browser plays its sound in a part of itself. The first process with the same name holds all parts.</summary>
    static uint Root(Dictionary<uint, Entry> all, uint pid)
    {
        for (var i = 0; i < 32; i++) { Entry me, up; if (!all.TryGetValue(pid, out me) || !all.TryGetValue(me.parent, out up) || me.parent == pid || !string.Equals(up.exe, me.exe, StringComparison.OrdinalIgnoreCase)) break; pid = me.parent; }
        return pid;
    }
    static List<uint> WithSound()
    {
        var found = new List<uint>();
        Guid clsid = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), iid = new Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), manager = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
        IntPtr devices, list; uint count;
        Com.Ok(CoCreateInstance(&clsid, IntPtr.Zero, 23, &iid, &devices), "Sound devices");
        Com.Ok(Com.Call(devices, 3, Com.N(0), Com.N(1), &list), "Speakers");
        Com.Ok(Com.Call(list, 3, &count), "Speakers");
        for (uint i = 0; i < count; i++)
        {
            IntPtr device, m, sessions; int n;
            if (Com.Call(list, 4, Com.N(i), &device) < 0) continue;
            if (Com.Call(device, 3, &manager, Com.N(23), null, &m) < 0) continue;
            if (Com.Call(m, 5, &sessions) < 0) continue;
            Com.Free(device); Com.Free(m);
            Com.Call(sessions, 3, &n);
            for (var k = 0; k < n; k++)
            {
                IntPtr control; uint pid;
                if (Com.Call(sessions, 4, Com.N(k), &control) < 0) continue;
                var c2 = Com.TryAs(control, "bfb7ff88-7239-4fc9-8fa2-07c950be9c6d");
                if (c2 != IntPtr.Zero && Com.Call(c2, 14, &pid) >= 0 && pid != 0) found.Add(pid);
                Com.Free(c2); Com.Free(control);
            }
            Com.Free(sessions);
        }
        Com.Free(list); Com.Free(devices);
        return found;
    }
    static string Text(string s) { var b = new StringBuilder("\""); foreach (var c in s) if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < ' ') b.Append(' '); else b.Append(c); return b.Append('"').ToString(); }

    public static string Programs()
    {
        var all = All();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var parts = new List<string>();
        foreach (var pid in WithSound())
        {
            Entry e;
            if (!all.TryGetValue(pid, out e) || !seen.Add(e.exe)) continue;
            var name = "";
            try { name = Process.GetProcessById((int)pid).MainModule.FileVersionInfo.FileDescription; } catch { }
            parts.Add("{\"exe\":" + Text(e.exe) + ",\"name\":" + Text(string.IsNullOrWhiteSpace(name) ? Path.GetFileNameWithoutExtension(e.exe) : name.Trim()) + "}");
        }
        return "[" + string.Join(",", parts) + "]";
    }

    const int RATE = 48000, FRAME = 8;
    static uint Find(string exe)
    {
        var all = All();
        foreach (var p in WithSound()) { Entry e; if (all.TryGetValue(p, out e) && string.Equals(e.exe, exe, StringComparison.OrdinalIgnoreCase)) return Root(all, p); }
        foreach (var e in all.Values) if (string.Equals(e.exe, exe, StringComparison.OrdinalIgnoreCase)) return Root(all, e.pid);
        return 0;
    }
    /// <summary>The program that has sound now. The one that is listened to stays, as long as it has sound. 0: none has.</summary>
    static uint Next(string exe, uint now)
    {
        var all = All(); uint other = 0;
        foreach (var p in WithSound()) { Entry e; if (!all.TryGetValue(p, out e) || !string.Equals(e.exe, exe, StringComparison.OrdinalIgnoreCase)) continue; var root = Root(all, p); if (root == now) return now; if (other == 0) other = root; }
        return other;
    }

    static IntPtr capture, audio;
    static readonly AutoResetEvent signal = new AutoResetEvent(false);
    static void Listen(uint pid)
    {
        var how = stackalloc int[3] { 1, (int)pid, 0 }; // the sound of this process and its children
        var variant = stackalloc long[3] { 65, 12, (long)how }; // a block of bytes
        var client = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        IntPtr operation, unknown; int result;
        var done = new Activated();
        Com.Ok(ActivateAudioInterfaceAsync("VAD\\Process_Loopback", &client, variant, done, &operation), "Sound of the program");
        if (!done.Ready.WaitOne(5000)) throw new Exception("Windows did not answer");
        Com.Ok(Com.Call(operation, 3, &result, &unknown), "Sound of the program"); Com.Ok(result, "Sound of the program");
        audio = Com.As(unknown, "1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        var format = stackalloc byte[18];
        *(ushort*)format = 3; *(ushort*)(format + 2) = 2; *(int*)(format + 4) = RATE; *(int*)(format + 8) = RATE * FRAME; *(ushort*)(format + 12) = FRAME; *(ushort*)(format + 14) = 32; *(ushort*)(format + 16) = 0;
        // Shared, as a copy of what is played, with a signal when there is something, and in our own format.
        Com.Ok(((delegate* unmanaged[Stdcall]<IntPtr, int, uint, long, long, void*, void*, int>)(*(void***)audio)[3])(audio, 0, 0x20000 | 0x40000 | 0x80000000 | 0x08000000, 2000000, 0, format, null), "Start of the sound");
        Com.Ok(Com.Call(audio, 13, (void*)signal.SafeWaitHandle.DangerousGetHandle()), "Signal");
        IntPtr reading; var service = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        Com.Ok(Com.Call(audio, 14, &service, &reading), "Reading the sound");
        Com.Ok(Com.Call(audio, 10), "Start of the sound");
        capture = reading;
    }

    public static void Record(string exe)
    {
        var pid = Find(exe);
        if (pid == 0) throw new Exception("This program is not open");
        Listen(pid);
        var looked = Program.Now();
        Program.Say(1, "{\"rate\":48000,\"channels\":2}");
        var buffer = new byte[RATE * FRAME / 10];
        var until = Program.Now(); // up to here something was sent
        while (!Program.Stop)
        {
            signal.WaitOne(20);
            // The program was closed and opened again, or another one with this name has the sound now. Then that one is listened to.
            if (Program.Now() - looked > 10000000)
            {
                looked = Program.Now();
                uint next = 0;
                try { next = Next(exe, pid); } catch { /* the speakers are being changed */ }
                if (next != 0 && next != pid)
                {
                    if (audio != IntPtr.Zero) { Com.Call(audio, 11); Com.Free(capture); Com.Free(audio); capture = audio = IntPtr.Zero; }
                    try { Listen(next); pid = next; } catch { pid = 0; }
                }
            }
            uint waiting;
            while (capture != IntPtr.Zero && Com.Call(capture, 5, &waiting) >= 0 && waiting > 0)
            {
                byte* data; uint frames, flags; ulong place, time;
                if (Com.Call(capture, 3, &data, &frames, &flags, &place, &time) < 0) break;
                var length = (int)frames * FRAME;
                if (buffer.Length < length) buffer = new byte[length];
                if ((flags & 2) != 0) Array.Clear(buffer, 0, length); else Marshal.Copy((IntPtr)data, buffer, 0, length);
                Com.Call(capture, 4, Com.N(frames));
                var at = time > 0 ? (long)time : Program.Now() - (long)frames * 10000000 / RATE;
                Program.Send(3, false, at, buffer, length);
                until = Math.Max(until, at + (long)frames * 10000000 / RATE);
            }
            // A program that is quiet may send nothing at all. Then silence is sent, so the recording goes on.
            var quiet = Program.Now() - 1500000 - until;
            if (quiet > 200000)
            {
                var frames = (int)Math.Min(quiet * RATE / 10000000, RATE / 10);
                Array.Clear(buffer, 0, frames * FRAME);
                Program.Send(3, false, until, buffer, frames * FRAME);
                until += (long)frames * 10000000 / RATE;
            }
        }
        if (audio != IntPtr.Zero) Com.Call(audio, 11);
    }
}

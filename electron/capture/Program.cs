// The helper of the record view: a screen or a window as H.264 with up to 60 pictures a second, and the sound of one program.
// It writes blocks to its output: kind (1 byte), key (1), 0 (2), length (4), time (8, in 100 ns of the clock of the computer), then the data.
// Kinds: 1 facts as JSON, 2 picture, 3 sound (two channels, 48 kHz, 32 bit float), 4 an error.
// It listens for lines: "key" asks for a whole picture, "stop" ends. It also ends when the app does.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Program
{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("combase.dll")] static extern int RoInitialize(int type);
    [DllImport("kernel32.dll")] static extern bool QueryPerformanceCounter(out long v);
    [DllImport("kernel32.dll")] static extern bool QueryPerformanceFrequency(out long v);

    static readonly Stream Out = Console.OpenStandardOutput();
    static readonly object Line = new object();
    public static volatile bool Stop, Key;
    static long freq;
    public static long Now() { long v; QueryPerformanceCounter(out v); return v / freq * 10000000 + v % freq * 10000000 / freq; }

    public static void Send(byte kind, bool key, long time, byte[] data, int length)
    {
        var head = new byte[16];
        head[0] = kind; head[1] = (byte)(key ? 1 : 0);
        BitConverter.GetBytes(length).CopyTo(head, 4);
        BitConverter.GetBytes(time).CopyTo(head, 8);
        lock (Line) { try { Out.Write(head, 0, 16); Out.Write(data, 0, length); Out.Flush(); } catch (IOException) { Stop = true; } }
    }
    public static void Say(byte kind, string text) { var b = Encoding.UTF8.GetBytes(text); Send(kind, false, Now(), b, b.Length); }

    [MTAThread]
    static int Main(string[] a)
    {
        QueryPerformanceFrequency(out freq);
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        RoInitialize(1);
        try
        {
            if (a.Length == 1 && a[0] == "programs") { Say(1, Sound.Programs()); return 0; }
            timeBeginPeriod(1);
            if (a.Length == 1 && a[0] == "speed") { Screen.Speed(); return 0; }
            new Thread(() =>
            {
                string line;
                while ((line = Console.In.ReadLine()) != null && line != "stop") if (line == "key") Key = true;
                Stop = true;
                // Whatever hangs must not stay behind when the app is gone.
                Thread.Sleep(5000); Environment.Exit(3);
            }) { IsBackground = true }.Start();
            if (a.Length == 2 && a[0] == "sound") Sound.Record(a[1]);
            else if (a.Length == 9 && a[0] == "screen") Screen.Record(IntPtr.Zero, int.Parse(a[1]), int.Parse(a[2]), int.Parse(a[3]), int.Parse(a[4]), int.Parse(a[5]), a[6] != "0", int.Parse(a[7]), a[8] != "0");
            else if (a.Length == 8 && a[0] == "window") Screen.Record(new IntPtr(long.Parse(a[1])), 0, 0, int.Parse(a[2]), int.Parse(a[3]), int.Parse(a[4]), a[5] != "0", int.Parse(a[6]), a[7] != "0");
            else { Say(4, "Unknown task"); return 2; }
            return 0;
        }
        catch (Exception e) { Say(4, e.Message); return 1; }
    }
}

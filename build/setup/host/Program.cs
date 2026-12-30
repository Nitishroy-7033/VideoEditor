// The window of the installer. It shows the page of dist-setup (src/features/setup) with the WebView2 of Windows,
// and lets the normal installer of electron-builder do the work without a window of its own. build/installer.nsh starts it.
//
//   --install <setup.exe> --version 0.3.0 --key <registry key> --unkey <registry key> --exe OneClick.exe --size <KB> [--updated] [--force-run]
//   --remove <uninstaller> --folder <folder> --for currentuser|allusers ...
//
// What it answers: 0 all is done, 1 the person closed it, everything else: the plain installer has to go on.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    public const int Done = 0, Closed = 1, Plain = 10;
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int how);

    [STAThread]
    static int Main(string[] a)
    {
        try
        {
            var o = Options.Read(a);
            bool first;
            using (new Mutex(true, "OneClickSetupWindow", out first))
            {
                if (!first)
                {
                    var open = FindWindow(null, SetupWindow.Title);
                    ShowWindow(open, 9);
                    SetForegroundWindow(open);
                    return Closed;
                }
                Application.EnableVisualStyles();
                using (var w = new SetupWindow(o)) { Application.Run(w); return w.Answer; }
            }
        }
        catch (Exception e) { Console.Error.WriteLine(e); return Plain; }
    }
}

sealed class Options
{
    public string Install = "", Remove = "", Folder = "", For = "currentuser", Version = "", Key = "", Unkey = "", Exe = "OneClick.exe";
    public long Size;
    public bool Updated, ForceRun;

    public static Options Read(string[] a)
    {
        var o = new Options();
        for (int i = 0; i < a.Length; i++)
        {
            Func<string> next = () => a[++i];
            switch (a[i])
            {
                case "--install": o.Install = next(); break;
                case "--remove": o.Remove = next(); break;
                case "--folder": o.Folder = next(); break;
                case "--for": o.For = next(); break;
                case "--version": o.Version = next(); break;
                case "--key": o.Key = next(); break;
                case "--unkey": o.Unkey = next(); break;
                case "--exe": o.Exe = next(); break;
                case "--size": o.Size = long.Parse(next()) * 1024; break;
                case "--updated": o.Updated = true; break;
                case "--force-run": o.ForceRun = true; break;
            }
        }
        if (!File.Exists(o.Install.Length > 0 ? o.Install : o.Remove)) throw new ArgumentException("Nothing to install or remove");
        return o;
    }
}

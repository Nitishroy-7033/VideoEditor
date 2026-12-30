// A window without a frame that shows the page, and the talk between the two. src/features/setup/state.ts has the same words.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class SetupWindow : Form
{
    public const string Title = "OneClick Setup";
    const string Home = "https://setup.oneclick.example/";
    const int Wide = 960, High = 600;
    static readonly Color Back = Color.FromArgb(0x13, 0x14, 0x14); // --app of the design system

    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr w, int what, ref int value, int size);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr w, int message, IntPtr a, IntPtr b);
    [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr w);

    readonly Options o;
    readonly string temp = Path.Combine(Path.GetTempPath(), "OneClickSetup-" + Process.GetCurrentProcess().Id);
    readonly Job job;
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Back };
    readonly Timer watch = new Timer { Interval = 700 }, patience = new Timer { Interval = 15000 };
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    bool working, seen, running;
    public int Answer = Program.Closed;

    public SetupWindow(Options o)
    {
        this.o = o;
        Directory.CreateDirectory(temp);
        job = new Job(o, temp);
        Text = Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.None;
        AutoScaleMode = AutoScaleMode.None;
        StartPosition = FormStartPosition.Manual;
        BackColor = Back;
        Opacity = 0; // until the page is there, so nobody sees an empty window
        Controls.Add(view);
        watch.Tick += (s, e) => { var now = job.Running(); if (now != running) Send("running", "running", running = now); };
        patience.Tick += (s, e) => { if (!seen) Finish(Program.Plain); };
    }

    // Without a frame the button in the taskbar would not minimize it, and there would be no shadow.
    protected override CreateParams CreateParams { get { var p = base.CreateParams; p.Style |= 0x20000 | 0x80000; p.ClassStyle |= 0x20000; return p; } }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        var at = Screen.FromPoint(Cursor.Position).WorkingArea;
        // For tests: the place of the window, so it does not open on a screen where somebody works.
        var wish = (Environment.GetEnvironmentVariable("ONECLICK_SETUP_AT") ?? "").Split(',');
        int x, y;
        if (wish.Length == 2 && int.TryParse(wish[0], out x) && int.TryParse(wish[1], out y)) at = Screen.FromPoint(new Point(x, y)).WorkingArea;
        Location = at.Location; // first the screen, because each has its own scale
        Put(at);
        int round = 2;
        DwmSetWindowAttribute(Handle, 33, ref round, 4); // round corners on Windows 11
        patience.Start();
        try
        {
            var room = await CoreWebView2Environment.CreateAsync(null, Path.Combine(temp, "view"));
            await view.EnsureCoreWebView2Async(room);
            var core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = core.Settings.AreDefaultContextMenusEnabled = core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsZoomControlEnabled = core.Settings.IsStatusBarEnabled = core.Settings.IsPinchZoomEnabled = core.Settings.IsSwipeNavigationEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = core.Settings.IsPasswordAutosaveEnabled = false;
            core.SetVirtualHostNameToFolderMapping("setup.oneclick.example", Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "page"), CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (s, n) => { if (!n.Uri.StartsWith(Home, StringComparison.Ordinal)) n.Cancel = true; };
            core.NewWindowRequested += (s, n) => n.Handled = true;
            core.PermissionRequested += (s, n) => n.State = CoreWebView2PermissionState.Deny;
            core.ProcessFailed += (s, n) => { if (!working && n.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) Finish(Program.Plain); };
            core.WebMessageReceived += (s, m) => { if (m.Source.StartsWith(Home, StringComparison.Ordinal)) Hear(m.TryGetWebMessageAsString()); };
            core.Navigate(Home + "index.html");
        }
        catch (Exception problem) { Console.Error.WriteLine(problem); Finish(Program.Plain); } // no WebView2 on this computer
    }

    void Put(Rectangle at)
    {
        double scale = GetDpiForWindow(Handle) / 96.0;
        int w = Math.Min((int)(Wide * scale), at.Width), h = Math.Min((int)(High * scale), at.Height);
        Bounds = new Rectangle(at.X + (at.Width - w) / 2, at.Y + (at.Height - h) / 2, w, h);
    }

    void Send(string type, params object[] more)
    {
        var told = new Dictionary<string, object> { { "type", type } };
        for (int i = 0; i < more.Length; i += 2) told[(string)more[i]] = more[i + 1];
        if (view.CoreWebView2 != null) view.CoreWebView2.PostWebMessageAsString(json.Serialize(told));
    }

    void Hear(string text)
    {
        var asked = json.Deserialize<Dictionary<string, object>>(text);
        switch (asked["do"] as string)
        {
            case "ready":
                running = job.Running();
                Send("hello", "mode", job.Removing ? "remove" : job.Known || o.Updated ? "update" : "install", "auto", o.Updated, "version", o.Version, "from", job.From, "folder", job.Folder,
                    "fixed", job.Known || job.Removing, "free", job.Free(), "need", job.Need, "desktop", job.Desktop, "running", running, "admin", job.Everybody);
                seen = true;
                patience.Stop();
                watch.Start();
                Show(1);
                break;
            case "browse": if (!working && !job.Known && !job.Removing) Browse(); break;
            case "start": if (!working) Work(asked.ContainsKey("desktop") && asked["desktop"] is bool && (bool)asked["desktop"]); break;
            case "minimize": WindowState = FormWindowState.Minimized; break;
            // Windows moves the window itself from here on, as if it had a title bar.
            case "drag": ReleaseCapture(); SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero); break;
            case "close": if (!working) Finish(Answer); break;
            case "classic": if (!working) Finish(Program.Plain); break;
            case "open":
                if (working || Answer != Program.Done || job.Removing) break;
                try { job.Open(); } catch (Exception problem) { Console.Error.WriteLine(problem); }
                Finish(Program.Done);
                break;
        }
    }

    async void Show(double to)
    {
        await Task.Delay(60); // the page draws its first picture
        for (double v = 0.1; v < to; v += 0.15) { Opacity = v; await Task.Delay(12); }
        Opacity = to;
        Activate();
    }

    void Browse()
    {
        var chosen = FolderPicker.Ask(Handle, Path.GetDirectoryName(job.Folder));
        if (chosen == null) return;
        var problem = job.Choose(chosen);
        Send("folder", "folder", job.Folder, "free", job.Free(), "problem", problem);
    }

    async void Work(bool desktop)
    {
        working = true;
        watch.Stop();
        string problem;
        try { problem = await Task.Run(() => job.Run(desktop, (percent, step) => BeginInvoke((Action)(() => Send("progress", "percent", Math.Round(percent, 1), "step", step))))); }
        catch (Exception e) { problem = e.Message; }
        working = false;
        if (problem.Length == 0) { Answer = Program.Done; Send("done"); }
        else { Send("failed", "problem", problem); running = false; watch.Start(); }
        if (WindowState == FormWindowState.Minimized) Taskbar();
    }

    [DllImport("user32.dll")] static extern bool FlashWindow(IntPtr w, bool on);
    void Taskbar() { FlashWindow(Handle, true); }

    void Finish(int answer) { Answer = answer; working = false; Close(); }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Stopped in the middle, half of the app would be missing. Only Windows itself may end it, when it shuts down.
        if (working && e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; return; }
        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        base.OnFormClosed(e);
        Process browser = null;
        try { if (view.CoreWebView2 != null) browser = Process.GetProcessById((int)view.CoreWebView2.BrowserProcessId); } catch (Exception) { }
        view.Dispose();
        // Its files can be deleted only after it is gone, with its helpers. On a slow computer that takes some seconds, and nobody sees it.
        try { if (browser != null) browser.WaitForExit(4000); } catch (Exception) { }
        for (int i = 0; i < 60; i++)
            try { if (Directory.Exists(temp)) Directory.Delete(temp, true); break; }
            catch (Exception) { System.Threading.Thread.Sleep(250); }
    }

    protected override void WndProc(ref Message m)
    {
        base.WndProc(ref m);
        if (m.Msg == 0x2E0) // moved to a screen with another scale
        {
            var r = (int[])new int[4];
            Marshal.Copy(m.LParam, r, 0, 4);
            Bounds = new Rectangle(r[0], r[1], r[2] - r[0], r[3] - r[1]);
        }
    }
}

/** The normal window of Windows to choose a folder. .NET only has the old one with the tree. */
static class FolderPicker
{
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialog { }

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFileDialog
    {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint n, IntPtr types);
        void SetFileTypeIndex(uint i);
        void GetFileTypeIndex(out uint i);
        void Advise(IntPtr events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem item);
        void SetFolder(IShellItem item);
        void GetFolder(out IShellItem item);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void GetResult(out IShellItem item);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellItem
    {
        void BindToHandler(IntPtr context, ref Guid handler, ref Guid id, out IntPtr result);
        void GetParent(out IShellItem item);
        void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string path, IntPtr context, ref Guid id, out IShellItem item);

    public static string Ask(IntPtr parent, string from)
    {
        var dialog = (IFileDialog)new FileOpenDialog();
        try
        {
            uint options;
            dialog.GetOptions(out options);
            dialog.SetOptions(options | 0x20 | 0x40 | 0x800); // folders, only real ones, that exist
            dialog.SetTitle("Folder for OneClick");
            while (from != null && !Directory.Exists(from)) from = Path.GetDirectoryName(from);
            var id = typeof(IShellItem).GUID;
            IShellItem item;
            if (from != null && SHCreateItemFromParsingName(from, IntPtr.Zero, ref id, out item) == 0) dialog.SetFolder(item);
            if (dialog.Show(parent) != 0) return null;
            dialog.GetResult(out item);
            string path;
            item.GetDisplayName(0x80058000, out path);
            return path;
        }
        finally { Marshal.ReleaseComObject(dialog); }
    }
}

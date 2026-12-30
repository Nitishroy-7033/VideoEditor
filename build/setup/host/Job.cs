// The work: starts the installer or the uninstaller without its window, and finds out how far it is from the files it writes.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32;

sealed class Job
{
    readonly Options o;
    readonly string temp; // own folder for the temporary files of the installer, so they can be counted
    public readonly bool Removing, Everybody;
    public string Folder;
    public readonly string From;

    public Job(Options o, string temp)
    {
        this.o = o;
        this.temp = temp;
        Removing = o.Remove.Length > 0;
        var mine = Read(Registry.CurrentUser, o.Key, "InstallLocation");
        var all = Read(Registry.LocalMachine, o.Key, "InstallLocation");
        Everybody = Removing ? o.For == "allusers" : mine == "" && all != "";
        Folder = Full(Removing ? o.Folder : mine != "" ? mine : all != "" ? all : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name));
        From = File.Exists(App) ? Read(Root, o.Unkey, "DisplayVersion") : "";
        Known = !Removing && (mine != "" || all != "");
        if (!Known && !Removing && o.Folder.Length > 0 && Path.IsPathRooted(o.Folder)) Choose(o.Folder);
    }

    /** The app is on this computer already, so its folder stays. */
    public readonly bool Known;
    RegistryKey Root { get { return Everybody ? Registry.LocalMachine : Registry.CurrentUser; } }
    string Name { get { return Path.GetFileNameWithoutExtension(o.Exe); } }
    public string App { get { return Path.Combine(Folder, o.Exe); } }
    string DesktopIcon { get { return Path.Combine(Environment.GetFolderPath(Everybody ? Environment.SpecialFolder.CommonDesktopDirectory : Environment.SpecialFolder.DesktopDirectory), Name + ".lnk"); } }
    /** A new installation gets an icon on the desktop. Later it stays as the person left it. */
    public bool Desktop { get { return !Known || File.Exists(DesktopIcon); } }
    public long Need { get { return o.Size > 0 ? o.Size : 1000000000L; } }

    static string Read(RegistryKey root, string key, string name)
    {
        using (var k = root.OpenSubKey(key)) return k == null ? "" : (k.GetValue(name) as string ?? "").Trim('"');
    }

    /** What is free for the app. The temporary files need the same room again on their own disk. -1: nobody knows, as for a network. */
    public long Free()
    {
        try
        {
            var there = new DriveInfo(Path.GetPathRoot(Folder));
            var here = new DriveInfo(Path.GetPathRoot(temp));
            var extra = Removing ? 0 : new FileInfo(o.Install).Length + Need;
            if (there.Name.Equals(here.Name, StringComparison.OrdinalIgnoreCase)) return Math.Max(0, there.AvailableFreeSpace - extra);
            return here.AvailableFreeSpace < extra ? Math.Max(0, here.AvailableFreeSpace - extra) : there.AvailableFreeSpace;
        }
        catch (Exception) { return -1; }
    }

    /** Takes the folder that was chosen. The app always gets a folder of its own, because removing it deletes this folder. Answers what is wrong with it. */
    public string Choose(string chosen)
    {
        var to = chosen.TrimEnd('\\');
        if (!Path.GetFileName(to).Equals(Name, StringComparison.OrdinalIgnoreCase)) to = Path.Combine(to + "\\", Name);
        while (Directory.Exists(to) && Directory.EnumerateFileSystemEntries(to).Any() && !File.Exists(Path.Combine(to, o.Exe))) to = Path.Combine(to, Name);
        var real = to;
        while (!Directory.Exists(real)) { real = Path.GetDirectoryName(real); if (real == null) return "This folder cannot be used. Choose another one."; }
        try { var test = Path.Combine(real, Path.GetRandomFileName()); Directory.CreateDirectory(test); Directory.Delete(test); }
        catch (Exception) { return "Windows does not let you write to this folder. Choose another one."; }
        Folder = to;
        return "";
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern uint GetLongPathName(string path, StringBuilder full, uint size);
    /** The same folder can have a short name too, like PROGRA~1. Everybody has to compare the full one. */
    static string Full(string path)
    {
        var full = new StringBuilder(1024);
        var n = GetLongPathName(path, full, 1024);
        return n > 0 && n < 1024 ? full.ToString() : path;
    }

    /** What runs from the folder of the app. The one who gets this list has to free it. */
    List<Process> Mine()
    {
        var mine = new List<Process>();
        var from = Full(Folder) + "\\";
        foreach (var p in Process.GetProcessesByName(Name))
            try { if (Full(p.MainModule.FileName).StartsWith(from, StringComparison.OrdinalIgnoreCase)) mine.Add(p); else p.Dispose(); }
            catch (Exception) { p.Dispose(); /* it ended just now, or it belongs to somebody else */ }
        return mine;
    }

    public bool Running() { var open = Mine(); open.ForEach(p => p.Dispose()); return open.Count > 0; }

    /** Asks the app to close, as a click on its X does, and ends it only when it does not. The installer itself would end it at once. */
    void CloseApp()
    {
        var open = Mine();
        foreach (var p in open) try { p.CloseMainWindow(); } catch (Exception) { }
        var until = DateTime.UtcNow.AddSeconds(5);
        foreach (var p in open)
            using (p)
                try
                {
                    if (p.WaitForExit((int)Math.Max(0, (until - DateTime.UtcNow).TotalMilliseconds))) continue;
                    p.Kill();
                    p.WaitForExit(3000);
                }
                catch (Exception) { /* gone already, or Windows does not allow it: then the installer tries it too */ }
    }

    /** Does the work and tells how far it is. Answers what went wrong, or nothing. Runs on a thread of its own. */
    public string Run(bool desktop, Action<double, int> tell)
    {
        var work = Path.Combine(temp, "work");
        Directory.CreateDirectory(work);
        tell(1, 0);
        CloseApp();
        var start = new ProcessStartInfo { UseShellExecute = false, WorkingDirectory = work };
        start.EnvironmentVariables["TEMP"] = start.EnvironmentVariables["TMP"] = work;
        var before = Removing ? Math.Max(1, SizeOf(Folder)) : 0;
        if (Removing)
        {
            // From a copy, and with the folder told by _?=, it can be waited for, and it can delete its own file.
            start.FileName = Path.Combine(temp, "remove.exe");
            File.Copy(o.Remove, start.FileName, true);
            start.Arguments = "/S /" + o.For + " _?=" + Folder;
        }
        else
        {
            start.FileName = o.Install;
            // /D has to be the last one and takes no quotes, also when there are spaces.
            start.Arguments = "/S /NCRC " + (Everybody ? "/allusers" : "/currentuser") + (o.Updated ? " --updated" : "") + (desktop ? "" : " --no-desktop-shortcut") + " /D=" + Folder;
        }
        int code;
        using (var p = Process.Start(start))
        {
            while (!p.WaitForExit(250)) { if (Removing) TellRemoved(before, tell); else TellInstalled(work, tell); }
            code = p.ExitCode;
        }
        if (Removing) return code == 0 && !File.Exists(App) ? "" : "Some files are still in use. Close other programs and try again.";
        // An older version may still lie there, so only the new number counts.
        if (code == 0 && File.Exists(App) && Read(Root, o.Unkey, "DisplayVersion") == o.Version) return "";
        return Everybody ? "Windows did not get the permission of the administrator, or a file is in use. Try again." : "Windows could not write all files. Close other programs and try again.";
    }

    void TellRemoved(long before, Action<double, int> tell)
    {
        var part = 1 - (double)SizeOf(Folder) / before;
        tell(4 + part * 90, part <= 0 ? 0 : part < 0.99 ? 1 : 2);
    }

    /** The installer first writes its package, unpacks it, and then copies everything to the folder. Each part has its share of the time. */
    void TellInstalled(string work, Action<double, int> tell)
    {
        double need = Need;
        var plugins = Directory.GetDirectories(work).Select(d => new DirectoryInfo(d)).ToArray();
        var unpacked = plugins.Select(d => Path.Combine(d.FullName, "7z-out")).FirstOrDefault(Directory.Exists);
        if (unpacked == null)
        {
            long package = plugins.SelectMany(d => d.GetFiles("*.7z")).Sum(f => Length(f.FullName));
            tell(1 + 9 * Math.Min(1, package / (double)new FileInfo(o.Install).Length), 0);
            return;
        }
        var placed = Math.Min(1, SizeOf(Folder) / need);
        if (placed <= 0.001) { tell(10 + 35 * Math.Min(1, SizeOf(unpacked) / need), 1); return; }
        tell(45 + 43 * placed, placed < 0.995 ? 2 : 3);
    }

    /** The list of a folder tells the size of a file that is being written late. Asking the file itself is exact. */
    static long Length(string file) { try { return new FileInfo(file).Length; } catch (Exception) { return 0; } }
    static long SizeOf(string folder)
    {
        try { return Directory.Exists(folder) ? Directory.EnumerateFiles(folder, "*", SearchOption.AllDirectories).Sum(f => Length(f)) : 0; }
        catch (Exception) { return 0; } // a folder went away while it was read
    }

    /** Starts the app as the normal person, also when this window runs as the administrator. */
    public void Open()
    {
        bool admin = new System.Security.Principal.WindowsPrincipal(System.Security.Principal.WindowsIdentity.GetCurrent()).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator);
        if (admin) Process.Start(new ProcessStartInfo("explorer.exe", "\"" + App + "\"") { UseShellExecute = false }).Dispose();
        else Process.Start(new ProcessStartInfo(App, o.Updated ? "--updated" : "") { UseShellExecute = false, WorkingDirectory = Folder }).Dispose();
    }
}

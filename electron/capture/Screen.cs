// A screen or a window, taken by Windows itself and encoded by the graphics card. The pictures never leave its memory, so the processor stays free.
using System;
using System.Runtime.InteropServices;
using System.Threading;

unsafe static class Screen
{
    [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(IntPtr adapter, int type, IntPtr software, uint flags, void* levels, uint count, uint sdk, IntPtr* device, int* level, IntPtr* context);
    [DllImport("d3d11.dll")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, IntPtr* device);
    [DllImport("combase.dll", CharSet = CharSet.Unicode)] static extern int WindowsCreateString(string s, int length, IntPtr* h);
    [DllImport("combase.dll")] static extern int RoGetActivationFactory(IntPtr name, Guid* iid, IntPtr* factory);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(long point, uint flags);
    [DllImport("mfplat.dll")] static extern int MFStartup(int version, int flags);
    [DllImport("mfplat.dll")] static extern int MFCreateDXGIDeviceManager(uint* token, IntPtr* manager);
    [DllImport("mfplat.dll")] static extern int MFTEnumEx(Guid category, uint flags, void* input, void* output, IntPtr** found, uint* count);
    [DllImport("mfplat.dll")] static extern int MFCreateMediaType(IntPtr* type);
    [DllImport("mfplat.dll")] static extern int MFCreateSample(IntPtr* sample);
    [DllImport("mfplat.dll")] static extern int MFCreateDXGISurfaceBuffer(Guid* iid, IntPtr surface, uint index, int bottomUp, IntPtr* buffer);

    struct Size { public int W, H; }
    struct Rect { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] struct Output { public uint stream; public IntPtr sample; public uint status; public IntPtr events; }
    const string TEXTURE = "6F15AAF2-D208-4E89-9AB4-489535D34F9C";
    static readonly Guid VIDEO = new Guid("73646976-0000-0010-8000-00AA00389B71"), H264 = new Guid("34363248-0000-0010-8000-00AA00389B71"), NV12 = new Guid("3231564E-0000-0010-8000-00AA00389B71");

    static IntPtr Factory(string name, string iid) { IntPtr h, f; var g = new Guid(iid); Com.Ok(WindowsCreateString(name, name.Length, &h), name); Com.Ok(RoGetActivationFactory(h, &g, &f), name); return f; }
    static void Set(IntPtr o, string key, uint v) { var g = new Guid(key); Com.Call(o, 21, &g, Com.N(v)); }
    static void Set(IntPtr o, string key, uint high, uint low) { var g = new Guid(key); Com.Call(o, 22, &g, Com.N((long)((ulong)high << 32 | low))); }
    static void Set(IntPtr o, string key, Guid v) { var g = new Guid(key); Com.Call(o, 24, &g, &v); }
    /// <summary>A setting of the encoder. Not every one knows all of them, so a refusal is no error.</summary>
    static bool Tune(IntPtr codec, string key, uint v) { var g = new Guid(key); var variant = stackalloc long[3] { 19, v, 0 }; return Com.Call(codec, 9, &g, variant) >= 0; }
    static void Close(IntPtr o) { var c = Com.TryAs(o, "30D5A829-7FA4-4026-83BB-D75BAE4EA99E"); if (c != IntPtr.Zero) { Com.Call(c, 6); Com.Free(c); } Com.Free(o); }

    static IntPtr Type(Guid sub, int w, int h, int fps)
    {
        IntPtr t; Com.Ok(MFCreateMediaType(&t), "Media type");
        Set(t, "48eba18e-f8c9-4687-bf11-0a74c9f96a8f", VIDEO); Set(t, "f7e34c9a-42e8-4714-b74b-cb29d72c35e5", sub);
        Set(t, "1652c33d-d6b2-4012-b834-72030849a37d", (uint)w, (uint)h); Set(t, "c459a2e8-3d2c-4e44-b132-fee5156c7bb0", (uint)fps, 1); Set(t, "c6376a1e-8d0a-4027-be45-6d9a0ad39bb6", 1, 1);
        Set(t, "e2724bb8-e676-4806-b4b2-a8d6efb44ccd", 2);
        // The colors of a normal HD video, written down so every player shows the same.
        Set(t, "3e23d450-2c75-4d25-a00e-b91670d12327", 1); Set(t, "dbfbe4d7-0740-4ee0-8192-850ab0e21935", 2); Set(t, "5fb0fce9-be5c-4935-a811-ec838f8eed93", 5); Set(t, "c21b8ee5-b956-4071-8daf-325edf5cab11", 2);
        return t;
    }

    static bool HasHeader(byte[] b, int n) { for (var i = 0; i + 3 < Math.Min(n, 200); i++) if (b[i] == 0 && b[i + 1] == 0 && b[i + 2] == 1 && (b[i + 3] & 31) == 7) return true; return false; }

    /// <summary>Tries how fast the graphics card writes Full HD. Nothing is taken from a screen, and nothing is kept.</summary>
    public static void Speed() { Record(IntPtr.Zero, 0, 0, 60, 25000000, 0, true, 2, false, true); }

    public static void Record(IntPtr window, int x, int y, int fps, int bits, int most, bool pointer, int whole, bool steady, bool trial = false)
    {
        IntPtr device, context; int level;
        Com.Ok(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x820, null, 0, 7, &device, &level, &context), "Graphics card");
        Com.Call(Com.As(device, "9B7E4E00-342C-4106-A19F-4F2704F689F0"), 5, Com.N(1));
        IntPtr inspect; Com.Ok(CreateDirect3D11DeviceFromDXGIDevice(Com.As(device, "54ec77fa-1377-44e6-8c32-88fd5f44c84c"), &inspect), "Graphics card");
        var direct = Com.As(inspect, "A37624AB-8D5F-4650-9D3E-9EAE3D9BC670");

        /* ---------- What is taken ---------- */
        IntPtr item, pool = IntPtr.Zero, session = IntPtr.Zero; Size size = new Size { W = 1920, H = 1080 };
        if (!trial)
        {
        var interop = Factory("Windows.Graphics.Capture.GraphicsCaptureItem", "3628E81B-3CAC-4C60-B7F4-23CE0E0C3356");
        var itemId = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
        if (window != IntPtr.Zero) Com.Ok(Com.Call(interop, 3, (void*)window, &itemId, &item), "This window cannot be recorded");
        else Com.Ok(Com.Call(interop, 4, (void*)MonitorFromPoint((long)(uint)x | (long)y << 32, 2), &itemId, &item), "This screen cannot be recorded");
        Com.Ok(Com.Call(item, 7, &size), "Size");
        var pools = Factory("Windows.Graphics.Capture.Direct3D11CaptureFramePool", "589B103F-6BBC-5DF5-A991-02E28B3B66D5");
        Com.Ok(Com.Call(pools, 6, (void*)direct, Com.N(87), Com.N(3), Com.N(*(long*)&size), &pool), "Pictures");
        Com.Ok(Com.Call(pool, 10, (void*)item, &session), "Pictures");
        var s3 = Com.TryAs(session, "F2CDD966-22AE-5EA1-9596-3A289344C3BE"); if (s3 != IntPtr.Zero) Com.Call(s3, 7, Com.N(0)); // no yellow frame
        var s2 = Com.TryAs(session, "2C39AE40-7D2E-5044-804E-8B6799D4CF9E"); if (s2 != IntPtr.Zero) Com.Call(s2, 7, Com.N(pointer ? 1 : 0));
        var s5 = Com.TryAs(session, "67C0EA62-1F85-5061-925A-239BE0AC09CB"); if (s5 != IntPtr.Zero) Com.Call(s5, 7, Com.N(10000));
        }

        /* ---------- To the colors of a video ---------- */
        // The graphics card also makes it smaller, when that is wished. `most` is the short side.
        var by = most > 0 ? Math.Min(1.0, (double)most / Math.Min(size.W, size.H)) : 1.0;
        int W = (int)Math.Round(size.W * by) & ~1, H = (int)Math.Round(size.H * by) & ~1;
        var video = Com.As(device, "10EC4D5B-975A-4689-B9E4-D0AAC30FE333"); var draw = Com.As(context, "61F21C45-3C0E-4A74-9CEA-67100D9AD5E4");
        var about = stackalloc uint[10] { 0, (uint)fps, 1, (uint)size.W, (uint)size.H, (uint)fps, 1, (uint)W, (uint)H, 1 };
        IntPtr ways, turn; Com.Ok(Com.Call(video, 10, about, &ways), "Colors"); Com.Ok(Com.Call(video, 4, (void*)ways, Com.N(0), &turn), "Colors");
        uint fromRgb = 32, toVideo = 4 | 16; Com.Call(draw, 28, (void*)turn, Com.N(0), &fromRgb); Com.Call(draw, 15, (void*)turn, &toVideo); Com.Call(draw, 37, (void*)turn, Com.N(0), Com.N(0));
        const int COPIES = 8;
        var frames = new IntPtr[COPIES]; var views = new IntPtr[COPIES];
        var texture = stackalloc uint[11] { (uint)W, (uint)H, 1, 1, 103, 1, 0, 0, 0x20 | 0x400, 0, 0 };
        var plain = stackalloc uint[4] { 1, 0, 0, 0 };
        for (var i = 0; i < COPIES; i++) { IntPtr t, v; Com.Ok(Com.Call(device, 5, texture, null, &t), "Memory"); Com.Ok(Com.Call(video, 9, (void*)t, (void*)ways, plain, &v), "Memory"); frames[i] = t; views[i] = v; }

        /* ---------- The encoder of the graphics card ---------- */
        Com.Ok(MFStartup(0x20070, 0), "Encoder");
        uint token; IntPtr manager; Com.Ok(MFCreateDXGIDeviceManager(&token, &manager), "Encoder"); Com.Ok(Com.Call(manager, 7, (void*)device, Com.N(token)), "Encoder");
        IntPtr* found; uint count; var wanted = stackalloc Guid[2] { VIDEO, H264 };
        Com.Ok(MFTEnumEx(new Guid("f79eac7d-e545-4387-bdee-d647d7bde42a"), 0x44, null, wanted, &found, &count), "Encoder");
        IntPtr coder = IntPtr.Zero; var transform = new Guid("bf94c121-5b05-4e6f-8000-ba598961414d"); var why = "none found";
        for (uint i = 0; i < count && coder == IntPtr.Zero; i++)
        {
            IntPtr c, attributes; if (Com.Call(found[i], 33, &transform, &c) < 0) continue;
            Com.Call(c, 8, &attributes); Set(attributes, "e5666d6b-3422-4eb6-a421-da7db1f8e207", 1);
            var hr = Com.Call(c, 23, Com.N(2), (void*)manager);
            if (hr >= 0)
            {
                var o = Com.TryAs(c, "901db4c7-31ce-41a2-85dc-8fa0bf41b8da");
                if (o != IntPtr.Zero) { Tune(o, "1c0608e9-370c-4710-8a58-cb6181c42423", steady ? 0u : 2u); Tune(o, "f7222374-2144-4815-b550-a37f8e12ee52", (uint)bits); Tune(o, "95f31b26-95a4-41aa-9303-246a7fc6eef1", (uint)(fps * whole)); Tune(o, "8d390aac-dc5c-4200-b57f-814d04babab2", 0); }
                var to = Type(H264, W, H, fps); Set(to, "20332624-fb0d-4d9e-bd0d-cbf6786c102e", (uint)bits); Set(to, "ad76a80b-2d5c-4e0b-b375-64e520137036", 100);
                hr = Com.Call(c, 16, Com.N(0), (void*)to, Com.N(0)); if (hr >= 0) hr = Com.Call(c, 15, Com.N(0), (void*)Type(NV12, W, H, fps), Com.N(0));
            }
            if (hr >= 0) coder = c; else why = "0x" + hr.ToString("X8");
        }
        if (coder == IntPtr.Zero) throw new Exception("No encoder in the graphics card: " + why);
        var codec = Com.TryAs(coder, "901db4c7-31ce-41a2-85dc-8fa0bf41b8da");
        var events = Com.As(coder, "2CD0BD52-BCD5-4B89-B62C-EADC0C031E7D");
        byte[] header = new byte[0];
        { IntPtr t; var g = new Guid("3c036de7-3ad0-4c9e-9216-ee6d6ac21cb3"); uint n; if (Com.Call(coder, 18, Com.N(0), &t) >= 0 && Com.Call(t, 14, &g, &n) >= 0 && n > 0) { header = new byte[n]; fixed (byte* p = header) Com.Call(t, 15, &g, p, Com.N(n), null); } }

        var free = 0; var over = new ManualResetEvent(false); var asked = new AutoResetEvent(false); Exception broken = null;
        var reader = new Thread(() =>
        {
            try
            {
                var clean = new Guid("9cdf01d8-a0f0-43ba-b077-eaa06cbd728a"); var bytes = new byte[1 << 20];
                while (true)
                {
                    IntPtr e; int type; Com.Ok(Com.Call(events, 3, Com.N(0), &e), "Encoder"); Com.Call(e, 33, &type); Com.Free(e);
                    if (type == 601) { Interlocked.Increment(ref free); asked.Set(); }
                    else if (type == 603) break;
                    else if (type == 602)
                    {
                        Output o = new Output(); uint status;
                        var info = stackalloc uint[3]; Com.Call(coder, 7, Com.N(0), info);
                        var hr = Com.Call(coder, 25, Com.N(0), Com.N(1), &o, &status);
                        if (hr == unchecked((int)0xC00D6D61)) { IntPtr t; if (Com.Call(coder, 14, Com.N(0), Com.N(0), &t) >= 0) Com.Call(coder, 16, Com.N(0), (void*)t, Com.N(0)); continue; } // the encoder settled on its format
                        Com.Ok(hr, "Encoder");
                        IntPtr buffer; long time; uint key = 0, max, length; byte* data;
                        Com.Call(o.sample, 35, &time); Com.Call(o.sample, 7, &clean, &key); Com.Ok(Com.Call(o.sample, 41, &buffer), "Encoder");
                        Com.Ok(Com.Call(buffer, 3, &data, &max, &length), "Encoder");
                        var n = (int)length; if (bytes.Length < n + header.Length) bytes = new byte[(n + header.Length) * 2];
                        Marshal.Copy((IntPtr)data, bytes, 0, n); Com.Call(buffer, 4);
                        if (key != 0 && !HasHeader(bytes, n) && header.Length > 0) { Buffer.BlockCopy(bytes, 0, bytes, header.Length, n); Buffer.BlockCopy(header, 0, bytes, 0, header.Length); n += header.Length; }
                        if (!trial) Program.Send(2, key != 0, time, bytes, n);
                        Com.Free(buffer); Com.Free(o.sample); Com.Free(o.events);
                    }
                }
            }
            catch (Exception e) { broken = e; }
            over.Set();
        }) { IsBackground = true };
        reader.Start();
        Com.Call(coder, 23, Com.N(0x10000000), null); Com.Ok(Com.Call(coder, 23, Com.N(0x10000003), null), "Encoder");
        if (!trial) Com.Ok(Com.Call(session, 6), "Start");
        if (!trial) Program.Say(1, "{\"width\":" + W + ",\"height\":" + H + "}");

        /* ---------- One picture after the other ---------- */
        long last = 0, came = 0, period = 10000000L / fps, due = 0; var at = 0; var some = false; int taken = 0, late = 0, skipped = 0;
        var textureId = new Guid(TEXTURE); var inputAbout = stackalloc uint[4] { 0, 1, 0, 0 };
        Action<long> encode = (time) =>
        {
            if (time <= last) time = last + 1;
            last = time; came = Program.Now();
            IntPtr sample, buffer; var id = new Guid(TEXTURE);
            Com.Ok(MFCreateDXGISurfaceBuffer(&id, frames[at], 0, 0, &buffer), "Picture"); Com.Call(buffer, 6, Com.N(W * H * 3 / 2));
            Com.Ok(MFCreateSample(&sample), "Picture"); Com.Call(sample, 42, (void*)buffer); Com.Call(sample, 36, Com.N(time)); Com.Call(sample, 38, Com.N(10000000 / fps));
            if (Program.Key) { Program.Key = false; if (codec != IntPtr.Zero) Tune(codec, "398c1b98-8353-475a-9ef2-8f265d260345", 1); }
            Interlocked.Decrement(ref free);
            Com.Ok(Com.Call(coder, 24, Com.N(0), (void*)sample, Com.N(0)), "Encoder"); Com.Free(sample); Com.Free(buffer); taken++;
        };
        if (trial)
        {
            const int FIRST = 10; // an encoder needs a moment to begin
            long begun = Program.Now(), end = begun + 12000000, from = 0;
            while (Program.Now() < end && broken == null)
            {
                if (Volatile.Read(ref free) <= 0) { asked.WaitOne(8); continue; }
                at = (at + 1) % COPIES; encode(begun + taken * 10000000L / fps);
                if (taken == FIRST) from = Program.Now();
            }
            if (broken != null) throw broken;
            var seconds = (Program.Now() - from) / 1e7;
            Program.Say(1, "{\"pixels\":" + (taken > FIRST ? (long)((taken - FIRST) / seconds * W * H) : 0) + "}");
            return;
        }
        while (!Program.Stop && broken == null)
        {
            IntPtr frame; Com.Ok(Com.Call(pool, 7, &frame), "The window was closed");
            if (frame == IntPtr.Zero)
            {
                // A still screen sends nothing. The same picture is written again, so the file goes on, or at once when a whole one is asked for.
                if (some && Volatile.Read(ref free) > 0 && (Program.Now() - came > 5000000 || Program.Key)) encode(Program.Now());
                Thread.Sleep(1); continue;
            }
            long time; Size now; Com.Call(frame, 7, &time); Com.Call(frame, 8, &now);
            if (some && time < due - period / 4) { skipped++; Close(frame); continue; }
            if (Volatile.Read(ref free) <= 0 && !asked.WaitOne(8)) { late++; Close(frame); Program.Say(1, "{\"late\":" + late + "}"); continue; }
            if (Volatile.Read(ref free) <= 0) { late++; Close(frame); Program.Say(1, "{\"late\":" + late + "}"); continue; }
            IntPtr surface, picture, view; Com.Ok(Com.Call(frame, 6, &surface), "Picture"); var access = Com.As(surface, "A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1"); Com.Ok(Com.Call(access, 3, &textureId, &picture), "Picture");
            at = (at + 1) % COPIES;
            Com.Ok(Com.Call(video, 8, (void*)picture, (void*)ways, inputAbout, &view), "Picture");
            // A window that changed its size is shown whole, with black around it.
            var part = new Rect { R = Math.Min(now.W, size.W), B = Math.Min(now.H, size.H) }; var scale = Math.Min((double)W / part.R, (double)H / part.B); int w = Math.Min(W, (int)Math.Round(part.R * scale)), h = Math.Min(H, (int)Math.Round(part.B * scale));
            var place = new Rect { L = (W - w) / 2, T = (H - h) / 2, R = (W - w) / 2 + w, B = (H - h) / 2 + h };
            Com.Call(draw, 30, (void*)turn, Com.N(0), Com.N(1), &part); Com.Call(draw, 31, (void*)turn, Com.N(0), Com.N(1), &place);
            var stream = stackalloc byte[72]; for (var i = 0; i < 72; i++) stream[i] = 0; *(int*)stream = 1; *(IntPtr*)(stream + 32) = view;
            Com.Ok(Com.Call(draw, 53, (void*)turn, (void*)views[at], Com.N(0), Com.N(1), stream), "Colors");
            Com.Free(view); Com.Free(picture); Com.Free(access); Com.Free(surface); Close(frame);
            due = due + period > time ? due + period : time + period; // on average exactly as many as wished, also when the screen has another speed
            some = true; encode(time);
            if (now.W != size.W || now.H != size.H) { if (now.W > 0 && now.H > 0) { size = now; Com.Call(pool, 6, (void*)direct, Com.N(87), Com.N(3), Com.N(*(long*)&size)); } }
        }
        if (broken != null) throw broken;
        if (some && Volatile.Read(ref free) > 0) encode(Program.Now()); // the last picture stands until the end
        Com.Call(coder, 23, Com.N(0x10000002), null); Com.Call(coder, 23, Com.N(1), null);
        over.WaitOne(3000);
        Program.Say(1, "{\"taken\":" + taken + ",\"late\":" + late + ",\"skipped\":" + skipped + "}");
        Close(session); Close(pool);
    }
}

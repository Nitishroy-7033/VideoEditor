// Calls into Windows by the place of a method in its interface. So no extra library is needed, and the program stays small.
using System;
using System.Runtime.InteropServices;

unsafe static class Com
{
    public static void Ok(int hr, string what) { if (hr < 0) throw new Exception(what + " 0x" + hr.ToString("X8")); }
    static void** V(IntPtr o) { return *(void***)o; }
    public static IntPtr As(IntPtr o, string iid) { IntPtr r; var g = new Guid(iid); Ok(((delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)V(o)[0])(o, &g, &r), "QueryInterface " + iid); return r; }
    public static IntPtr TryAs(IntPtr o, string iid) { IntPtr r; var g = new Guid(iid); return ((delegate* unmanaged[Stdcall]<IntPtr, Guid*, IntPtr*, int>)V(o)[0])(o, &g, &r) < 0 ? IntPtr.Zero : r; }
    public static void Free(IntPtr o) { if (o != IntPtr.Zero) ((delegate* unmanaged[Stdcall]<IntPtr, uint>)V(o)[2])(o); }
    public static int Call(IntPtr o, int n) { return ((delegate* unmanaged[Stdcall]<IntPtr, int>)V(o)[n])(o); }
    public static int Call(IntPtr o, int n, void* a) { return ((delegate* unmanaged[Stdcall]<IntPtr, void*, int>)V(o)[n])(o, a); }
    public static int Call(IntPtr o, int n, void* a, void* b) { return ((delegate* unmanaged[Stdcall]<IntPtr, void*, void*, int>)V(o)[n])(o, a, b); }
    public static int Call(IntPtr o, int n, void* a, void* b, void* c) { return ((delegate* unmanaged[Stdcall]<IntPtr, void*, void*, void*, int>)V(o)[n])(o, a, b, c); }
    public static int Call(IntPtr o, int n, void* a, void* b, void* c, void* d) { return ((delegate* unmanaged[Stdcall]<IntPtr, void*, void*, void*, void*, int>)V(o)[n])(o, a, b, c, d); }
    public static int Call(IntPtr o, int n, void* a, void* b, void* c, void* d, void* e) { return ((delegate* unmanaged[Stdcall]<IntPtr, void*, void*, void*, void*, void*, int>)V(o)[n])(o, a, b, c, d, e); }
    /// <summary>A number in the place of a pointer. On 64 bits every small argument is passed the same way.</summary>
    public static void* N(long v) { return (void*)v; }
}

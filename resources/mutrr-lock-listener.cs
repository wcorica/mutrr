// Mutrr hold-then-Space lock helper for Windows.
//
// While every key of the dictation hotkey is held, this catches Space, reports
// it as "SPACE_DOWN", and keeps it from reaching Windows or the app in front
// (Ctrl+Win+Space is a reserved Windows shortcut, so it can't be registered).
// It never reports, stores or blocks any other key.
//
// Usage: mutrr-lock-listener.exe <hotkey> <parent process id>
// Built by scripts/build-mutrr-lock-listener.js with the compiler that ships in Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class MutrrLockListener
{
    const int WH_KEYBOARD_LL = 13, VK_SPACE = 0x20;
    const int WM_KEYDOWN = 0x100, WM_KEYUP = 0x101, WM_SYSKEYDOWN = 0x104, WM_SYSKEYUP = 0x105;

    [StructLayout(LayoutKind.Sequential)]
    struct KBDLLHOOKSTRUCT { public uint vkCode, scanCode, flags, time; public UIntPtr extra; }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int x, y; }

    delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr SetWindowsHookEx(int id, HookProc proc, IntPtr module, uint thread);
    [DllImport("user32.dll")]
    static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")]
    static extern short GetAsyncKeyState(int vk);
    [DllImport("user32.dll")]
    static extern int GetMessage(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr GetModuleHandle(string name);

    // Each entry is a set of alternatives (left or right Windows key), one of which must be held.
    static readonly List<int[]> required = new List<int[]>();
    static readonly HookProc proc = OnKey; // a static reference, so it is never collected
    static readonly AutoResetEvent pressed = new AutoResetEvent(false);
    static bool caught;

    static bool IsDown(int vk) { return (GetAsyncKeyState(vk) & 0x8000) != 0; }

    static bool HotkeyHeld()
    {
        foreach (int[] alternatives in required)
        {
            bool held = false;
            foreach (int vk in alternatives) held |= IsDown(vk);
            if (!held) return false;
        }
        return true;
    }

    static IntPtr OnKey(int code, IntPtr wParam, IntPtr lParam)
    {
        if (code == 0)
        {
            var key = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
            if (key.vkCode == VK_SPACE)
            {
                int message = wParam.ToInt32();
                if (message == WM_KEYDOWN || message == WM_SYSKEYDOWN)
                {
                    if (caught) return (IntPtr)1; // auto-repeat of a caught press
                    if (HotkeyHeld())
                    {
                        caught = true;
                        pressed.Set();
                        return (IntPtr)1;
                    }
                }
                else if (caught && (message == WM_KEYUP || message == WM_SYSKEYUP))
                {
                    caught = false;
                    return (IntPtr)1;
                }
            }
        }
        return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    }

    static bool Parse(string hotkey)
    {
        foreach (string part in hotkey.Split('+'))
        {
            string name = part.Trim().ToLowerInvariant();
            int number;
            switch (name)
            {
                case "control": case "ctrl": case "commandorcontrol": case "cmdorctrl":
                    required.Add(new[] { 0x11 }); break;
                case "alt": case "option": required.Add(new[] { 0x12 }); break;
                case "shift": required.Add(new[] { 0x10 }); break;
                case "super": case "meta": case "win": case "command": case "cmd":
                    required.Add(new[] { 0x5B, 0x5C }); break;
                case "rightcontrol": case "rightctrl": required.Add(new[] { 0xA3 }); break;
                case "rightalt": case "rightoption": required.Add(new[] { 0xA5 }); break;
                case "rightshift": required.Add(new[] { 0xA1 }); break;
                case "rightsuper": case "rightwin": case "rightmeta": case "rightcommand": case "rightcmd":
                    required.Add(new[] { 0x5C }); break;
                default:
                    if (name.Length > 1 && name[0] == 'f' && int.TryParse(name.Substring(1), out number)
                        && number >= 1 && number <= 24)
                    {
                        required.Add(new[] { 0x6F + number });
                        break;
                    }
                    return false;
            }
        }
        return required.Count > 0;
    }

    static int Main(string[] args)
    {
        int parentId;
        if (args.Length < 2 || !Parse(args[0]) || !int.TryParse(args[1], out parentId)) return 2;

        // Never outlive Mutrr: a helper left behind would keep catching Space.
        Process parent;
        try { parent = Process.GetProcessById(parentId); } catch (ArgumentException) { return 0; }
        var watcher = new Thread(delegate() { parent.WaitForExit(); Environment.Exit(0); });
        watcher.IsBackground = true;
        watcher.Start();

        // Writing happens off the hook thread, which Windows requires to answer quickly.
        var writer = new Thread(delegate()
        {
            try
            {
                while (true)
                {
                    pressed.WaitOne();
                    Console.Out.Write("SPACE_DOWN\n");
                    Console.Out.Flush();
                }
            }
            catch (System.IO.IOException) { Environment.Exit(0); }
        });
        writer.IsBackground = true;

        IntPtr hook = SetWindowsHookEx(WH_KEYBOARD_LL, proc, GetModuleHandle(null), 0);
        if (hook == IntPtr.Zero) return 1;
        Console.Out.Write("READY\n");
        Console.Out.Flush();
        writer.Start();

        MSG msg;
        while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { }
        return 0;
    }
}

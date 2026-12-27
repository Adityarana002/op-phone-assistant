// OP's eyes and hands: takes pictures of the apps it may use, and clicks and types in them. hands.js starts this and decides what's allowed.
// Windows compiles it when it starts, with the old C# 5 rules. It checks the app under every click and key itself, and stops when the user touches the laptop.
using System; using System.Collections; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging;
using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Threading.Tasks; using System.Windows.Forms; using System.Web.Script.Serialization;
using System.Windows.Automation;
namespace OP {
public class Bar : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80 | 0x8; return p; } }
}
public static class Hands {
  [StructLayout(LayoutKind.Sequential)] struct PT { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct RC { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct LII { public uint size, time; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public int data; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI m; [FieldOffset(0)] public KI k; }
  [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public U u; }
  delegate bool EnumCb(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, IN[] i, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out PT p);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LII l);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumCb cb, IntPtr l);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr h, uint a);
  [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint f, bool inherit, uint access);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr d);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RC r, int n);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int r, int n);

  static readonly JavaScriptSerializer J = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
  static readonly object outLock = new object(); static TextWriter Out;
  static readonly Queue<Dictionary<string, object>> todo = new Queue<Dictionary<string, object>>();
  static HashSet<string> allow = new HashSet<string>(); static string chromeDir = "";
  static volatile bool on = false, halt = false, busy = false; static PT left; static uint tick; static double scale = 1;
  static Bar bar; static Label words; static int me;
  class Stop : Exception { public Stop(string m) : base(m) {} }

  static void Say(object o) { lock (outLock) { Out.WriteLine(J.Serialize(o)); Out.Flush(); } }
  static uint LastInput() { LII l = new LII(); l.size = 8; GetLastInputInfo(ref l); return l.time; }
  static void Mark() { Thread.Sleep(35); GetCursorPos(out left); tick = LastInput(); }

  public static void Run() {
    SetProcessDPIAware(); me = Process.GetCurrentProcess().Id;
    Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)); TextReader In = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
    Thread ui = new Thread(Ui); ui.SetApartmentState(ApartmentState.STA); ui.IsBackground = true; ui.Start(); while (bar == null || !bar.IsHandleCreated) Thread.Sleep(20);
    Thread work = new Thread(Work); work.IsBackground = true; work.Start(); Say(new { ev = "ready" });
    string line; while ((line = In.ReadLine()) != null) {
      Dictionary<string, object> m; try { m = J.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
      if (S(m, "do") == "halt") { halt = true; on = false; Show(false); continue; }
      lock (todo) { todo.Enqueue(m); Monitor.Pulse(todo); }
    }
    halt = true; Thread.Sleep(80); Environment.Exit(0);
  }
  static void Ui() {
    Bar b = new Bar(); b.FormBorderStyle = FormBorderStyle.None; b.ShowInTaskbar = false; b.TopMost = true; b.BackColor = Color.FromArgb(17, 24, 35); b.StartPosition = FormStartPosition.Manual; b.Size = new Size(520, 52);
    Rectangle a = Screen.PrimaryScreen.WorkingArea; b.Location = new Point(a.Left + (a.Width - 520) / 2, a.Bottom - 62);
    words = new Label(); words.ForeColor = Color.White; words.Font = new Font("Segoe UI", 11); words.TextAlign = ContentAlignment.MiddleLeft; words.AutoEllipsis = true; words.SetBounds(16, 0, 390, 52); b.Controls.Add(words);
    Button s = new Button(); s.Text = "Stop"; s.Font = new Font("Segoe UI", 11, FontStyle.Bold); s.BackColor = Color.FromArgb(255, 159, 128); s.ForeColor = Color.FromArgb(17, 24, 35); s.FlatStyle = FlatStyle.Flat; s.FlatAppearance.BorderSize = 0; s.SetBounds(414, 8, 96, 36);
    s.Click += delegate { halt = true; on = false; b.Hide(); Say(new { ev = "stop" }); }; b.Controls.Add(s);
    IntPtr h = b.Handle; SetWindowDisplayAffinity(h, 0x11); // keeps the bar out of OP's pictures
    System.Windows.Forms.Timer t = new System.Windows.Forms.Timer(); t.Interval = 100; t.Tick += delegate { if (on && !busy && Touched()) { halt = true; on = false; b.Hide(); Say(new { ev = "taken" }); } }; t.Start();
    bar = b; Application.Run();
  }
  // Something other than us moved the mouse, clicked or pressed a key. A tiny nudge of the mouse doesn't count.
  static bool Touched() {
    uint now = LastInput(); if (now == tick) return false; PT p; GetCursorPos(out p); int d = Math.Abs(p.X - left.X) + Math.Abs(p.Y - left.Y);
    if (busy) return false; if (d > 0 && d < 15) { tick = now; return false; } return true;
  }
  static void Show(bool yes) { bar.BeginInvoke((Action)delegate { if (yes) { bar.Show(); bar.TopMost = true; } else bar.Hide(); }); }
  static void Work() {
    while (true) {
      Dictionary<string, object> m; lock (todo) { while (todo.Count == 0) Monitor.Wait(todo); m = todo.Dequeue(); }
      object id = m.ContainsKey("id") ? m["id"] : null;
      try { object r = Do(m); Say(new { id = id, ok = r }); }
      catch (Stop e) { Say(new { id = id, no = e.Message }); }
      catch (Exception e) { Say(new { id = id, no = "It didn't work: " + e.Message }); }
      finally { busy = false; }
    }
  }
  static string S(Dictionary<string, object> m, string k) { return m.ContainsKey(k) && m[k] != null ? Convert.ToString(m[k], System.Globalization.CultureInfo.InvariantCulture) : ""; }
  static int N(Dictionary<string, object> m, string k) { double d; double.TryParse(S(m, k), System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out d); return (int)Math.Round(d); }
  static PT At(Dictionary<string, object> m, string x, string y) { PT p; p.X = (int)Math.Round(N(m, x) / scale); p.Y = (int)Math.Round(N(m, y) / scale); return p; }

  /* ---- which app a window belongs to. "" means OP may not touch or see it. ---- */
  static readonly Dictionary<uint, string> known = new Dictionary<uint, string>();
  static string Text(IntPtr h) { StringBuilder s = new StringBuilder(400); GetWindowText(h, s, 400); return s.ToString(); }
  static string Class(IntPtr h) { StringBuilder s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  static string App(IntPtr h) {
    if (h == IntPtr.Zero) return ""; uint pid; GetWindowThreadProcessId(h, out pid); string a;
    if (!known.TryGetValue(pid, out a)) {
      a = ""; try { string n = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant();
        if (n == "notepad") a = "notepad"; else if (n == "explorer") a = "files";
        else if (n == "chrome" && chromeDir != "") using (System.Management.ManagementObjectSearcher q = new System.Management.ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE ProcessId=" + pid)) foreach (System.Management.ManagementObject o in q.Get()) if (Convert.ToString(o["CommandLine"]).IndexOf(chromeDir, StringComparison.OrdinalIgnoreCase) >= 0) a = "chrome";
      } catch { return ""; }
      known[pid] = a;
    }
    if (a == "files") { string c = Class(h); if (!(c == "CabinetWClass" || c == "#32768" || c == "OperationStatusWindow" || (c == "#32770" && Text(h) != "Run"))) return ""; } // not the taskbar, Start, the desktop or Run
    return allow.Contains(a) ? a : "";
  }
  static void Awake() {
    IntPtr d = OpenInputDesktop(0, false, 1); StringBuilder s = new StringBuilder(100); int n; if (d != IntPtr.Zero) { GetUserObjectInformation(d, 2, s, 200, out n); CloseDesktop(d); }
    if (s.ToString() != "Default") throw new Stop("The laptop is locked, or Windows is asking for permission. Only the user can do that part, on the laptop.");
  }
  static void Check() { if (halt || !on) throw new Stop("Stopped."); }
  static string Front(bool must) { string a = App(GetForegroundWindow()); if (must && a == "") throw new Stop("The window in front isn't an app you may use. Bring your app back with open."); return a; }

  static object Do(Dictionary<string, object> m) {
    string d = S(m, "do");
    if (d == "start") {
      allow = new HashSet<string>(((IEnumerable)m["allow"]).Cast<object>().Select(o => o.ToString())); chromeDir = S(m, "chrome"); known.Clear(); Awake(); string w = S(m, "label");
      bar.Invoke((Action)delegate { words.Text = w; }); halt = false; Mark(); on = true; Show(true); return true;
    }
    if (d == "end") { on = false; Show(false); return true; }
    Check(); Awake();
    if (d == "look") return Look();
    if (d == "probe") return Probe(m);
    busy = true;
    if (Touched2()) { halt = true; on = false; Show(false); Say(new { ev = "taken" }); throw new Stop("The user is using the laptop."); }
    try {
      if (d == "open") Open(S(m, "app"), S(m, "arg"));
      else if (d == "click") {
        PT p = At(m, "x", "y"); Hit(p); int times = Math.Max(1, N(m, "times")); bool r = S(m, "button") == "right"; Move(p); Hit(p);
        for (int i = 0; i < times; i++) { Mouse(r ? 8u : 2u, 0); Thread.Sleep(30); Mouse(r ? 16u : 4u, 0); Thread.Sleep(70); }
      } else if (d == "drag") {
        PT a = At(m, "x", "y"), b = At(m, "x2", "y2"); Hit(a); Hit(b); Move(a); Mouse(2, 0);
        try { for (int i = 1; i <= 12; i++) { Thread.Sleep(20); SetCursorPos(a.X + (b.X - a.X) * i / 12, a.Y + (b.Y - a.Y) * i / 12); } Thread.Sleep(60); } finally { Mouse(4, 0); }
      } else if (d == "scroll") { PT p = At(m, "x", "y"); Hit(p); Move(p); int n = Math.Max(-20, Math.Min(20, N(m, "amount"))); for (int i = 0; i < Math.Abs(n); i++) { Check(); Mouse(0x800, n > 0 ? -120 : 120); Thread.Sleep(25); } }
      else if (d == "type") Type(S(m, "text"));
      else if (d == "key") Key(((IEnumerable)m["vk"]).Cast<object>().Select(o => (ushort)Convert.ToInt32(o)).ToArray());
      else throw new Stop("I don't know that action.");
    } finally { Mark(); busy = false; }
    return true;
  }
  static bool Touched2() { uint now = LastInput(); if (now == tick) return false; PT p; GetCursorPos(out p); int x = Math.Abs(p.X - left.X) + Math.Abs(p.Y - left.Y); return x == 0 || x >= 15; }
  static void Hit(PT p) { Check(); if (App(GetAncestor(WindowFromPoint(p), 2)) == "") throw new Stop("That spot isn't in an app you may use."); }
  static void Move(PT p) { SetCursorPos(p.X, p.Y); Thread.Sleep(60); }
  static void Mouse(uint f, int data) { IN i = new IN(); i.type = 0; i.u.m.flags = f; i.u.m.data = data; Send(i); }
  static void Send(params IN[] i) { if (SendInput((uint)i.Length, i, Marshal.SizeOf(typeof(IN))) != i.Length) throw new Stop("Windows blocked that click or key."); }
  static IN K(ushort vk, ushort ch, bool up) { IN i = new IN(); i.type = 1; i.u.k.vk = vk; i.u.k.scan = ch; i.u.k.flags = (ch != 0 ? 4u : 0u) | (up ? 2u : 0u) | (vk >= 33 && vk <= 46 ? 1u : 0u); return i; }
  static void Type(string s) {
    PT at; GetCursorPos(out at); IntPtr w = GetForegroundWindow(); Front(true);
    foreach (char c in s.Replace("\r", "")) {
      Check(); PT p; GetCursorPos(out p); if (Math.Abs(p.X - at.X) + Math.Abs(p.Y - at.Y) >= 15) { halt = true; on = false; Show(false); Say(new { ev = "taken" }); throw new Stop("The user is using the laptop."); }
      if (GetForegroundWindow() != w) throw new Stop("Another window came to the front, so I stopped typing.");
      if (c == '\n') Send(K(13, 0, false), K(13, 0, true)); else if (c == '\t') Send(K(9, 0, false), K(9, 0, true)); else Send(K(0, c, false), K(0, c, true));
      Thread.Sleep(8);
    }
  }
  static void Key(ushort[] v) { Front(true); int n = 0; try { for (; n < v.Length; n++) { Send(K(v[n], 0, false)); Thread.Sleep(15); } } finally { for (int i = n - 1; i >= 0; i--) Send(K(v[i], 0, true)); } }
  static void Open(string app, string arg) {
    if (!allow.Contains(app)) throw new Stop("You may not use that app.");
    List<IntPtr> old = Tops(app);
    if (app == "chrome") { string exe = new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData) }.Select(d => Path.Combine(d, "Google\\Chrome\\Application\\chrome.exe")).FirstOrDefault(File.Exists); if (exe == null) throw new Stop("Chrome isn't installed.");
      if (old.Count == 0 || arg != "") Process.Start(exe, "--user-data-dir=\"" + chromeDir + "\" --no-first-run --no-default-browser-check --disable-sync --force-renderer-accessibility " + (arg != "" ? "\"" + arg + "\"" : "")); }
    else if (app == "notepad") { if (old.Count == 0 || arg != "") Process.Start("notepad.exe", arg != "" ? "\"" + arg + "\"" : ""); }
    else if (app == "files") { if (old.Count == 0 || arg != "") Process.Start("explorer.exe", "\"" + (arg != "" ? arg : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)) + "\""); }
    List<IntPtr> now = old; for (int i = 0; i < 40; i++) { Check(); Thread.Sleep(250); now = Tops(app); if (now.Count > 0 && (i > 5 || now.Any(h => !old.Contains(h)))) break; }
    if (now.Count == 0) throw new Stop("The app didn't open.");
    IntPtr w = now.FirstOrDefault(h => !old.Contains(h)); if (w == IntPtr.Zero) w = now[0];
    if (IsIconic(w)) ShowWindow(w, 9); if (GetForegroundWindow() != w) { SetForegroundWindow(w); Thread.Sleep(80); if (GetForegroundWindow() != w) { Send(K(0x12, 0, false), K(0x12, 0, true)); SetForegroundWindow(w); } }
    Thread.Sleep(500);
  }
  static List<IntPtr> Tops(string app) { List<IntPtr> l = new List<IntPtr>(); foreach (IntPtr h in All()) if (Text(h) != "" && App(h) == app) l.Add(h); return l; }
  static List<IntPtr> All() { // top one first
    List<IntPtr> l = new List<IntPtr>(); EnumWindows(delegate(IntPtr h, IntPtr x) { int c; uint pid; GetWindowThreadProcessId(h, out pid); if (pid != me && IsWindowVisible(h) && (DwmGetWindowAttribute(h, 14, out c, 4) != 0 || c == 0)) l.Add(h); return true; }, IntPtr.Zero); return l;
  }

  /* ---- a picture of the screen with everything but the allowed apps blacked out ---- */
  static object Look() {
    Rectangle b = Screen.PrimaryScreen.Bounds; scale = Math.Min(1.0, 1280.0 / b.Width); int w = (int)(b.Width * scale), h = (int)(b.Height * scale); string front = Front(false), title = front == "" ? "" : Text(GetForegroundWindow());
    using (Bitmap full = new Bitmap(b.Width, b.Height)) using (Graphics g = Graphics.FromImage(full)) using (Region hide = new Region(b)) using (Region over = new Region()) {
      over.MakeEmpty();
      List<KeyValuePair<Rectangle, bool>> w1 = Rects(); g.CopyFromScreen(b.Location, Point.Empty, b.Size); List<KeyValuePair<Rectangle, bool>> w2 = Rects(); // windows can move while the picture is taken, so both have to agree
      if (w1.Count != w2.Count || !w1.SequenceEqual(w2)) { Thread.Sleep(300); w1 = Rects(); g.CopyFromScreen(b.Location, Point.Empty, b.Size); if (!w1.SequenceEqual(Rects())) throw new Stop("The windows are still moving. Look again in a moment."); }
      foreach (KeyValuePair<Rectangle, bool> r in w1) { if (r.Value) using (Region mine = new Region(r.Key)) { mine.Exclude(over); hide.Exclude(mine); } over.Union(r.Key); }
      g.FillRegion(Brushes.Black, hide);
      using (Bitmap small = new Bitmap(w, h)) using (Graphics s = Graphics.FromImage(small)) using (MemoryStream o = new MemoryStream()) {
        s.InterpolationMode = InterpolationMode.HighQualityBicubic; s.DrawImage(full, 0, 0, w, h); PT p; GetCursorPos(out p); using (Pen pen = new Pen(Color.OrangeRed, 2)) s.DrawEllipse(pen, (float)(p.X * scale) - 6, (float)(p.Y * scale) - 6, 12, 12);
        EncoderParameters q = new EncoderParameters(1); q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 78L); small.Save(o, ImageCodecInfo.GetImageEncoders().First(c => c.MimeType == "image/jpeg"), q);
        return new { img = Convert.ToBase64String(o.ToArray()), w = w, h = h, app = front, title = title };
      }
    }
  }
  static List<KeyValuePair<Rectangle, bool>> Rects() {
    List<KeyValuePair<Rectangle, bool>> l = new List<KeyValuePair<Rectangle, bool>>();
    foreach (IntPtr h in All()) { RC r; if ((GetWindowLong(h, -20) & 0x20) != 0 || IsIconic(h) || DwmGetWindowAttribute(h, 9, out r, 16) != 0 || r.R <= r.L || r.B <= r.T) continue; l.Add(new KeyValuePair<Rectangle, bool>(Rectangle.FromLTRB(r.L, r.T, r.R, r.B), App(h) != "")); }
    return l;
  }

  /* ---- what is under a point, or has the keyboard ---- */
  static readonly HashSet<string> useful = new HashSet<string> { "Button", "Hyperlink", "MenuItem", "SplitButton", "CheckBox", "RadioButton", "TabItem", "ListItem", "TreeItem", "Edit", "Document", "ComboBox" };
  static object Probe(Dictionary<string, object> m) {
    bool keys = S(m, "focus") != ""; PT p = At(m, "x", "y"); IntPtr h = keys ? GetForegroundWindow() : GetAncestor(WindowFromPoint(p), 2); string app = App(h), name = "", type = ""; bool pass = false, found = false;
    if (app != "") {
      Task t = Task.Run(delegate {
        AutomationElement e = keys ? AutomationElement.FocusedElement : AutomationElement.FromPoint(new System.Windows.Point(p.X, p.Y)); if (e == null) return; AutomationElement first = e;
        for (int i = 0; i < 5 && e != null; i++) { string k = e.Current.ControlType.ProgrammaticName.Replace("ControlType.", ""); if (e.Current.IsPassword) pass = true; if (useful.Contains(k)) { first = e; break; } if (keys) break; e = TreeWalker.ControlViewWalker.GetParent(e); }
        name = first.Current.Name ?? ""; type = first.Current.ControlType.ProgrammaticName.Replace("ControlType.", ""); found = true;
      });
      try { t.Wait(2000); } catch { found = false; }
    }
    return new { app = app, title = app == "" ? "" : Text(h), dialog = Class(h) == "#32770", name = name.Length > 120 ? name.Substring(0, 120) : name, type = type, password = pass, found = found };
  }
}
}

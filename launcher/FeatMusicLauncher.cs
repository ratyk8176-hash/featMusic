using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("featMusic")]
[assembly: AssemblyDescription("featMusic")]
[assembly: AssemblyConfiguration("")]
[assembly: AssemblyCompany("featMusic")]
[assembly: AssemblyProduct("featMusic")]
[assembly: AssemblyCopyright("Copyright © 2026 featMusic (MIT)")]
[assembly: AssemblyTrademark("featMusic")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace FeatMusicDesktop
{
    static class NativeMethods
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool SetDllDirectory(string lpPathName);

        [DllImport("shell32.dll", SetLastError = true)]
        public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string AppID);

        [DllImport("dwmapi.dll", PreserveSig = true)]
        public static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);

        public const int DWMWA_USE_IMMUTABLE_DARK_MODE = 20;
        public const int DWMWA_CAPTION_COLOR = 35;
        public const int DWMWA_BORDER_COLOR = 34;
    }

    static class Program
    {
        private const string ServerUrl = "http://127.0.0.1:3000";
        private const string MutexName = "Local\\featMusicDesktopMutex";
        private const string ShowSignalName = "Local\\featMusicShowWindowEvent";

        [STAThread]
        static void Main()
        {
            try { NativeMethods.SetCurrentProcessExplicitAppUserModelID("com.featmusic.desktop"); } catch { }
            string appDir = ResolveAppDirectory();
            if (!string.IsNullOrEmpty(appDir))
            {
                string libDir = Path.Combine(appDir, "launcher", "lib");
                if (Directory.Exists(libDir))
                {
                    NativeMethods.SetDllDirectory(libDir);
                    AppDomain.CurrentDomain.AssemblyResolve += delegate(object sender, ResolveEventArgs args)
                    {
                        try
                        {
                            string shortName = new AssemblyName(args.Name).Name + ".dll";
                            string candidate = Path.Combine(libDir, shortName);
                            if (File.Exists(candidate))
                                return Assembly.LoadFrom(candidate);
                        }
                        catch { }
                        return null;
                    };
                }
            }

            bool isNewInstance;
            using (Mutex mutex = new Mutex(true, MutexName, out isNewInstance))
            {
                if (!isNewInstance)
                {
                    try
                    {
                        using (EventWaitHandle showEv = EventWaitHandle.OpenExisting(ShowSignalName))
                        {
                            showEv.Set();
                        }
                    }
                    catch { }
                    return;
                }

                if (string.IsNullOrEmpty(appDir))
                {
                    MessageBox.Show(
                        "Не найдена папка проекта featMusic (package.json).\nРаспакуй featMusic.exe рядом с package.json и node_modules (требуется Node.js 20+).",
                        "featMusic",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                RunDesktopApp(appDir);
            }
        }

        private static void RunDesktopApp(string appDir)
        {
            Application.Run(new MainForm(appDir, ServerUrl, ShowSignalName));
        }

        private static string ResolveAppDirectory()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (File.Exists(Path.Combine(exeDir, "package.json")))
                return exeDir;

            string desktopCandidate = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Desktop),
                "featMusic"
            );
            if (File.Exists(Path.Combine(desktopCandidate, "package.json")))
                return desktopCandidate;

            return null;
        }
    }

    sealed class MainForm : Form
    {
        private readonly string _appDir;
        private readonly string _url;
        private readonly string _showSignalName;
        private readonly Color _bgColor = Color.FromArgb(18, 18, 16);
        private readonly Color _accentColor = Color.FromArgb(255, 90, 31);
        private readonly Color _inkColor = Color.FromArgb(242, 239, 233);
        private readonly Color _mutedColor = Color.FromArgb(147, 143, 134);

        private WebView2 _webView;
        private Panel _splashPanel;
        private Label _statusLabel;
        private NotifyIcon _trayIcon;
        private Process _serverProcess;
        private EventWaitHandle _showSignal;
        private RegisteredWaitHandle _showWait;
        private bool _exiting;
        private bool _ownsServer;

        public MainForm(string appDir, string url, string showSignalName)
        {
            _appDir = appDir;
            _url = url;
            _showSignalName = showSignalName;

            Text = "featMusic";
            BackColor = _bgColor;
            ForeColor = _inkColor;
            Width = 1280;
            Height = 820;
            MinimumSize = new Size(860, 580);
            StartPosition = FormStartPosition.CenterScreen;
            AutoScaleMode = AutoScaleMode.Dpi;

            Icon appIcon = LoadIcon(appDir);
            Icon = appIcon;

            BuildTray(appIcon);
            BuildSplash();
            RegisterShowSignal();

            HandleCreated += delegate { ApplyDarkFrame(); };
            Load += delegate { BeginStartup(); };
            FormClosing += OnFormClosing;
        }

        private Icon LoadIcon(string appDir)
        {
            string icoPath = Path.Combine(appDir, "public", "icons", "featmusic.ico");
            if (File.Exists(icoPath))
            {
                try { return new Icon(icoPath); } catch { }
            }
            return SystemIcons.Application;
        }

        private void ApplyDarkFrame()
        {
            try
            {
                int dark = 1;
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMUTABLE_DARK_MODE, ref dark, sizeof(int));
                int captionBgr = 0x00101212; // #121210 in BGR
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_CAPTION_COLOR, ref captionBgr, sizeof(int));
                int borderBgr = 0x001A1A1A;
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_BORDER_COLOR, ref borderBgr, sizeof(int));
            }
            catch { }
        }

        private void BuildTray(Icon appIcon)
        {
            ContextMenu menu = new ContextMenu();
            menu.MenuItems.Add("Показать featMusic", delegate { RestoreWindow(); });
            menu.MenuItems.Add("Перезапустить сервер", delegate { RestartServerAsync(); });
            menu.MenuItems.Add("-");
            menu.MenuItems.Add("Выход", delegate { ExitCleanly(); });

            _trayIcon = new NotifyIcon();
            _trayIcon.Icon = appIcon;
            _trayIcon.Text = "featMusic";
            _trayIcon.ContextMenu = menu;
            _trayIcon.Visible = true;
            _trayIcon.DoubleClick += delegate { RestoreWindow(); };
        }

        private void BuildSplash()
        {
            _splashPanel = new Panel
            {
                Dock = DockStyle.Fill,
                BackColor = _bgColor,
            };

            TableLayoutPanel center = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 1,
                RowCount = 3,
                BackColor = _bgColor,
            };
            center.RowStyles.Add(new RowStyle(SizeType.Percent, 46F));
            center.RowStyles.Add(new RowStyle(SizeType.AutoSize));
            center.RowStyles.Add(new RowStyle(SizeType.Percent, 54F));

            FlowLayoutPanel brandRow = new FlowLayoutPanel
            {
                AutoSize = true,
                Anchor = AnchorStyles.None,
                FlowDirection = FlowDirection.LeftToRight,
                WrapContents = false,
                BackColor = _bgColor,
            };

            Panel dot = new Panel
            {
                Width = 14,
                Height = 14,
                Margin = new Padding(0, 12, 10, 0),
                BackColor = _accentColor,
            };
            dot.Paint += delegate(object s, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                using (SolidBrush br = new SolidBrush(_accentColor))
                {
                    e.Graphics.FillEllipse(br, 0, 0, dot.Width - 1, dot.Height - 1);
                }
                using (Pen bgPen = new Pen(_bgColor, 1))
                {
                    e.Graphics.DrawEllipse(bgPen, 0, 0, dot.Width - 1, dot.Height - 1);
                }
            };
            dot.BackColor = Color.Transparent;

            Label title = new Label
            {
                AutoSize = true,
                Text = "featMusic",
                Font = new Font("Segoe UI", 24F, FontStyle.Bold),
                ForeColor = _inkColor,
                Margin = new Padding(0),
            };
            brandRow.Controls.Add(dot);
            brandRow.Controls.Add(title);

            _statusLabel = new Label
            {
                AutoSize = false,
                Height = 28,
                Dock = DockStyle.Top,
                TextAlign = ContentAlignment.MiddleCenter,
                Text = "Запуск локального сервера…",
                Font = new Font("Consolas", 9.5F, FontStyle.Regular),
                ForeColor = _mutedColor,
                Padding = new Padding(0, 8, 0, 0),
            };

            center.Controls.Add(new Panel { BackColor = _bgColor }, 0, 0);
            center.Controls.Add(brandRow, 0, 1);
            center.Controls.Add(_statusLabel, 0, 2);
            _splashPanel.Controls.Add(center);
            Controls.Add(_splashPanel);
        }

        private void RegisterShowSignal()
        {
            bool created;
            _showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, _showSignalName, out created);
            _showWait = ThreadPool.RegisterWaitForSingleObject(
                _showSignal,
                delegate
                {
                    if (!IsDisposed && IsHandleCreated)
                    {
                        try { BeginInvoke((MethodInvoker)RestoreWindow); } catch { }
                    }
                },
                null,
                Timeout.Infinite,
                false
            );
        }

        private void RestoreWindow()
        {
            Show();
            if (WindowState == FormWindowState.Minimized)
                WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
            NativeMethods.SetForegroundWindow(Handle);
        }

        private void SetStatus(string text)
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    if (_statusLabel != null) _statusLabel.Text = text;
                });
            }
            catch { }
        }

        private async void BeginStartup()
        {
            try
            {
                await Task.Run(delegate
                {
                    if (!IsServerUp())
                    {
                        StartServer();
                        WaitForServer(22000);
                    }
                });

                SetStatus("Подключение аудио-движка…");
                await InitializeWebViewAsync();
            }
            catch (Exception ex)
            {
                SetStatus("Ошибка запуска: " + ex.Message);
                MessageBox.Show(
                    "Не удалось запустить featMusic:\n" + ex.Message,
                    "featMusic",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private async Task InitializeWebViewAsync()
        {
            string userDataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "featMusic",
                "WebView2"
            );
            Directory.CreateDirectory(userDataDir);

            // Облегчённые флаги Chromium для минимального потребления RAM и автоплея в фоне
            string browserArgs =
                "--autoplay-policy=no-user-gesture-required " +
                "--disable-extensions " +
                "--disable-background-networking " +
                "--disable-sync " +
                "--disable-component-update " +
                "--disable-default-apps " +
                "--disable-breakpad " +
                "--renderer-process-limit=2 " +
                "--disable-features=msEdgeSidebarV2,msSmartScreenProtection,Translate";

            CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions(browserArgs);
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, userDataDir, opts);

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = _bgColor,
                Visible = false,
            };
            Controls.Add(_webView);

            await _webView.EnsureCoreWebView2Async(env);

            CoreWebView2Settings s = _webView.CoreWebView2.Settings;
            s.IsStatusBarEnabled = false;
            s.AreDevToolsEnabled = false;
            s.IsZoomControlEnabled = false;
            s.AreDefaultContextMenusEnabled = true;

            _webView.CoreWebView2.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e)
            {
                e.Handled = true;
                try
                {
                    if (e.Uri.StartsWith(_url + "/api/stream", StringComparison.OrdinalIgnoreCase))
                    {
                        _webView.CoreWebView2.Navigate(e.Uri);
                    }
                    else if (e.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                             e.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                    {
                        Process.Start(new ProcessStartInfo { FileName = e.Uri, UseShellExecute = true });
                    }
                }
                catch { }
            };

            _webView.CoreWebView2.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs e)
            {
                if (!e.IsSuccess)
                {
                    SetStatus("Сервер не ответил (" + e.WebErrorStatus + "). Попробуй «Перезапустить сервер» в трее.");
                    return;
                }
                if (_splashPanel != null && _splashPanel.Visible)
                {
                    _webView.Visible = true;
                    _webView.BringToFront();
                    _splashPanel.Visible = false;
                }
            };

            _webView.Source = new Uri(_url);
        }

        private string FindNodeExecutable()
        {
            string[] candidates = {
                @"C:\Program Files\nodejs\node.exe",
                @"C:\Program Files (x86)\nodejs\node.exe",
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Programs\node\node.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return "node.exe";
        }

        private bool IsServerUp()
        {
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(_url + "/api/status?fast=1");
                req.Timeout = 1200;
                req.ReadWriteTimeout = 1200;
                req.Proxy = null;
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    return (int)resp.StatusCode == 200;
                }
            }
            catch
            {
                return false;
            }
        }

        private void StartServer()
        {
            string nodeExe = FindNodeExecutable();
            string nextBin = Path.Combine(_appDir, "node_modules", "next", "dist", "bin", "next");
            string buildId = Path.Combine(_appDir, ".next", "BUILD_ID");
            string mode = File.Exists(buildId) ? "start" : "dev";

            // Запускаем node напрямую (без npx-обёртки — экономит ~70 МБ RAM!) и ограничиваем кучу V8
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + nextBin + "\" " + mode + " -p 3000 -H 127.0.0.1";
            psi.WorkingDirectory = _appDir;
            psi.CreateNoWindow = true;
            psi.UseShellExecute = false;
            psi.WindowStyle = ProcessWindowStyle.Hidden;

            string currentPath = Environment.GetEnvironmentVariable("PATH") ?? "";
            string binDir = Path.Combine(_appDir, "bin");
            string nodeDir = Path.GetDirectoryName(nodeExe);
            if (!string.IsNullOrEmpty(nodeDir) && currentPath.IndexOf(nodeDir, StringComparison.OrdinalIgnoreCase) < 0)
                currentPath = nodeDir + ";" + currentPath;
            if (Directory.Exists(binDir) && currentPath.IndexOf(binDir, StringComparison.OrdinalIgnoreCase) < 0)
                currentPath = binDir + ";" + currentPath;

            psi.EnvironmentVariables["PATH"] = currentPath;
            psi.EnvironmentVariables["NEXT_TELEMETRY_DISABLED"] = "1";
            psi.EnvironmentVariables["NODE_OPTIONS"] = "--max-old-space-size=384";

            _serverProcess = Process.Start(psi);
            _ownsServer = _serverProcess != null;
        }

        private void WaitForServer(int timeoutMs)
        {
            int elapsed = 0;
            while (elapsed < timeoutMs)
            {
                if (IsServerUp()) return;
                Thread.Sleep(100);
                elapsed += 100;
            }
        }

        private void StopServer()
        {
            if (!_ownsServer || _serverProcess == null) return;
            try
            {
                if (!_serverProcess.HasExited)
                {
                    Process killer = Process.Start(new ProcessStartInfo
                    {
                        FileName = "taskkill",
                        Arguments = "/PID " + _serverProcess.Id + " /T /F",
                        CreateNoWindow = true,
                        UseShellExecute = false
                    });
                    if (killer != null) killer.WaitForExit(2500);
                }
            }
            catch { }
            finally
            {
                _serverProcess = null;
                _ownsServer = false;
            }
        }

        private void RestartServerAsync()
        {
            Task.Run(delegate
            {
                StopServer();
                Thread.Sleep(300);
                StartServer();
                WaitForServer(22000);
                if (!IsDisposed && IsHandleCreated)
                {
                    BeginInvoke((MethodInvoker)delegate
                    {
                        if (_webView != null && _webView.CoreWebView2 != null)
                        {
                            _webView.CoreWebView2.Reload();
                        }
                    });
                }
            });
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (_exiting) return;
            CleanupAndShutdown();
        }

        private void ExitCleanly()
        {
            _exiting = true;
            CleanupAndShutdown();
            Close();
        }

        private void CleanupAndShutdown()
        {
            StopServer();
            if (_trayIcon != null)
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
                _trayIcon = null;
            }
            if (_showWait != null)
            {
                _showWait.Unregister(null);
                _showWait = null;
            }
            if (_showSignal != null)
            {
                _showSignal.Dispose();
                _showSignal = null;
            }
            if (_webView != null)
            {
                try { _webView.Dispose(); } catch { }
                _webView = null;
            }
        }
    }
}

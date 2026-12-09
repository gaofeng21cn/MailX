(function () {
  try {
    var isDesktop = Boolean(window.__TAURI_INTERNALS__);
    if (!isDesktop) {
      document.title = "MailX · One Person Lab";
    }
    var stored = localStorage.getItem("opl-theme");
    if (stored !== "light" && stored !== "dark") {
      try {
        var cachedRaw = localStorage.getItem("mailx.appearance");
        var cached = cachedRaw ? JSON.parse(cachedRaw) : null;
        if (cached && (cached.theme === "light" || cached.theme === "dark")) {
          stored = cached.theme;
          localStorage.setItem("opl-theme", stored);
        } else if (!cached || cached.theme !== "system") {
          var legacy = localStorage.getItem("mailx.theme") || localStorage.getItem("color-scheme") || localStorage.getItem("opl-netfleet-cloud-theme");
          if (legacy === "light" || legacy === "dark") {
            stored = legacy;
            localStorage.setItem("opl-theme", legacy);
          }
        }
      } catch (_inner) {}
    }
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var effective = stored === "light" || stored === "dark" ? stored : prefersDark ? "dark" : "light";
    document.documentElement.dataset.theme = effective;
    document.documentElement.classList.toggle("dark", effective === "dark");
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = stored === "light" || stored === "dark" ? stored : "light dark";
    }
  } catch (_err) {
    // Ignore restricted storage contexts.
  }
})();

(function () {
  var SUITE_SUBDOMAINS = {
    www: 1, cloud: 1, workspace: 1, gateway: 1, link: 1,
    remote: 1, mailx: 1, desk: 1, netfleet: 1, status: 1
  };

  function resolveCookieDomain() {
    var host = (window.location && window.location.hostname || "").trim().toLowerCase();
    if (!host || host === "localhost" || /\.localhost$|\.github\.io$|\.run\.app$|\.workers\.dev$/.test(host) || /^[0-9.]+$/.test(host) || host.indexOf(":") !== -1) {
      return "";
    }
    var parts = host.split(".");
    if (parts.length >= 3 && SUITE_SUBDOMAINS[parts[0]]) {
      return "." + parts.slice(1).join(".");
    }
    if (parts.length === 2) {
      return "." + host;
    }
    return "";
  }

  function readThemeCookie() {
    var raw = String(Reflect.get(document, "cookie") || "");
    var m = raw.match(/(?:^|;\s*)opl_theme=(light|dark|system)(?:;|$)/);
    return m ? m[1] : null;
  }

  function writeThemeCookie(val) {
    try {
      var dom = resolveCookieDomain();
      var isHttps = window.location && window.location.protocol === "https:";
      var domPart = dom ? "; Domain=" + dom : "";
      var secPart = (dom || isHttps) ? "; Secure" : "";
      Reflect.set(document, "cookie", "opl_theme=" + val + domPart + "; Path=/; Max-Age=31536000; SameSite=Lax" + secPart);
    } catch (_e) {}
  }

  function normalizeOplLang(raw) {
    if (!raw) return null;
    var v = String(raw).trim().toLowerCase();
    if (v === "en" || v.indexOf("en-") === 0) return "en";
    if (v === "zh" || v === "zh-cn" || v.indexOf("zh-") === 0) return "zh-CN";
    return null;
  }

  function readLangCookie() {
    var raw = String(Reflect.get(document, "cookie") || "");
    var m = raw.match(/(?:^|;\s*)opl_lang=([^;]+)(?:;|$)/);
    return m ? normalizeOplLang(decodeURIComponent(m[1])) : null;
  }

  function writeLangCookie(val) {
    try {
      var dom = resolveCookieDomain();
      var isHttps = window.location && window.location.protocol === "https:";
      var domPart = dom ? "; Domain=" + dom : "";
      var secPart = (dom || isHttps) ? "; Secure" : "";
      Reflect.set(document, "cookie", "opl_lang=" + val + domPart + "; Path=/; Max-Age=31536000; SameSite=Lax" + secPart);
    } catch (_e) {}
  }

  try {
    var isDesktop = Boolean(window.__TAURI_INTERNALS__);
    if (!isDesktop) {
      document.title = "MailX · One Person Lab";
      var lang = null;
      if (window.location && window.location.search && typeof URLSearchParams !== "undefined") {
        lang = normalizeOplLang(new URLSearchParams(window.location.search).get("lang"));
        if (lang) {
          localStorage.setItem("opl-lang", lang);
          writeLangCookie(lang);
        }
      }
      if (!lang) {
        lang = readLangCookie();
        if (lang) localStorage.setItem("opl-lang", lang);
      }
      if (!lang) {
        lang = normalizeOplLang(localStorage.getItem("opl-lang"));
        if (lang) writeLangCookie(lang);
      }
      if (!lang) {
        lang = "zh-CN";
      }
      document.documentElement.lang = lang;
      document.documentElement.dataset.lang = lang;
    }
    var cookieVal = !isDesktop ? readThemeCookie() : null;
    var stored = null;
    if (cookieVal === "light" || cookieVal === "dark") {
      stored = cookieVal;
      localStorage.setItem("opl-theme", cookieVal);
    } else if (cookieVal === "system") {
      stored = null;
      localStorage.removeItem("opl-theme");
    } else {
      stored = localStorage.getItem("opl-theme");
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
      if (!isDesktop && (stored === "light" || stored === "dark")) {
        writeThemeCookie(stored);
      }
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

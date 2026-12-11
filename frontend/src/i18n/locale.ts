import { i18n } from './index'

export type SupportedLocale = 'zh-CN' | 'en'
export type LanguagePreference = 'system' | SupportedLocale
const CACHE_KEY = 'mailx.language'
const OPL_LANG_KEY = 'opl-lang'
const OPL_LANG_COOKIE_KEY = 'opl_lang'
const SUITE_SUBDOMAINS = new Set([
  'www', 'cloud', 'workspace', 'gateway', 'link', 'remote', 'mailx', 'desk', 'netfleet', 'status',
])

function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

function normalizeOplLocale(raw: string | null | undefined): SupportedLocale | null {
  if (!raw) return null
  const trimmed = raw.trim().toLowerCase()
  if (trimmed === 'en' || trimmed.startsWith('en-')) return 'en'
  if (trimmed === 'zh' || trimmed === 'zh-cn' || trimmed.startsWith('zh-')) return 'zh-CN'
  return null
}

function resolveOplCookieDomain(): string {
  if (typeof window === 'undefined' || isTauriDesktop()) return ''
  const host = (window.location?.hostname || '').trim().toLowerCase()
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.github.io') ||
    host.endsWith('.run.app') ||
    host.endsWith('.workers.dev') ||
    /^[0-9.]+$/.test(host) ||
    host.includes(':')
  ) {
    return ''
  }
  const parts = host.split('.')
  if (parts.length >= 3 && SUITE_SUBDOMAINS.has(parts[0]!)) {
    return `.${parts.slice(1).join('.')}`
  }
  if (parts.length === 2) {
    return `.${host}`
  }
  return ''
}

function isMedoplWebHost(): boolean {
  if (typeof window === 'undefined' || isTauriDesktop()) return false
  const host = (window.location?.hostname || '').trim().toLowerCase()
  return host === 'medopl.com' || host.endsWith('.medopl.com')
}

function readOplLangCookie(): SupportedLocale | null {
  if (typeof document === 'undefined' || isTauriDesktop()) return null
  const raw = String(Reflect.get(document, 'cookie') ?? '')
  const match = raw.match(/(?:^|;\s*)opl_lang=([^;]+)(?:;|$)/)
  return match ? normalizeOplLocale(decodeURIComponent(match[1]!)) : null
}

function writeOplLangCookie(locale: SupportedLocale) {
  if (typeof document === 'undefined' || isTauriDesktop()) return
  try {
    const cookieDomain = resolveOplCookieDomain()
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:'
    const domainPart = cookieDomain ? `; Domain=${cookieDomain}` : ''
    const securePart = cookieDomain || isHttps ? '; Secure' : ''
    Reflect.set(
      document,
      'cookie',
      `${OPL_LANG_COOKIE_KEY}=${locale}${domainPart}; Path=/; Max-Age=31536000; SameSite=Lax${securePart}`,
    )
  } catch {
    // Ignore restricted cookie contexts.
  }
}

export function readExplicitOplWebLocale(): SupportedLocale | null {
  if (typeof window === 'undefined' || isTauriDesktop()) return null
  try {
    if (window.location?.search) {
      const param = normalizeOplLocale(new URLSearchParams(window.location.search).get('lang'))
      if (param) {
        try { localStorage.setItem(OPL_LANG_KEY, param) } catch { /* ignore */ }
        writeOplLangCookie(param)
        return param
      }
    }
    const cookieLang = readOplLangCookie()
    if (cookieLang) {
      try { localStorage.setItem(OPL_LANG_KEY, cookieLang) } catch { /* ignore */ }
      return cookieLang
    }
    const stored = normalizeOplLocale(localStorage.getItem(OPL_LANG_KEY))
    if (stored) {
      writeOplLangCookie(stored)
      return stored
    }
  } catch {
    // Ignore restricted storage contexts.
  }
  return null
}

export function systemLocale(languages: readonly string[] = navigator.languages): SupportedLocale {
  const language = languages[0]?.replaceAll('_', '-').toLowerCase() ?? ''
  return language === 'zh' || language.startsWith('zh-') ? 'zh-CN' : 'en'
}

export function cachedLanguage(): { language: LanguagePreference; effectiveLocale: SupportedLocale } {
  const explicitWeb = readExplicitOplWebLocale()
  if (explicitWeb) {
    return { language: explicitWeb, effectiveLocale: explicitWeb }
  }
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null')
    if (cached && typeof cached === 'object') {
      const { language, effectiveLocale } = cached as Record<string, unknown>
      if ((language === 'system' || language === 'zh-CN' || language === 'en') &&
          (effectiveLocale === 'zh-CN' || effectiveLocale === 'en')) return { language, effectiveLocale }
    }
  } catch { /* A first-frame cache is optional. The host remains authoritative. */ }
  if (isMedoplWebHost()) {
    return { language: 'zh-CN', effectiveLocale: 'zh-CN' }
  }
  return { language: 'system', effectiveLocale: systemLocale() }
}

export function applyLanguage(locale: SupportedLocale, preference?: LanguagePreference) {
  if (i18n.language !== locale) void i18n.changeLanguage(locale)
  document.documentElement.lang = locale
  document.documentElement.dataset.lang = locale
  if (preference) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ language: preference, effectiveLocale: locale })) } catch { /* Optional cache. */ }
  }
  if (!isTauriDesktop() && (preference === 'zh-CN' || preference === 'en')) {
    try { localStorage.setItem(OPL_LANG_KEY, locale) } catch { /* Optional cache. */ }
    writeOplLangCookie(locale)
  }
}

export function toggleStandaloneOplLanguage(): SupportedLocale {
  const current: SupportedLocale = i18n.language === 'en' || i18n.language.startsWith('en-') ? 'en' : 'zh-CN'
  const next: SupportedLocale = current === 'en' ? 'zh-CN' : 'en'
  applyLanguage(next, next)
  return next
}

export function initializeLanguage() {
  applyLanguage(cachedLanguage().effectiveLocale)
}

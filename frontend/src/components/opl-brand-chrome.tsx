import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@/i18n'
import { applyLanguage, cachedLanguage, type SupportedLocale } from '@/i18n/locale'
import {
  applyAppearance,
  cachedAppearance,
  OPL_THEME_SYNC_EVENT,
  readEffectiveOplTheme,
  toggleStandaloneOplTheme,
} from '@/lib/appearance'
import { cn } from '@/lib/utils'

export type OplSuiteAppId = 'cloud' | 'gateway' | 'link' | 'mailx' | 'desk' | 'netfleet'

interface OplSuiteProduct {
  id: OplSuiteAppId
  name: string
  desc: string
  descEn: string
  subdomain: string
  glyph: ReactNode
}

const SUITE_SUBDOMAINS = new Set([
  'www', 'cloud', 'workspace', 'gateway', 'link', 'remote', 'mailx', 'desk', 'netfleet', 'status',
])
const OPL_LANG_KEY = 'opl-lang'
const OPL_LANG_COOKIE_KEY = 'opl_lang'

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

function readOplLangCookie(): SupportedLocale | null {
  if (typeof document === 'undefined' || isTauriDesktop()) return null
  const raw = String(Reflect.get(document, 'cookie') ?? '')
  const match = raw.match(/(?:^|;\s*)opl_lang=([^;]+)(?:;|$)/)
  return match ? normalizeOplLocale(decodeURIComponent(match[1]!)) : null
}

function writeOplLangCookie(locale: SupportedLocale | null) {
  if (typeof document === 'undefined' || isTauriDesktop()) return
  try {
    const cookieDomain = resolveOplCookieDomain()
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:'
    const domainPart = cookieDomain ? `; Domain=${cookieDomain}` : ''
    const securePart = cookieDomain || isHttps ? '; Secure' : ''
    if (locale) {
      Reflect.set(
        document,
        'cookie',
        `${OPL_LANG_COOKIE_KEY}=${locale}${domainPart}; Path=/; Max-Age=31536000; SameSite=Lax${securePart}`,
      )
    } else {
      Reflect.set(
        document,
        'cookie',
        `${OPL_LANG_COOKIE_KEY}=${domainPart}; Path=/; Max-Age=0; SameSite=Lax${securePart}`,
      )
    }
  } catch {
    // Ignore restricted cookie contexts.
  }
}

function readExplicitOplWebLocale(): SupportedLocale | null {
  if (typeof window === 'undefined' || isTauriDesktop()) return null
  try {
    if (window.location?.search) {
      const param = normalizeOplLocale(new URLSearchParams(window.location.search).get('lang'))
      if (param) {
        localStorage.setItem(OPL_LANG_KEY, param)
        writeOplLangCookie(param)
        return param
      }
    }
    const cookieLang = readOplLangCookie()
    if (cookieLang) {
      localStorage.setItem(OPL_LANG_KEY, cookieLang)
      return cookieLang
    }
    const stored = normalizeOplLocale(localStorage.getItem(OPL_LANG_KEY))
    if (stored) {
      writeOplLangCookie(stored)
      return stored
    }
  } catch {
    // Ignore storage errors.
  }
  return null
}

const OPL_SUITE_PRODUCTS: ReadonlyArray<OplSuiteProduct> = [
  {
    id: 'cloud',
    name: 'Cloud',
    desc: '云端空间',
    descEn: 'Cloud Workspace',
    subdomain: 'cloud',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
      </svg>
    ),
  },
  {
    id: 'gateway',
    name: 'Gateway',
    desc: '模型网关',
    descEn: 'Model Gateway',
    subdomain: 'gateway',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4" />
        <path d="m21 2-9.6 9.6" />
        <circle cx="7.5" cy="15.5" r="5.5" />
      </svg>
    ),
  },
  {
    id: 'link',
    name: 'Link',
    desc: '跨设备工作台',
    descEn: 'Cross-Device Workbench',
    subdomain: 'link',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="14" height="8" x="5" y="2" rx="2" />
        <rect width="20" height="8" x="2" y="14" rx="2" />
        <path d="M6 18h2" />
        <path d="M12 18h6" />
      </svg>
    ),
  },
  {
    id: 'mailx',
    name: 'MailX',
    desc: '智能邮箱',
    descEn: 'AI Mail Client',
    subdomain: 'mailx',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="20" height="16" x="2" y="4" rx="2" />
        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
      </svg>
    ),
  },
  {
    id: 'desk',
    name: 'Desk',
    desc: '远程桌面',
    descEn: 'Remote Desktop',
    subdomain: 'desk',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="20" height="14" x="2" y="3" rx="2" />
        <line x1="8" x2="16" y1="21" y2="21" />
        <line x1="12" x2="12" y1="17" y2="21" />
      </svg>
    ),
  },
  {
    id: 'netfleet',
    name: 'NetFleet',
    desc: '智能网络',
    descEn: 'Smart Network',
    subdomain: 'netfleet',
    glyph: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
    ),
  },
]

function resolveOplRootDomain(): string {
  const fallback = ['medopl', 'com'].join('.')
  if (typeof window === 'undefined') return fallback
  const hostname = window.location.hostname.trim().toLowerCase()
  if (!hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return fallback
  }
  const parts = hostname.split('.')
  return parts.length >= 2 ? parts.slice(-2).join('.') : fallback
}

function useIsEnglishUi(): boolean {
  const { i18n: activeI18n } = useTranslation()
  const lang = activeI18n.resolvedLanguage || activeI18n.language || 'zh-CN'
  return lang === 'en' || lang.startsWith('en-')
}

/**
 * Self-contained `.medopl.com` `opl_lang` cookie <-> MailX `i18n` bridge.
 * Lives strictly inside `opl-brand-chrome.tsx` so upstream `src/i18n/locale.ts`
 * and `src/i18n/settings-sync.tsx` maintain 0-byte diff against `upstream/main`.
 */
function useOplLangCookieBridge() {
  useEffect(() => {
    if (isTauriDesktop()) return
    const explicit = readExplicitOplWebLocale()
    if (explicit && cachedLanguage().language === 'system' && i18n.language !== explicit) {
      applyLanguage(explicit, explicit)
    }

    const onLanguageChanged = (lng: string) => {
      const normalized = normalizeOplLocale(lng)
      if (!normalized) return
      const pref = cachedLanguage().language
      if (pref === 'zh-CN' || pref === 'en') {
        try { localStorage.setItem(OPL_LANG_KEY, normalized) } catch { /* ignore */ }
        writeOplLangCookie(normalized)
      } else if (pref === 'system' && !readOplLangCookie()) {
        try { localStorage.removeItem(OPL_LANG_KEY) } catch { /* ignore */ }
      }
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === OPL_LANG_KEY) {
        const next = normalizeOplLocale(ev.newValue)
        if (next) {
          writeOplLangCookie(next)
          applyLanguage(next, next)
        }
      }
    }

    i18n.on('languageChanged', onLanguageChanged)
    window.addEventListener('storage', onStorage)
    return () => {
      i18n.off('languageChanged', onLanguageChanged)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
}

export function OplLiquidGlassIcon({
  size = 26,
  className,
}: {
  size?: number
  className?: string
}) {
  const baseUrl = import.meta.env.BASE_URL || '/'
  return (
    <>
      <img
        src={`${baseUrl}opl-app-icon.webp`}
        width={size}
        height={size}
        alt=""
        decoding="async"
        className={cn('opl-brand-icon opl-brand-icon--light', className)}
      />
      <img
        src={`${baseUrl}opl-app-icon-dark.webp`}
        width={size}
        height={size}
        alt=""
        decoding="async"
        className={cn('opl-brand-icon opl-brand-icon--dark', className)}
      />
    </>
  )
}

export function OplBrandLockup({
  product = 'MailX',
  compactOnMedium = false,
}: {
  product?: string
  compactOnMedium?: boolean
}) {
  return (
    <span className="opl-brand-lockup">
      <OplLiquidGlassIcon size={compactOnMedium ? 24 : 26} className={compactOnMedium ? 'opl-brand-icon-sm' : undefined} />
      <span className={cn('opl-brand-wordmark', compactOnMedium && 'opl-titlebar-wordmark')}>
        <span className="opl-brand-parent">One Person Lab</span>
        <span className="opl-brand-sep" aria-hidden="true">/</span>
        <span className="opl-brand-product">{product}</span>
      </span>
    </span>
  )
}

export function OplAppSwitcher({
  current = 'mailx',
}: {
  current?: OplSuiteAppId
}) {
  useOplLangCookieBridge()
  const [open, setOpen] = useState(false)
  const isEn = useIsEnglishUi()
  const panelId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const rootDomain = resolveOplRootDomain()

  const closePanel = useCallback((restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) buttonRef.current?.focus()
  }, [])

  const openPanel = useCallback((focusFirst = false) => {
    setOpen(true)
    if (focusFirst) {
      requestAnimationFrame(() => {
        panelRef.current?.querySelector<HTMLAnchorElement>('a[href]')?.focus()
      })
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closePanel(true)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, closePanel])

  const onButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      if (!open) {
        event.preventDefault()
        openPanel(true)
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closePanel(true)
    }
  }

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closePanel(true)
      return
    }
    const links = Array.from(panelRef.current?.querySelectorAll<HTMLAnchorElement>('a[href]') || [])
    const idx = links.indexOf(document.activeElement as HTMLAnchorElement)
    if (idx === -1) return
    let nextIdx = -1
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % links.length
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + links.length) % links.length
    else if (event.key === 'ArrowDown') nextIdx = Math.min(links.length - 1, idx + 2)
    else if (event.key === 'ArrowUp') nextIdx = Math.max(0, idx - 2)
    if (nextIdx >= 0 && nextIdx !== idx) {
      event.preventDefault()
      links[nextIdx]?.focus()
    }
  }

  const switcherLabel = isEn ? 'Switch One Person Lab products' : '切换 One Person Lab 产品'
  const matrixLabel = isEn ? 'One Person Lab Suite' : 'One Person Lab 产品矩阵'

  return (
    <div className="opl-switcher" ref={containerRef} data-window-no-drag>
      <button
        ref={buttonRef}
        type="button"
        className="opl-switcher__btn"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        aria-label={switcherLabel}
        title={switcherLabel}
        onClick={() => (open ? closePanel(false) : openPanel(false))}
        onKeyDown={onButtonKeyDown}
      >
        <svg aria-hidden="true" fill="currentColor" width="16" height="16" viewBox="0 0 16 16">
          <circle cx="3.25" cy="3.25" r="1.35" />
          <circle cx="8" cy="3.25" r="1.35" />
          <circle cx="12.75" cy="3.25" r="1.35" />
          <circle cx="3.25" cy="8" r="1.35" />
          <circle cx="8" cy="8" r="1.35" />
          <circle cx="12.75" cy="8" r="1.35" />
          <circle cx="3.25" cy="12.75" r="1.35" />
          <circle cx="8" cy="12.75" r="1.35" />
          <circle cx="12.75" cy="12.75" r="1.35" />
        </svg>
      </button>
      {open ? (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label={matrixLabel}
          className="opl-switcher__panel"
          onKeyDown={onPanelKeyDown}
        >
          <div className="opl-switcher__caption">{matrixLabel}</div>
          <div className="opl-switcher__grid">
            {OPL_SUITE_PRODUCTS.map((item) => {
              const isCurrent = item.id === current
              const href = `https://${item.subdomain}.${rootDomain}`
              return (
                <a
                  key={item.id}
                  href={href}
                  aria-current={isCurrent ? 'page' : undefined}
                  className={cn('opl-switcher__item', isCurrent && 'is-current')}
                  onClick={() => setOpen(false)}
                >
                  <span aria-hidden="true" className="opl-switcher__glyph">
                    {item.glyph}
                  </span>
                  <span className="opl-switcher__copy">
                    <span className="opl-switcher__name">{item.name}</span>
                    <span className="opl-switcher__desc">{isEn ? item.descEn : item.desc}</span>
                  </span>
                </a>
              )
            })}
          </div>
          <div className="opl-switcher__foot">
            <a className="opl-switcher__foot-link" href={`https://${rootDomain}`} onClick={() => setOpen(false)}>
              {isEn ? '← OPL Portal' : '← 总站首页'}
            </a>
            <a className="opl-switcher__foot-link" href={`https://status.${rootDomain}`} onClick={() => setOpen(false)}>
              <span aria-hidden="true" className="opl-switcher__status-dot" />
              <span>{isEn ? 'System Status' : '服务状态'}</span>
            </a>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function OplStandaloneLanguageToggle() {
  const isEn = useIsEnglishUi()
  const label = isEn ? '切换为简体中文' : 'Switch to English'

  const handleToggle = () => {
    const next: SupportedLocale = isEn ? 'zh-CN' : 'en'
    try { localStorage.setItem(OPL_LANG_KEY, next) } catch { /* ignore */ }
    writeOplLangCookie(next)
    applyLanguage(next, next)
  }

  return (
    <button
      type="button"
      id="lang-toggle"
      className="opl-lang-btn"
      aria-label={label}
      title={label}
      onClick={handleToggle}
    >
      {isEn ? '中文' : 'EN'}
    </button>
  )
}

export function OplStandaloneThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => readEffectiveOplTheme())
  const isEn = useIsEnglishUi()

  useEffect(() => {
    const sync = () => setTheme(readEffectiveOplTheme())
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'opl-theme' || ev.key === 'mailx.appearance') {
        applyAppearance(cachedAppearance())
        sync()
      }
    }
    window.addEventListener(OPL_THEME_SYNC_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(OPL_THEME_SYNC_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const label =
    theme === 'dark'
      ? isEn
        ? 'Dark appearance active, click to switch to light'
        : '当前深色外观，点击切换为浅色'
      : isEn
        ? 'Light appearance active, click to switch to dark'
        : '当前浅色外观，点击切换为深色'
  return (
    <button
      type="button"
      className="opl-theme-btn"
      aria-label={label}
      title={label}
      onClick={() => setTheme(toggleStandaloneOplTheme())}
    >
      {theme === 'dark' ? (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      )}
    </button>
  )
}

export function OplWebPublicHeader() {
  const isEn = useIsEnglishUi()
  return (
    <header className="opl-public-header">
      <nav
        aria-label={isEn ? 'One Person Lab Global Navigation' : 'One Person Lab 导航'}
        className="opl-public-header-inner"
      >
        <div className="opl-brand-anchor">
          <OplAppSwitcher current="mailx" />
          <OplBrandLockup product="MailX" />
        </div>
        <div className="flex items-center gap-2">
          <OplStandaloneLanguageToggle />
          <OplStandaloneThemeToggle />
        </div>
      </nav>
    </header>
  )
}

export function OplWebTitleBarBrand() {
  return (
    <div className="opl-titlebar-brand opl-brand-anchor" data-window-no-drag>
      <OplAppSwitcher current="mailx" />
      <OplBrandLockup product="MailX" compactOnMedium />
    </div>
  )
}

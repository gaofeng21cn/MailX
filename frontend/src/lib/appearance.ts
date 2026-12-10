import { syncWindowTheme } from '@/features/window-chrome/window-host'
import { os, type HostOs } from '@/lib/host'
import type { AppearanceSettings, ListDensity, MailboxLabel, MailTheme, PreviewLines, ThemeMode, ThreadOrder, WeekStartsOn } from '@/generated/accounts'

export const INTERFACE_FONT_SIZE_MIN = 14
export const INTERFACE_FONT_SIZE_MAX = 20
export const INTERFACE_FONT_SIZE_DEFAULT = 16

export const MAIL_FONT_SIZE_MIN = 12
export const MAIL_FONT_SIZE_MAX = 20
export const MAIL_FONT_SIZE_DEFAULT = 14

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'system',
  accentColor: '',
  interfaceFont: '',
  mailFont: '',
  mailTheme: 'follow',
  interfaceFontSize: INTERFACE_FONT_SIZE_DEFAULT,
  mailFontSize: MAIL_FONT_SIZE_DEFAULT,
  attachmentDisplay: 'full',
  listDensity: 'default',
  listDividers: false,
  showOfflineMarker: true,
  previewLines: 'one',
  mailboxLabel: 'name',
  threadOrder: 'oldestFirst',
  groupByDate: true,
  weekStartsOn: 'monday',
}

/** Used only when the user leaves the interface font empty. Keep in sync with `index.css`. */
export const DEFAULT_INTERFACE_FONTS = [
  'Inter Variable',
  'PingFang SC',
  'Hiragino Sans GB',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'Noto Sans SC',
  'Source Han Sans SC',
  'system-ui',
  'sans-serif',
]

/**
 * Windows puts its ClearType-hinted UI faces ahead of macOS CJK fonts so an
 * installed `PingFang SC` (unhinted on DirectWrite, or a partial Light-only
 * copy) does not override `Microsoft YaHei UI`. Keep in sync with `index.css`.
 */
export const WINDOWS_INTERFACE_FONTS = [
  'Inter Variable',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'PingFang SC',
  'Hiragino Sans GB',
  'Noto Sans CJK SC',
  'Noto Sans SC',
  'Source Han Sans SC',
  'system-ui',
  'sans-serif',
]

export function defaultInterfaceFonts(platform: HostOs = os): string[] {
  return platform === 'windows' ? WINDOWS_INTERFACE_FONTS : DEFAULT_INTERFACE_FONTS
}

/** Preview-only mirror of core's default message font stack (`DEFAULT_MAIL_FONTS`). */
export const DEFAULT_MAIL_FONTS = [
  '-apple-system',
  'BlinkMacSystemFont',
  'Segoe UI',
  'PingFang SC',
  'Hiragino Sans GB',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'Noto Sans SC',
  'Roboto',
  'Helvetica Neue',
  'Arial',
  'sans-serif',
]

/** `''` keeps the brand's graphite tokens from `index.css`. */
export const ACCENT_PRESETS = [
  { value: '', label: 'settings:accentGraphite' },
  { value: '#2563eb', label: 'settings:accentBlue' },
  { value: '#7c3aed', label: 'settings:accentPurple' },
  { value: '#0d9488', label: 'settings:accentTeal' },
  { value: '#16a34a', label: 'settings:accentGreen' },
  { value: '#ea580c', label: 'settings:accentOrange' },
  { value: '#e11d48', label: 'settings:accentRose' },
] as const

export function clampInterfaceFontSize(size: number): number {
  if (!Number.isFinite(size)) return INTERFACE_FONT_SIZE_DEFAULT
  return Math.min(INTERFACE_FONT_SIZE_MAX, Math.max(INTERFACE_FONT_SIZE_MIN, Math.round(size)))
}

export function clampMailFontSize(size: number): number {
  if (!Number.isFinite(size)) return MAIL_FONT_SIZE_DEFAULT
  return Math.min(MAIL_FONT_SIZE_MAX, Math.max(MAIL_FONT_SIZE_MIN, Math.round(size)))
}

const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'math', 'emoji', 'fangsong',
  'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded',
])

/** Mirrors core's normalization: split on commas, trim, unquote, drop empty entries. */
export function parseFontFamilies(value: string): string[] {
  return value
    .split(',')
    .map((family) => family.trim().replace(/^(["'])(.*)\1$/, '$2').trim())
    .filter(Boolean)
}

/**
 * Builds the CSS `font-family` value. User-chosen families lead in order; when
 * the user list does not end with its own generic family, the platform default
 * stack is appended (deduplicated) so picking a Latin-only font still keeps
 * native CJK fallbacks instead of dropping to bare `sans-serif`.
 */
export function fontFamilyCss(interfaceFont: string, defaults: string[] = defaultInterfaceFonts()): string {
  const user = parseFontFamilies(interfaceFont).filter((family) => !/["\\]/.test(family))
  const hasUserGeneric = user.some((family) => GENERIC_FAMILIES.has(family.toLowerCase()))
  const merged = user.length === 0 ? defaults : hasUserGeneric ? user : [...user, ...defaults]
  const seen = new Set<string>()
  const families = merged.filter((family) => {
    const key = family.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const css = families.map((family) => (GENERIC_FAMILIES.has(family.toLowerCase()) ? family : `"${family}"`))
  if (!families.some((family) => GENERIC_FAMILIES.has(family.toLowerCase()))) css.push('sans-serif')
  return css.join(', ')
}

function relativeLuminance(hex: string) {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** Picks whichever of white or near-black text contrasts more with the accent. */
export function accentForeground(hex: string) {
  const luminance = relativeLuminance(hex)
  const onWhite = 1.05 / (luminance + 0.05)
  const onNearBlack = (luminance + 0.05) / (relativeLuminance('#171717') + 0.05)
  return onWhite >= onNearBlack ? '#ffffff' : '#171717'
}

/** A pale selection wash needs enough hue and luminance to survive mixing
 * with both light and dark surfaces. Other accents keep the CSS blue fallback. */
function hasDistinctSelectionTint(hex: string) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16))
  const luminance = relativeLuminance(hex)
  return Math.max(...channels) - Math.min(...channels) >= 32 && luminance >= 0.08 && luminance <= 0.8
}

const ACCENT_PROPERTIES = ['--primary', '--ring', '--sidebar-primary', '--sidebar-ring']
const ACCENT_FOREGROUND_PROPERTIES = ['--primary-foreground', '--sidebar-primary-foreground']

const OPL_THEME_KEY = 'opl-theme'
const OPL_THEME_COOKIE_KEY = 'opl_theme'
export const OPL_THEME_SYNC_EVENT = 'opl-theme-change'
const SUITE_SUBDOMAINS = new Set([
  'www', 'cloud', 'workspace', 'gateway', 'link', 'remote', 'mailx', 'desk', 'netfleet', 'status',
])

let stopFollowingSystem: (() => void) | undefined

function resolveOplCookieDomain(): string {
  if (typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) return ''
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

function readOplThemeCookie(): ThemeMode | null {
  if (typeof document === 'undefined' || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)) return null
  const raw = String(Reflect.get(document, 'cookie') ?? '')
  const match = raw.match(/(?:^|;\s*)opl_theme=(light|dark|system)(?:;|$)/)
  return match ? (match[1] as ThemeMode) : null
}

function writeOplThemeCookie(theme: ThemeMode) {
  if (typeof document === 'undefined' || (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)) return
  try {
    const cookieDomain = resolveOplCookieDomain()
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:'
    const domainPart = cookieDomain ? `; Domain=${cookieDomain}` : ''
    const securePart = cookieDomain || isHttps ? '; Secure' : ''
    Reflect.set(
      document,
      'cookie',
      `${OPL_THEME_COOKIE_KEY}=${theme}${domainPart}; Path=/; Max-Age=31536000; SameSite=Lax${securePart}`,
    )
  } catch {
    // Ignore restricted cookie contexts.
  }
}

function readStoredOplExplicitTheme(): 'light' | 'dark' | null {
  const cookieMode = readOplThemeCookie()
  if (cookieMode === 'light' || cookieMode === 'dark') {
    try {
      localStorage.setItem(OPL_THEME_KEY, cookieMode)
    } catch {
      // Ignore storage write errors.
    }
    return cookieMode
  }
  if (cookieMode === 'system') {
    return null
  }
  try {
    const raw = localStorage.getItem(OPL_THEME_KEY)
    return raw === 'light' || raw === 'dark' ? raw : null
  } catch {
    return null
  }
}

function writeStoredOplExplicitTheme(theme: ThemeMode) {
  writeOplThemeCookie(theme)
  try {
    if (theme === 'light' || theme === 'dark') {
      localStorage.setItem(OPL_THEME_KEY, theme)
    } else {
      localStorage.removeItem(OPL_THEME_KEY)
    }
  } catch {
    // Ignore storage write errors.
  }
}

export function readEffectiveOplTheme(): 'light' | 'dark' {
  const stored = readStoredOplExplicitTheme()
  if (stored) return stored
  const cached = cachedAppearance().theme
  if (cached === 'light' || cached === 'dark') return cached
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function toggleStandaloneOplTheme(): 'light' | 'dark' {
  const current = readEffectiveOplTheme()
  const next: 'light' | 'dark' = current === 'dark' ? 'light' : 'dark'
  const systemPrefers: 'light' | 'dark' = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  const nextMode: ThemeMode = next === systemPrefers ? 'system' : next
  const nextAppearance = { ...cachedAppearance(), theme: nextMode }
  cacheAppearance(nextAppearance)
  applyAppearance(nextAppearance)
  window.dispatchEvent(new Event(OPL_THEME_SYNC_EVENT))
  return next
}

function applyTheme(theme: ThemeMode) {
  stopFollowingSystem?.()
  stopFollowingSystem = undefined
  writeStoredOplExplicitTheme(theme)
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  const update = () => {
    const isDark = theme === 'dark' || (theme === 'system' && query.matches)
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    if (meta) {
      meta.content = theme === 'system' ? 'light dark' : theme
    }
    window.dispatchEvent(new Event(OPL_THEME_SYNC_EVENT))
  }
  // The window material follows the window's own appearance, which has to match the page.
  syncWindowTheme(theme)
  update()
  if (theme !== 'system') return
  query.addEventListener('change', update)
  stopFollowingSystem = () => query.removeEventListener('change', update)
}

/**
 * Applies appearance through CSSOM custom properties on `<html>`, which the
 * `style-src 'self'` CSP allows, and which override both light and dark tokens.
 */
export function applyAppearance(appearance: AppearanceSettings) {
  const style = document.documentElement.style
  applyTheme(appearance.theme)
  const hasAccent = /^#[0-9a-f]{6}$/i.test(appearance.accentColor)
  if (hasAccent) {
    const foreground = accentForeground(appearance.accentColor)
    for (const property of ACCENT_PROPERTIES) style.setProperty(property, appearance.accentColor)
    for (const property of ACCENT_FOREGROUND_PROPERTIES) style.setProperty(property, foreground)
  } else {
    for (const property of [...ACCENT_PROPERTIES, ...ACCENT_FOREGROUND_PROPERTIES]) style.removeProperty(property)
  }
  if (hasAccent && hasDistinctSelectionTint(appearance.accentColor)) {
    style.setProperty('--mail-selection-accent', appearance.accentColor)
  } else {
    style.removeProperty('--mail-selection-accent')
  }
  style.setProperty('--app-font-sans', fontFamilyCss(appearance.interfaceFont))
  const px = clampInterfaceFontSize(appearance.interfaceFontSize)
  style.fontSize = px === INTERFACE_FONT_SIZE_DEFAULT ? '' : `${px}px`
}

const CACHE_KEY = 'mailx.appearance'
/** Pre-`settings.json` theme preference, imported once and then removed. */
const LEGACY_THEME_KEY = 'mailx.theme'

const THEMES: readonly string[] = ['system', 'light', 'dark'] satisfies ThemeMode[]
const MAIL_THEMES: readonly string[] = ['follow', 'light'] satisfies MailTheme[]
const LIST_DENSITIES: readonly string[] = ['compact', 'default', 'comfortable'] satisfies ListDensity[]
const MAILBOX_LABELS: readonly string[] = ['name', 'bar', 'icon'] satisfies MailboxLabel[]
const THREAD_ORDERS: readonly string[] = ['oldestFirst', 'newestFirst'] satisfies ThreadOrder[]
const PREVIEW_LINES: readonly string[] = ['none', 'one', 'two', 'three'] satisfies PreviewLines[]
const WEEK_STARTS: readonly string[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] satisfies WeekStartsOn[]

function cachedFontSize(raw: unknown, min: number, max: number, fallback: number): number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= min && raw <= max ? raw : fallback
}

function legacyFontSizes(preset: unknown): { ui: number; mail: number } {
  if (preset === 'small') return { ui: 15, mail: 13 }
  if (preset === 'large') return { ui: 17, mail: 16 }
  return { ui: INTERFACE_FONT_SIZE_DEFAULT, mail: MAIL_FONT_SIZE_DEFAULT }
}

/**
 * The core's `settings.json` is the source of truth; this copy only lets the
 * first frame render with the last known appearance before IPC answers.
 */
export function cachedAppearance(): AppearanceSettings {
  const raw = localStorage.getItem(CACHE_KEY)
  if (raw === null) {
    return { ...DEFAULT_APPEARANCE, theme: legacyTheme() ?? 'system' }
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (value && typeof value === 'object') {
      const cached = value as Record<string, unknown>
      const legacy = legacyFontSizes(cached.fontSize)
      return {
        theme: THEMES.includes(cached.theme as string) ? (cached.theme as ThemeMode) : 'system',
        accentColor: typeof cached.accentColor === 'string' ? cached.accentColor : '',
        interfaceFont: typeof cached.interfaceFont === 'string' ? cached.interfaceFont : '',
        mailFont: typeof cached.mailFont === 'string' ? cached.mailFont : '',
        mailTheme: MAIL_THEMES.includes(cached.mailTheme as string) ? (cached.mailTheme as MailTheme) : 'follow',
        interfaceFontSize: cachedFontSize(cached.interfaceFontSize, INTERFACE_FONT_SIZE_MIN, INTERFACE_FONT_SIZE_MAX, legacy.ui),
        mailFontSize: cachedFontSize(cached.mailFontSize, MAIL_FONT_SIZE_MIN, MAIL_FONT_SIZE_MAX, legacy.mail),
        attachmentDisplay: cached.attachmentDisplay === 'compact' || cached.attachmentDisplay === 'hover' ? cached.attachmentDisplay : 'full',
        listDensity: LIST_DENSITIES.includes(cached.listDensity as string) ? (cached.listDensity as ListDensity) : 'default',
        listDividers: typeof cached.listDividers === 'boolean' ? cached.listDividers : DEFAULT_APPEARANCE.listDividers,
        showOfflineMarker: typeof cached.showOfflineMarker === 'boolean' ? cached.showOfflineMarker : DEFAULT_APPEARANCE.showOfflineMarker,
        previewLines: PREVIEW_LINES.includes(cached.previewLines as string) ? (cached.previewLines as PreviewLines) : 'one',
        mailboxLabel: MAILBOX_LABELS.includes(cached.mailboxLabel as string) ? (cached.mailboxLabel as MailboxLabel) : 'name',
        threadOrder: THREAD_ORDERS.includes(cached.threadOrder as string) ? (cached.threadOrder as ThreadOrder) : DEFAULT_APPEARANCE.threadOrder,
        groupByDate: typeof cached.groupByDate === 'boolean' ? cached.groupByDate : DEFAULT_APPEARANCE.groupByDate,
        weekStartsOn: WEEK_STARTS.includes(cached.weekStartsOn as string) ? (cached.weekStartsOn as WeekStartsOn) : DEFAULT_APPEARANCE.weekStartsOn,
      }
    }
  } catch {
    // A corrupt cache only costs the first frame; the core answer replaces it.
  }
  return { ...DEFAULT_APPEARANCE }
}

export function cacheAppearance(appearance: AppearanceSettings) {
  localStorage.setItem(CACHE_KEY, JSON.stringify(appearance))
}

export function legacyTheme(): ThemeMode | null {
  const value = localStorage.getItem(LEGACY_THEME_KEY)
  if (value === 'light' || value === 'dark') return value
  return readStoredOplExplicitTheme()
}

export function clearLegacyTheme() {
  localStorage.removeItem(LEGACY_THEME_KEY)
}

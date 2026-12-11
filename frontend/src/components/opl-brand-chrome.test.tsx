import { render, screen } from '@/test/render'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { OplWebPublicHeader } from './opl-brand-chrome'
import { applyLanguage } from '@/i18n/locale'

describe('OplWebPublicHeader & bilingual OPL chrome', () => {
  afterEach(() => {
    localStorage.removeItem('opl-lang')
    localStorage.removeItem('mailx.language')
    document.cookie = 'opl_lang=; Max-Age=0; Path=/'
    applyLanguage('zh-CN', 'zh-CN')
  })

  it('switches public header and 9-dot App Switcher cleanly between zh-CN and en with zero CJK leaks', async () => {
    applyLanguage('zh-CN', 'zh-CN')
    render(<OplWebPublicHeader />)

    const langBtn = await screen.findByRole('button', { name: 'Switch to English' })
    expect(langBtn.textContent).toBe('EN')

    await userEvent.click(langBtn)
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem('opl-lang')).toBe('en')
    expect(langBtn.textContent).toBe('中文')

    const switcherBtn = await screen.findByRole('button', { name: 'Switch One Person Lab products' })
    await userEvent.click(switcherBtn)

    const dialog = await screen.findByRole('dialog', { name: 'One Person Lab Suite' })
    expect(dialog.textContent).toContain('Intelligent Mail')
    expect(dialog.textContent).toContain('← OPL Portal')
    expect(dialog.textContent).toContain('System Status')
    expect(/[\u4e00-\u9fff]/.test(dialog.textContent || '')).toBe(false)
  })
})

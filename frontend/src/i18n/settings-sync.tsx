import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { MailxClient } from '@/lib/mailx-client'
import { acceptSettingsSnapshot, settingsSession } from '@/lib/settings-cache'
import { applyLanguage, readExplicitOplWebLocale } from './locale'
import { ensureSettingsWatch, retainSettingsWatch } from './settings-watch'
import { useSettings } from '@/features/settings/settings-queries'

export function SettingsSync({ client }: { client: MailxClient }) {
  const queryClient = useQueryClient()
  const { data } = useSettings(client)
  useEffect(() => {
    const refresh = () => {
      // Captured before the request: a focus refresh that lands after a logout
      // must not write the previous user's settings into the cleared cache.
      const epoch = settingsSession(queryClient)
      void ensureSettingsWatch(client, queryClient).then(() => client.getSettings())
        .then((snapshot) => acceptSettingsSnapshot(queryClient, snapshot, epoch)).catch(() => undefined)
    }
    const release = retainSettingsWatch(client, queryClient)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      release()
    }
  }, [client, queryClient])
  useEffect(() => {
    if (!data) return
    const pref = data.settings.general.language
    const explicitWeb = pref === 'system' ? readExplicitOplWebLocale() : null
    if (explicitWeb) {
      applyLanguage(explicitWeb)
    } else {
      applyLanguage(data.effectiveLocale, pref)
    }
  }, [data])
  return null
}

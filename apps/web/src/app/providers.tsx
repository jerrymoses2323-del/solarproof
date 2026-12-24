'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { useState } from 'react'
import { ToastProvider, ToastContainer } from '@/components/toast'
import { NetworkStatusProvider } from '@/components/network-status'
import { OfflineBanner } from '@/components/offline-banner'

const THEME_STORAGE_KEY = 'solarproof:theme'

// Inline pre-paint script: applies the persisted theme to <html> before first
// paint so there is no flash of the wrong theme. Mirrors next-themes' own
// logic but reads from our namespaced storage key.
const themeInitScript = `(function(){try{var k=${JSON.stringify(
  THEME_STORAGE_KEY,
)};var s=localStorage.getItem(k);var t=s?s.replace(/"/g,''):'system';var d=t==='system'?window.matchMedia('(prefers-color-scheme: dark)').matches:t==='dark';var r=document.documentElement;r.classList.remove('light','dark');r.classList.add(d?'dark':'light');r.style.colorScheme=d?'dark':'light';}catch(e){}})();`

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={qc}>
      <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      <ThemeProvider
        attribute="class"
        defaultTheme="system"
        enableSystem
        disableTransitionOnChange
        storageKey="solarproof:theme"
      >
        <NetworkStatusProvider>
          <ToastProvider>
            <OfflineBanner />
            {children}
            <ToastContainer />
          </ToastProvider>
        </NetworkStatusProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
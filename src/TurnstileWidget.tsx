import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    turnstile?: { render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; theme: string }) => string }
  }
}

const SCRIPT_ID = 'cloudflare-turnstile-script'

export function TurnstileWidget({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null)
  const rendered = useRef(false)

  useEffect(() => {
    const render = () => {
      if (!container.current || !window.turnstile || rendered.current) return
      window.turnstile.render(container.current, { sitekey: siteKey, callback: onToken, 'expired-callback': () => onToken(''), theme: 'light' })
      rendered.current = true
    }
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
    if (existing) { existing.addEventListener('load', render); render(); return () => existing.removeEventListener('load', render) }
    const script = document.createElement('script')
    script.id = SCRIPT_ID
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true; script.defer = true; script.addEventListener('load', render); document.head.appendChild(script)
    return () => script.removeEventListener('load', render)
  }, [onToken, siteKey])

  return <div className="turnstile" ref={container}/>
}

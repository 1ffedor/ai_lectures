import { useEffect, useRef } from 'react'

/**
 * A generated app is written for a full page: its theme lives on `:root`
 * (CSS variables) and `body` (background/colour/layout). Inside a shadow root
 * there is no `:root` element, so `:root` rules would never match and the
 * app's CSS variables would be missing — text can end up white on white.
 * Rewrite `:root` and `html` to `:host`; a real `<body>` element is created
 * inside the shadow root below, so `body` rules (and `document.body`) work.
 */
export function scopeShadowCss(css: string): string {
  // Rewrite root selectors at the start of a selector or after a combinator.
  return css.replace(/(^|[\s},>+~(])(:root|html)(?=[\s,{>+~.:#[\])])/g, (_m, prefix: string) =>
    prefix + ':host',
  )
}

/**
 * Renders a generated single-file simulation HTML inline via Shadow DOM:
 * its CSS is isolated from the page, there is no inner scroll (it flows as
 * part of the site), and its scripts run with the shadow root as `document`.
 * Mirrors AppHost's approach for the trainer's other LLM-generated apps.
 */
export function SimulationHost({ html, resetKey = 0 }: { html: string; resetKey?: number }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<ShadowRoot | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const root = shadowRef.current ?? host.attachShadow({ mode: 'open' })
    shadowRef.current = root
    root.innerHTML = ''

    const parsed = new DOMParser().parseFromString(html, 'text/html')

    // Styles (both head and any stray <style> in body). Root selectors are
    // rewritten to :host so the app's theme actually applies in the shadow root.
    parsed.querySelectorAll('style').forEach((s) => {
      const style = document.createElement('style')
      style.textContent = scopeShadowCss(s.textContent ?? '')
      root.appendChild(style)
    })

    // Markup. A real <body> is kept in the shadow root so the app's `body`
    // rules (background, colour, layout) and `document.body` work as written.
    const body = document.createElement('body')
    body.innerHTML = parsed.body ? parsed.body.innerHTML : ''
    // Strip inline script tags from the copied markup: we run them explicitly.
    body.querySelectorAll('script').forEach((s) => s.remove())
    root.appendChild(body)
    const wrapper = body

    const shadowDoc = {
      getElementById: (id: string) => root.getElementById(id) ?? wrapper.querySelector(`#${id}`),
      querySelector: (sel: string) => root.querySelector(sel) ?? wrapper.querySelector(sel),
      querySelectorAll: (sel: string) => root.querySelectorAll(sel),
      createElement: (tag: string) => document.createElement(tag),
      createTextNode: (text: string) => document.createTextNode(text),
      addEventListener: (t: string, cb: EventListener) => root.addEventListener(t, cb),
      body: wrapper,
      documentElement: wrapper,
    }

    parsed.querySelectorAll('script').forEach((s) => {
      const js = s.textContent ?? ''
      if (!js.trim()) return
      try {
        // eslint-disable-next-line no-new-func
        const fn = new Function('document', 'window', 'console', `"use strict";\n${js}`)
        fn(shadowDoc, window, console)
      } catch (err) {
        console.error('[simulation] script error:', err)
        const p = document.createElement('p')
        p.textContent = 'Ошибка выполнения приложения (см. консоль)'
        p.style.cssText = 'padding:12px;color:#dc2626;font-size:13px'
        root.appendChild(p)
      }
    })

    return () => {
      root.innerHTML = ''
    }
  }, [html, resetKey])

  return (
    <div
      ref={hostRef}
      data-testid="simulation-host"
      className="simulation-host block w-full overflow-x-auto rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
    />
  )
}

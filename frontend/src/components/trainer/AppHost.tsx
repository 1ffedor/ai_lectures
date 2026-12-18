import { useEffect, useRef } from 'react'
import type { TrainerApp } from '../../lib/types'

/**
 * Renders the LLM-generated app inline via Shadow DOM: its CSS is isolated
 * from the page, there is no inner scroll, and it looks like part of the site.
 * The app's JS runs inside the shadow root through a Function call, with the
 * shadow root as its scope.
 */

function buildShadowDocument(app: TrainerApp): { html: string; css: string; js: string } {
  const html = app.html || ''
  const css = app.css || ''
  const js = app.javascript || ''
  return { html, css, js }
}

export function AppHost({ app }: { app: TrainerApp }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const shadowRef = useRef<ShadowRoot | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    // reset previous render
    const root = shadowRef.current ?? host.attachShadow({ mode: 'open' })
    shadowRef.current = root
    root.innerHTML = ''

    const { html, css, js } = buildShadowDocument(app)
    const style = document.createElement('style')
    style.textContent = css
    root.appendChild(style)

    const wrapper = document.createElement('div')
    wrapper.innerHTML = html
    root.appendChild(wrapper)

    // Run the app's JS inside the shadow scope: `document` -> shadow root,
    // `window` unchanged, so queries find the app's own nodes.
    const shadowDoc = {
      getElementById: (id: string) => root.getElementById(id) ?? wrapper.querySelector(`#${id}`),
      querySelector: (sel: string) => root.querySelector(sel) ?? wrapper.querySelector(sel),
      querySelectorAll: (sel: string) => root.querySelectorAll(sel),
      createElement: (tag: string) => document.createElement(tag),
      createTextNode: (text: string) => document.createTextNode(text),
      addEventListener: (t: string, cb: EventListener) => root.addEventListener(t, cb),
      body: wrapper,
    }

    try {
      // eslint-disable-next-line no-new-func
      const fn = new Function('document', 'window', 'console', `"use strict";\n${js}`)
      fn(shadowDoc, window, console)
    } catch (err) {
      console.error('[trainer] app script error:', err)
      const p = document.createElement('p')
      p.textContent = 'Ошибка выполнения приложения (см. консоль)'
      p.style.cssText = 'padding:12px;color:#dc2626;font-size:13px'
      root.appendChild(p)
    }

    return () => {
      root.innerHTML = ''
    }
  }, [app])

  return (
    <div
      ref={hostRef}
      data-testid="trainer-app-host"
      className="trainer-app-host rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900"
    />
  )
}

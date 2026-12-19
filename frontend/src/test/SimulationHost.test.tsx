import { describe, expect, it } from 'vitest'
import { render, waitFor } from '@testing-library/react'
import { SimulationHost, scopeShadowCss } from '../components/SimulationHost'

describe('scopeShadowCss', () => {
  it('rewrites :root to :host so CSS variables apply in the shadow root', () => {
    expect(scopeShadowCss(':root{--bg:#f6f6f6;--ink:#1a1a1f}')).toBe(':host{--bg:#f6f6f6;--ink:#1a1a1f}')
  })

  it('rewrites html to :host and leaves body selectors intact', () => {
    expect(scopeShadowCss('html, body { margin: 0; }')).toBe(':host, body { margin: 0; }')
    expect(scopeShadowCss('body { background: var(--bg); color: var(--ink); }')).toBe(
      'body { background: var(--bg); color: var(--ink); }',
    )
  })

  it('rewrites root selectors inside media queries', () => {
    expect(scopeShadowCss('@media (max-width: 600px) { :root { --gap: 4px; } }')).toBe(
      '@media (max-width: 600px) { :host { --gap: 4px; } }',
    )
  })

  it('does not touch unrelated selectors', () => {
    const css = '.panel { color: #1a1a1f; } .headers { border: 0; }'
    expect(scopeShadowCss(css)).toBe(css)
  })
})

describe('SimulationHost', () => {
  it('renders the app body as a real element and keeps its styles', async () => {
    const html = `<!doctype html><html><head><style>
      :root { --ink: #1a1a1f; }
      body { background: #f6f6f6; color: var(--ink); }
      .x { color: var(--ink); }
    </style></head><body><div class="x">видно</div><script>document.body.classList.add('ready')</script></body></html>`
    const { getByTestId } = render(<SimulationHost html={html} />)
    const host = getByTestId('simulation-host')
    await waitFor(() => expect(host.shadowRoot?.querySelector('.x')?.textContent).toBe('видно'))
    const root = host.shadowRoot
    expect(root).not.toBeNull()
    // the app's :root variables now apply (rewritten to :host)
    expect(root?.querySelector('style')?.textContent).toContain(':host')
    // a real <body> exists, so body rules and document.body work
    const body = root?.querySelector('body')
    expect(body).not.toBeNull()
    expect(body?.textContent).toContain('видно')
    expect(body?.classList.contains('ready')).toBe(true)
  })
})

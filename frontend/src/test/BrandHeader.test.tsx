import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from '../App'

// LibraryPage fetches on mount; stub it so the header renders standalone.
vi.mock('../lib/api', async (orig) => {
  const actual = await orig<typeof import('../lib/api')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      listDisciplines: vi.fn(async () => []),
      listLectures: vi.fn(async () => []),
    },
  }
})

describe('brand header (#43)', () => {
  it('links to the department site and VK, and shows the logo', () => {
    render(<App />)
    const siteLinks = screen.getAllByRole('link', { name: /Сайт кафедры|кафедры ИУ-3/ })
    expect(siteLinks.length).toBeGreaterThan(0)
    for (const link of siteLinks) {
      expect(link).toHaveAttribute('href', 'https://www.itbmstu.ru/')
      expect(link).toHaveAttribute('target', '_blank')
    }
    expect(document.querySelector('img[src="/iu3-logo.webp"]')).not.toBeNull()
  })

  it('hides the site header in embedded mode (?embed=1), as used by the presentation', () => {
    window.history.replaceState(null, '', '/?embed=1')
    render(<App />)
    expect(document.querySelector('header.app-header')).toBeNull()
    window.history.replaceState(null, '', '/')
  })
})

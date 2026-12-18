import { describe, expect, it, vi } from 'vitest'
import { api, blockFileUrl } from '../lib/api'

describe('api client', () => {
  it('lists disciplines via /api', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: '1', title: 'Матан' }],
    })
    vi.stubGlobal('fetch', fetchMock)
    const res = await api.listDisciplines()
    expect(res[0].title).toBe('Матан')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/disciplines',
      expect.objectContaining({ headers: { 'Content-Type': 'application/json' } }),
    )
    vi.unstubAllGlobals()
  })

  it('throws error detail on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        json: async () => ({ detail: 'Lecture not found' }),
      }),
    )
    await expect(api.getLecture('x')).rejects.toThrow('Lecture not found')
    vi.unstubAllGlobals()
  })

  it('builds block file url', () => {
    expect(blockFileUrl('blocks/abc.png')).toBe('/api/files/blocks/abc.png')
  })
})

import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import type { ChatRegion } from './NotebookCanvas'

type Message = { role: 'user' | 'assistant'; content: string; image?: string }
type Props = {
  lectureId: string
  page: number
  region: ChatRegion | null
  selecting: boolean
  visible: boolean
  onSelectRegion: () => void
  onClearRegion: () => void
  onClose: () => void
}

export function LectureChat({ lectureId, page, region, selecting, visible, onSelectRegion, onClearRegion, onClose }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [question, setQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { if (visible) end.current?.scrollIntoView?.({ block: 'nearest' }) }, [messages, loading, visible])

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const text = question.trim()
    if (!text || loading) return
    setLoading(true)
    setError('')
    const previous = messages.slice(-6).map(({ role, content }) => ({ role, content: content.slice(0, 6000) }))
    const userMessage: Message = { role: 'user', content: text, image: region?.image }
    setMessages((items) => [...items, userMessage])
    setQuestion('')
    try {
      const { answer } = await api.askLecture(lectureId, { question: text, page: region?.page ?? page, history: previous, image: region?.image })
      setMessages((items) => [...items, { role: 'assistant', content: answer }])
    } catch (e) {
      setError((e as Error).message)
      setMessages((items) => items.slice(0, -1))
      setQuestion(text)
    } finally { setLoading(false) }
  }

  return (
    <aside hidden={!visible} className={`${visible ? 'flex' : 'hidden'} max-h-[48dvh] w-full shrink-0 flex-col border-t border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900 lg:max-h-none lg:w-[360px] lg:border-l lg:border-t-0`} aria-label="Чат DeepSeek">
      <header className="flex shrink-0 items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-700">
        <div>
          <h2 className="font-semibold">Помощник DeepSeek</h2>
          <p className="text-xs text-neutral-500">По материалам лекции</p>
        </div>
        <div className="flex gap-2">
          {messages.length > 0 && <button onClick={() => setMessages([])} disabled={loading} className="text-xs text-neutral-500 disabled:opacity-50">Очистить</button>}
          <button onClick={onClose} aria-label="Закрыть чат" className="rounded-lg px-2 py-1 text-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800">×</button>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {!messages.length && <div className="rounded-xl bg-neutral-50 p-3 text-sm text-neutral-600 dark:bg-neutral-950 dark:text-neutral-300">
          Спроси о формуле, схеме или коде. Чтобы разобрать конкретный фрагмент, выдели его на листе.
        </div>}
        {messages.map((message, index) => (
          <div key={index} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[94%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${message.role === 'user' ? 'bg-indigo-600 text-white' : 'bg-neutral-100 text-neutral-950 dark:bg-neutral-800 dark:text-neutral-50'}`}>
              {message.image && <img src={message.image} alt="Отправленный фрагмент" className="mb-2 max-h-36 w-full rounded-lg bg-white object-contain" />}
              <p className="whitespace-pre-wrap break-words">{message.content}</p>
            </div>
          </div>
        ))}
        {loading && <p className="text-xs text-neutral-500">DeepSeek готовит ответ…</p>}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="shrink-0 space-y-2 border-t border-neutral-200 p-3 dark:border-neutral-700">
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        {region && <div className="flex items-center gap-2 rounded-lg border border-indigo-200 p-2 dark:border-indigo-800">
          <img src={region.image} alt="Выделенная область" className="h-12 w-16 rounded bg-white object-contain" />
          <span className="min-w-0 flex-1 text-xs">Выделенная область · лист {region.page + 1}</span>
          <button type="button" onClick={onClearRegion} aria-label="Убрать выделенную область" className="px-2 text-neutral-500">×</button>
        </div>}
        <button type="button" onClick={onSelectRegion} disabled={loading} aria-pressed={selecting} className={`w-full rounded-lg border px-3 py-2 text-left text-xs font-medium ${selecting ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' : 'border-neutral-200 text-indigo-600 dark:border-neutral-700 dark:text-indigo-300'}`}>
          {selecting ? 'Проведи прямоугольник по листу' : '▧ Выделить область на лекции'}
        </button>
        <textarea value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={3000} rows={2}
          aria-label="Вопрос DeepSeek" placeholder="Задай вопрос…" className="w-full resize-none rounded-xl border border-neutral-300 bg-neutral-50 p-3 text-sm outline-none focus:border-indigo-600 dark:border-neutral-700 dark:bg-neutral-950"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }} />
        <button type="submit" disabled={loading || selecting || !question.trim()} className="w-full rounded-xl bg-indigo-600 py-2 text-sm font-medium text-white disabled:opacity-40">Отправить</button>
      </form>
    </aside>
  )
}

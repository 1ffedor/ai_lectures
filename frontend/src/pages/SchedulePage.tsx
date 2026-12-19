import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import type { ScheduleEntry, ScheduleImportResult } from '../lib/types'
import { Button, buttonClass } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { useToast } from '../components/ui/Toast'
import { usePageTitle } from '../lib/useTheme'

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

function weekdayIndex(value: string): number | null {
  if (!value) return null
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (iso) {
    const date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    return (date.getDay() + 6) % 7
  }
  const raw = value.trim().toLowerCase()
  const map: Record<string, number> = {
    понедельник: 0, пн: 0, вторник: 1, вт: 1, среда: 2, ср: 2,
    четверг: 3, чт: 3, пятница: 4, пт: 4, суббота: 5, сб: 5, воскресенье: 6, вс: 6,
  }
  return map[raw] ?? null
}

function timeLabel(value: string): string {
  const match = /T(\d{2}:\d{2})/.exec(value) || /(\d{1,2}:\d{2})/.exec(value) || /(\d{1,2}\.\d{2})/.exec(value)
  return match ? match[1].replace('.', ':') : ''
}

type Props = {
  initialEntries?: ScheduleEntry[]
}

export function SchedulePage({ initialEntries = [] }: Props) {
  const [url, setUrl] = useState('')
  const [result, setResult] = useState<ScheduleImportResult | null>(null)
  const [entries, setEntries] = useState<ScheduleEntry[]>(initialEntries)
  const [loading, setLoading] = useState<'url' | 'file' | null>(null)
  const [error, setError] = useState('')
  const [dayFilter, setDayFilter] = useState<number | null>(null)
  const toast = useToast()
  usePageTitle('Расписание')

  function apply(res: ScheduleImportResult) {
    setResult(res)
    setEntries(res.entries)
    setError('')
    const created = res.created.length
    toast(
      created > 0
        ? `Расписание загружено, добавлено предметов: ${created}`
        : 'Расписание загружено',
      'success',
    )
  }

  async function loadFromUrl(e: React.FormEvent) {
    e.preventDefault()
    const value = url.trim()
    if (!value || loading) return
    setLoading('url')
    setError('')
    try {
      apply(await api.importScheduleFromUrl(value))
      setUrl('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(null)
    }
  }

  async function loadFromFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || loading) return
    setLoading('file')
    setError('')
    try {
      apply(await api.importScheduleFile(file))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(null)
    }
  }

  const grouped = useMemo(() => {
    const buckets: Record<number, ScheduleEntry[]> = {}
    for (const entry of entries) {
      const day = weekdayIndex(entry.starts_at)
      if (day === null) continue
      if (dayFilter !== null && day !== dayFilter) continue
      ;(buckets[day] ??= []).push(entry)
    }
    for (const day of Object.keys(buckets)) {
      buckets[Number(day)].sort((a, b) => timeLabel(a.starts_at).localeCompare(timeLabel(b.starts_at)))
    }
    return buckets
  }, [entries, dayFilter])

  const hasDays = Object.keys(grouped).length > 0
  const imported = result?.subjects ?? []

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-10 animate-fade-up">
      <section className="hero-panel mb-8 rounded-card px-5 py-7 sm:px-10 sm:py-10">
        <h1 className="mb-3 text-2xl leading-tight sm:text-[40px]">Расписание</h1>
        <p className="max-w-xl text-base leading-relaxed text-neutral-200">
          Загрузите расписание из файла или по ссылке — предметы автоматически появятся в библиотеке, и для каждого можно создать блокнот.
        </p>
      </section>

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <form
          onSubmit={loadFromUrl}
          className="rounded-card border border-brand-border-light bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900"
        >
          <label htmlFor="schedule-url" className="mb-2 block text-sm font-medium">Ссылка на расписание</label>
          <div className="flex gap-2">
            <input
              id="schedule-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…/schedule.ics"
              className="min-w-0 flex-1 rounded-xl border border-neutral-300 bg-neutral-50 px-4 py-2.5 text-sm outline-none focus:border-brand-primary dark:border-neutral-700 dark:bg-neutral-950"
            />
            <Button type="submit" variant="primary" disabled={loading !== null || !url.trim()}>
              {loading === 'url' ? 'Загружаем…' : 'Загрузить'}
            </Button>
          </div>
          <p className="mt-2 text-xs text-neutral-500">Поддерживаются iCal (.ics), CSV и Excel (.xlsx).</p>
        </form>

        <div className="rounded-card border border-brand-border-light bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <label htmlFor="schedule-file" className="mb-2 block text-sm font-medium">Файл расписания</label>
          <input
            id="schedule-file"
            type="file"
            accept=".ics,.csv,.xlsx,.xlsm,text/calendar,text/csv"
            onChange={loadFromFile}
            className="block w-full text-sm text-neutral-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-primary file:px-3 file:py-2 file:text-sm file:text-white hover:file:bg-brand-primary dark:text-neutral-300"
          />
          <p className="mt-2 text-xs text-neutral-500">
            {loading === 'file' ? 'Разбираем файл…' : 'ICS, CSV (предмет; день; время; аудитория) или XLSX.'}
          </p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>
      )}

      {imported.length > 0 && (
        <div className="mb-6 rounded-card border border-brand-border-light bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="mb-2 text-sm font-semibold">Предметы из расписания</h2>
          <div className="flex flex-wrap gap-2">
            {imported.map((subject) => (
              <Link key={subject} to="/" className={buttonClass('secondary', 'sm')}>{subject}</Link>
            ))}
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant={dayFilter === null ? 'primary' : 'secondary'} size="sm" onClick={() => setDayFilter(null)}>
          Все дни
        </Button>
        {WEEKDAYS.map((label, index) => (
          <Button
            key={label}
            variant={dayFilter === index ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setDayFilter(index)}
          >
            {label}
          </Button>
        ))}
      </div>

      {entries.length === 0 && (
        <EmptyState
          title="Расписания пока нет"
          description="Вставьте ссылку или выберите файл расписания — занятия и предметы появятся здесь."
        />
      )}

      {entries.length > 0 && !hasDays && (
        <EmptyState title="Занятий не найдено" description="В расписании нет занятий для выбранного дня." />
      )}

      {hasDays && (
        <div className="space-y-4">
          {WEEKDAYS.map((label, index) => {
            const items = grouped[index]
            if (!items || items.length === 0) return null
            return (
              <section
                key={label}
                className="rounded-card border border-brand-border-light bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900 sm:p-5"
              >
                <h2 className="mb-3 text-lg font-semibold">{label}</h2>
                <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {items.map((entry, i) => (
                    <li key={`${entry.title}-${entry.starts_at}-${i}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-sm">
                      <span className="w-24 shrink-0 font-medium tabular-nums text-brand-primary dark:text-indigo-300">
                        {timeLabel(entry.starts_at) || '—'}
                        {timeLabel(entry.ends_at) ? `–${timeLabel(entry.ends_at)}` : ''}
                      </span>
                      <span className="font-medium">{entry.subject || entry.title}</span>
                      {entry.title && entry.title !== entry.subject && (
                        <span className="text-neutral-500">{entry.title}</span>
                      )}
                      {entry.location && <span className="text-neutral-500">ауд. {entry.location}</span>}
                      {entry.description && <span className="text-neutral-400">{entry.description}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

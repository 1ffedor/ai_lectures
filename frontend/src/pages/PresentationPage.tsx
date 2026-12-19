import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import '../presentation.css'
import { usePageTitle } from '../lib/useTheme'

/**
 * Full-screen pitch deck for BoardSync AI (кафедра ИУ-3).
 * Stage is fixed 1600×900 and scaled to the viewport, like a keynote.
 * The "Демонстрация" slide embeds real app screens (same-origin iframes)
 * instead of a video, so the presentation stays interactive.
 */

type SlideDef = {
  id: string
  name: string
  tone: 'dark' | 'light'
  render: (ctx: SlideCtx) => ReactNode
}

type SlideCtx = {
  active: boolean
  goTo: (id: string) => void
}

type DemoRoute = { id: string; label: string; path: string; hint: string }

/** The app hides its site header when `?embed=1` is present (see App.tsx). */
function embedPath(path: string): string {
  return `${path}${path.includes('?') ? '&' : '?'}embed=1`
}

const DEMO_ROUTES: DemoRoute[] = [
  { id: 'library', label: 'Библиотека', path: '/', hint: 'Дисциплины и лекции: создайте предмет и лекцию — дальше «Сканировать» и тетрадь.' },
  { id: 'schedule', label: 'Расписание', path: '/schedule', hint: 'Загрузите расписание (.ics, CSV, XLSX) — предметы появятся в библиотеке.' },
  { id: 'trainer', label: 'Тренажёр', path: '/trainer', hint: 'Фото доски → интерактивная модель материала в песочнице.' },
  { id: 'trainers', label: 'Мои тренажёры', path: '/trainers', hint: 'Сохранённые интерактивные тренажёры, собранные из лекций.' },
]

// Заполните реальными участниками команды — поля редактируются прямо на слайде.
const TEAM_SLOTS = 4
type TeamMember = { name: string; role: string }
const TEAM_KEY = 'boardsync-presentation-team'
const EMPTY_TEAM: TeamMember[] = Array.from({ length: TEAM_SLOTS }, () => ({ name: '', role: '' }))

function readTeam(): TeamMember[] {
  try {
    const raw = localStorage.getItem(TEAM_KEY)
    if (!raw) return EMPTY_TEAM
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return EMPTY_TEAM
    return EMPTY_TEAM.map((fallback, i) => {
      const item = parsed[i] as Partial<TeamMember> | undefined
      return { name: typeof item?.name === 'string' ? item.name : fallback.name, role: typeof item?.role === 'string' ? item.role : fallback.role }
    })
  } catch {
    return EMPTY_TEAM
  }
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return (parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '—')
}

function FitStage({ children, stageRef, tone }: { children: ReactNode; stageRef: React.RefObject<HTMLDivElement | null>; tone: 'dark' | 'light' }) {
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const fit = () => {
      const scale = Math.min(window.innerWidth / 1600, window.innerHeight / 900)
      el.style.setProperty('--pres-scale', String(scale))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [stageRef])
  return (
    <div className={`pres-stage${tone === 'light' ? ' on-light' : ''}`} ref={stageRef}>
      {children}
    </div>
  )
}

function Brand() {
  return (
    <div className="pres-brand" aria-hidden="true">
      <img src="/iu3-logo.webp" alt="" />
      <span>BoardSync AI</span>
    </div>
  )
}

function Icon({ path, extra }: { path: string; extra?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
      {extra && <path d={extra} />}
    </svg>
  )
}

const ICON = {
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  arrowUpRight: 'M7 17 17 7m-9 0h9v9',
  camera: 'M4 8h3l1.5-2.5h7L17 8h3v11H4V8Z',
  pen: 'm13.5 4.5 6 6L8 22H2v-6L13.5 4.5Z',
  layers: 'M12 3 2.5 8 12 13l9.5-5L12 3ZM2.5 12.5 12 17.5l9.5-5M2.5 17 12 22l9.5-5',
  spark: 'M12 2v4m0 12v4m10-10h-4M6 12H2m16.5-6.5L15.5 8.5m-7 7-3 3m11 0-3-3m-5-5-3-3',
  check: 'M4 12.5 9.5 18 20 6.5',
  users: 'M16 19v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m7-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  image: 'M3 5h18v14H3V5Zm3 10 4-4 3 3 2-2 5 5M8 8.5a1 1 0 1 0 0-.01',
  quiz: 'M9 9a3 3 0 1 1 4.5 2.6c-.9.5-1.5 1.2-1.5 2.4M12 17.5h.01M4 4h16v16H4V4Z',
  pdf: 'M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h5m-5 4h5',
  calendar: 'M4 6h16v15H4V6Zm4-3v5m8-5v5M4 11h16',
}

function CoverSlide() {
  return (
    <>
      <div className="pres-cover-art" aria-hidden="true">
        <div className="pres-cover-wash" />
        <div className="pres-cover-ring" />
        <div className="pres-sheet">
          <div className="pres-sheet-page">
            <div className="pres-sheet-title">Конспект</div>
            <div className="pres-sheet-line" />
            <div className="pres-sheet-line" />
            <div className="pres-sheet-line" />
            <div className="pres-sheet-line blue" />
            <div className="pres-sheet-line" />
            <div className="pres-sheet-line" />
            <div className="pres-sheet-badge">AI</div>
          </div>
        </div>
      </div>
      <div className="pres-cover-copy">
        <p className="pres-eyebrow"><span className="pres-signal" />Кафедра ИУ-3 · МГТУ им. Н.Э. Баумана</p>
        <h1>BoardSync <em>AI</em></h1>
        <p className="pres-tagline">Преподаватель пишет. Ты слушаешь.<br />Фото доски — единый конспект с сохранённым почерком и умной синхронизацией.</p>
      </div>
    </>
  )
}

function TeamSlide() {
  const [team, setTeam] = useState<TeamMember[]>(readTeam)
  const update = (i: number, field: keyof TeamMember, value: string) => {
    setTeam((prev) => {
      const next = prev.map((m, idx) => (idx === i ? { ...m, [field]: value } : m))
      try { localStorage.setItem(TEAM_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }
  return (
    <div className="pres-layout">
      <h2>Команда проекта</h2>
      <div className="pres-people">
        {team.map((member, i) => {
          const filled = member.name.trim() !== ''
          return (
            <figure className="pres-person" key={i}>
              <div className="pres-portrait">
                {filled ? (
                  <span className="pres-initials">{initialsOf(member.name)}</span>
                ) : (
                  <div className="pres-team-slot">
                    <span><strong>Участник {i + 1}</strong>Впишите имя и роль — слайд запомнит их в этом браузере</span>
                  </div>
                )}
              </div>
              <figcaption>
                <div className="pres-team-member">
                  <input
                    type="text"
                    value={member.name}
                    onChange={(e) => update(i, 'name', e.target.value)}
                    placeholder="Имя и фамилия"
                    aria-label={`Имя участника ${i + 1}`}
                  />
                  <input
                    type="text"
                    data-field="role"
                    value={member.role}
                    onChange={(e) => update(i, 'role', e.target.value)}
                    placeholder="Роль в проекте"
                    aria-label={`Роль участника ${i + 1}`}
                  />
                </div>
              </figcaption>
            </figure>
          )
        })}
      </div>
      <p className="pres-team-note">BoardSync AI — учебный проект по направлению «Информационные системы и телекоммуникации».</p>
    </div>
  )
}

function ProblemSlide() {
  const reasons = [
    { icon: ICON.camera, title: 'Доска стёрта — знание потеряно', text: 'Фотографии разбросаны по галерее, а после перемены доска уже вымыта. Вернуть запись «как было» нельзя.' },
    { icon: ICON.layers, title: 'Переписывать — долго и некрасиво', text: 'Ручное переписывание теряет схемы, графики и почерк преподавателя, отнимает время и превращается в копию без смысла.' },
    { icon: ICON.spark, title: 'Новое фото — новый дубль', text: 'Каждое следующее фото того же материала даёт копии. Непонятно, что уже есть в конспекте, а что действительно добавилось.' },
  ]
  return (
    <>
      <div className="pres-edge-art" aria-hidden="true">
        <div className="pres-board">
          <div className="pres-chalk" />
          <div className="pres-chalk w60" />
          <div className="pres-chalk blue w80" />
          <div className="pres-chalk w45" />
          <div className="pres-chalk w80" />
        </div>
      </div>
      <div className="pres-split">
        <h2>Что мешает<br />вести конспект?</h2>
        {reasons.map((r) => (
          <div className="pres-reason" key={r.title}>
            <Icon path={r.icon} />
            <div>
              <h3>{r.title}</h3>
              <p>{r.text}</p>
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function AudienceSlide() {
  return (
    <div className="pres-aud-layout">
      <div className="pres-aud-copy">
        <p className="pres-aud-age">Для студентов и преподавателей</p>
        <h2>Конспект, который<br /><em>растёт сам</em></h2>
        <p>Сфотографировал доску — записи появились в тетради на листах A4. Преподаватель дописал строку или исправил формулу — следующий снимок добавит только изменение, не тронув остальное.</p>
      </div>
      <div className="pres-lecture-visual" aria-hidden="true">
        <div className="pres-phone">
          <div className="pres-phone-bar" />
          <div className="pres-phone-card"><strong>Лекция 3 · Производные</strong><i /><i /><i /></div>
          <div className="pres-phone-card blue"><strong>Новое: +5 записей</strong><i /><i /></div>
          <div className="pres-phone-card"><strong>1 упоминание — проверить</strong><i /></div>
        </div>
        <div className="pres-phone front">
          <div className="pres-phone-bar" />
          <div className="pres-phone-card"><strong>Сканировать доску</strong><i /><i /></div>
          <div className="pres-phone-card"><strong>Тетрадь · Лист 1</strong><i /><i /><i /></div>
          <div className="pres-phone-card blue"><strong>Автосохранено</strong><i /></div>
        </div>
      </div>
    </div>
  )
}

function DemoSlide(_props: SlideCtx) {
  const [routeId, setRouteId] = useState<string>('library')
  const [live, setLive] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const route = DEMO_ROUTES.find((r) => r.id === routeId) ?? DEMO_ROUTES[0]
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const url = `${origin}${route.path}`
  // The embedded app hides its site header (no double chrome, no nested scroll).
  const embedSrc = embedPath(route.path)

  useEffect(() => {
    if (!live) return
    const onKey = (e: KeyboardEvent) => {
      // Let the embedded page scroll with arrows inside the frame only.
      if (e.key === 'Escape') setLive(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [live])

  return (
    <div className="pres-demo-layout">
      <div className="pres-demo-top">
        <h2>BoardSync AI в действии</h2>
        <span className="pres-demo-tools">
          <button
            type="button"
            className="pres-tool-link"
            aria-pressed={live}
            onClick={() => { setReloadKey((k) => k + 1); setLive((v) => !v) }}
            title={live ? 'Остановить встроенный экран' : 'Запустить живой экран приложения'}
          >
            <Icon path={live ? 'M6 6l12 12M18 6 6 18' : 'M7 4l13 8-13 8V4Z'} />
            <span>{live ? 'Остановить экран' : 'Запустить экран'}</span>
          </button>
        </span>
      </div>

      <div className="pres-demo-tabs" role="tablist" aria-label="Экран приложения">
        {DEMO_ROUTES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            className="pres-tab"
            aria-selected={r.id === routeId}
            onClick={() => setRouteId(r.id)}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="pres-cinema">
        <div className="pres-window-head">
          <span className="pres-window-dots" aria-hidden="true"><i /><i /><i /></span>
          <span className="pres-window-url">{url || route.path}</span>
          <a className="pres-window-open" href={route.path} target="_blank" rel="noopener noreferrer">
            Открыть в новой вкладке
            <Icon path={ICON.arrowUpRight} />
          </a>
        </div>
        <div className="pres-frame-wrap">
          {live ? (
            <div className="pres-frame-zoom">
              <iframe
                key={`${routeId}-${reloadKey}`}
                src={embedSrc}
                title={`BoardSync AI — ${route.label}`}
                aria-label={`Экран «${route.label}» приложения BoardSync AI`}
                tabIndex={0}
              />
            </div>
          ) : (
            <div className="pres-frame-poster">
              <button type="button" className="pres-poster-play" onClick={() => { setReloadKey((k) => k + 1); setLive(true) }}>
                <span><Icon path="M7 4l13 8-13 8V4Z" /></span>
                Запустить экран
              </button>
              <p className="pres-poster-line">{route.hint}</p>
            </div>
          )}
        </div>
      </div>
      <p className="pres-demo-hint">
        Живые экраны приложения из этой же сборки. <kbd>Esc</kbd> — остановить экран, вкладки сверху — переключить страницу.
      </p>
    </div>
  )
}

function FeaturesSlide() {
  const features = [
    { icon: ICON.image, title: 'Почерк сохраняется', text: 'OpenCV вырезает рукописные блоки в PNG с прозрачным фоном. Никакой генеративной перерисовки — исходные формы, линии и графики.', cls: '' },
    { icon: ICON.layers, title: 'Умная синхронизация', text: 'Новый скан сравнивается с конспектом. DeepSeek возвращает JSON-план: добавить, заменить, дописать рядом или оставить как есть.', cls: 'alt' },
    { icon: ICON.pen, title: 'Редактор-тетрадь', text: 'React Konva: листы A4, белая/линейка/клетка, ручка, линии, стрелки, фигуры, ластик, масштаб и автосохранение.', cls: 'soft' },
  ]
  return (
    <div className="pres-feat-layout">
      <h2>Что уже умеет MVP</h2>
      <p className="pres-feat-lead">Полный цикл: от фото доски до готового конспекта и проверки изменений.</p>
      <div className="pres-feat-grid">
        {features.map((f) => (
          <div className="pres-feat" key={f.title}>
            <span className={`pres-feat-decor ${f.cls}`}><Icon path={f.icon} /></span>
            <h3>{f.title}</h3>
            <p>{f.text}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

function PipelineSlide() {
  const steps = [
    { n: '01', title: 'Создайте дисциплину и лекцию', text: 'Библиотека: дисциплина → лекция → листы конспекта.' },
    { n: '02', title: 'Загрузите фото доски', text: 'Камера или файл. Ctrl+V вставляет снимок из буфера.' },
    { n: '03', title: 'Обработайте и посмотрите план', text: 'CV исправляет перспективу и свет, вырезает блоки. Рядом — «После обработки».' },
    { n: '04', title: 'Проверьте и примените', text: 'Неоднозначные изменения требуют подтверждения. Применяется только разница.' },
    { n: '05', title: 'Работайте в тетради', text: 'Переносите и изменяйте блоки, дополняйте рисунками, экспортируйте PDF.' },
  ]
  return (
    <>
      <div className="pres-pipe-layout">
        <h2>Пять шагов до конспекта</h2>
        {steps.map((s) => (
          <div className="pres-step" key={s.n}>
            <span className="pres-step-num">{s.n}</span>
            <div>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="pres-flow-art" aria-hidden="true">
        <div className="pres-flow-card"><Icon path={ICON.camera} /><span>Фото доски<small>ручной снимок или файл</small></span></div>
        <div className="pres-flow-arrow"><Icon path="M12 4v16m0 0-6-6m6 6 6-6" /></div>
        <div className="pres-flow-card"><Icon path={ICON.spark} /><span>CV + DeepSeek<small>блоки, OCR-описания, JSON-план</small></span></div>
        <div className="pres-flow-arrow"><Icon path="M12 4v16m0 0-6-6m6 6 6-6" /></div>
        <div className="pres-flow-card accent"><Icon path={ICON.pen} /><span>Единый конспект<small>листы A4, почерк и схемы</small></span></div>
      </div>
    </>
  )
}

function StackSlide() {
  return (
    <>
      <div className="pres-stack-left">
        <div className="pres-split">
          <h2>На чём это<br />сделано</h2>
          <p className="pres-feat-lead">
            Модульно: frontend и backend независимы и связаны только HTTP API. Ключи — только на сервере.
          </p>
        </div>
      </div>
      <div className="pres-stack-right">
        <div className="pres-stack-group">
          <h3>Frontend</h3>
          <div className="pres-chips">
            <span className="pres-chip blue">React</span>
            <span className="pres-chip">TypeScript</span>
            <span className="pres-chip">Vite</span>
            <span className="pres-chip">Tailwind</span>
            <span className="pres-chip">Konva</span>
          </div>
        </div>
        <div className="pres-stack-group">
          <h3>Backend</h3>
          <div className="pres-chips">
            <span className="pres-chip dark">Python</span>
            <span className="pres-chip">FastAPI</span>
            <span className="pres-chip">OpenCV</span>
            <span className="pres-chip">SQLite</span>
          </div>
        </div>
        <div className="pres-stack-group">
          <h3>AI</h3>
          <div className="pres-chips">
            <span className="pres-chip blue">DeepSeek API</span>
            <span className="pres-chip">облачный OCR</span>
            <span className="pres-chip">токен-стриминг тренажёра</span>
          </div>
        </div>
        <div className="pres-metrics">
          <div className="pres-metric"><strong>5</strong><span>действий плана синхронизации: add · update · replace · attach · keep</span></div>
          <div className="pres-metric"><strong>A4</strong><span>листы конспекта с рукописью и схемами, экспорт в PDF</span></div>
          <div className="pres-metric"><strong>0</strong><span>дублей при повторном скане — keep вместо копии</span></div>
          <div className="pres-metric"><strong>2</strong><span>режима тетради: рукопись и распознанный текст</span></div>
        </div>
      </div>
    </>
  )
}

function TrainerSlide() {
  return (
    <div className="pres-feat-layout">
      <h2>Тренажёр из фото</h2>
      <p className="pres-feat-lead" style={{ maxWidth: 1200 }}>Фото доски → модель понимает тему → 2–4 уточняющих вопроса → готовое интерактивное приложение.</p>
      <div className="pres-feat-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 48 }}>
        <div className="pres-feat">
          <span className="pres-feat-decor"><Icon path={ICON.image} /></span>
          <h3>Фото доски</h3>
          <p>Vision-модель определяет тему и границы материала — схемы и записи остаются как на доске.</p>
        </div>
        <div className="pres-feat">
          <span className="pres-feat-decor alt"><Icon path={ICON.quiz} /></span>
          <h3>Уточняющие вопросы</h3>
          <p>2–4 вопроса с вариантами и своим ответом помогают собрать модель под конкретную лекцию.</p>
        </div>
        <div className="pres-feat">
          <span className="pres-feat-decor soft"><Icon path={ICON.spark} /></span>
          <h3>Работающая модель</h3>
          <p>HTML/CSS/JS в песочнице iframe: пользователь управляет системой и видит результат. Никаких тестов и викторин.</p>
        </div>
      </div>
    </div>
  )
}

function RoadmapSlide() {
  const plans = [
    { icon: ICON.calendar, title: 'Камера на телефоне через HTTPS', text: 'getUserMedia работает только по HTTPS вне localhost. Деплой с Caddy уже готов — осталось отладить сценарий со смартфона.' },
    { icon: ICON.image, title: 'Точнее понимать рукопись', text: 'Сейчас глубина смысла блоков берётся из OCR-описаний. Дальше — vision-модель для рукописных формул и схем без локальных моделей.' },
    { icon: ICON.users, title: 'Общий конспект потока', text: 'Один конспект лекции на группу: правки видны всем, история версий и откат уже есть.' },
    { icon: ICON.pdf, title: 'Удобство на устройстве', text: 'Горячие клавиши, оффлайн-режим и быстрый экспорт PDF — чтобы тетрадью было удобно пользоваться на паре.' },
  ]
  return (
    <>
      <div className="pres-pipe-layout">
        <h2>Что дальше?</h2>
        {plans.map((p) => (
          <div className="pres-reason" key={p.title} style={{ gridTemplateColumns: '44px 1fr' }}>
            <Icon path={p.icon} />
            <div>
              <h3>{p.title}</h3>
              <p>{p.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="pres-flow-art" aria-hidden="true">
        <div className="pres-flow-card"><Icon path={ICON.check} /><span>Уже в MVP<small>скан, синхронизация, тетрадь, тренажёр</small></span></div>
        <div className="pres-flow-arrow"><Icon path="M12 4v16m0 0-6-6m6 6 6-6" /></div>
        <div className="pres-flow-card accent"><Icon path={ICON.spark} /><span>Дальше<small>HTTPS-деплой, точный OCR, общий доступ</small></span></div>
      </div>
    </>
  )
}

function FinalSlide() {
  return (
    <>
      <div className="pres-final-art" aria-hidden="true">
        <div className="pres-final-finale" />
      </div>
      <div className="pres-final-copy">
        <h2>Преподаватель пишет.<br /><em>Ты слушаешь.</em></h2>
        <p className="pres-final-tag">BoardSync AI — цифровая тетрадь с сохранённым почерком и умной синхронизацией.</p>
        <a className="pres-end-link" href="/" target="_blank" rel="noopener noreferrer">
          Открыть приложение
          <Icon path={ICON.arrowUpRight} />
        </a>
        <p className="pres-address">Кафедра ИУ-3 «Информационные системы и телекоммуникации» · МГТУ им. Н. Э. Баумана</p>
      </div>
      <div className="pres-end-card">
        <img src="/iu3-logo.webp" alt="" />
        <span>BoardSync AI<small>github.com/1ffedor/ai_lectures</small></span>
      </div>
    </>
  )
}

const SLIDES: SlideDef[] = [
  { id: 'cover', name: 'Обложка', tone: 'dark', render: () => <CoverSlide /> },
  { id: 'team', name: 'Команда', tone: 'light', render: () => <TeamSlide /> },
  { id: 'problem', name: 'Проблема', tone: 'dark', render: () => <ProblemSlide /> },
  { id: 'audience', name: 'Для кого', tone: 'dark', render: () => <AudienceSlide /> },
  { id: 'demo', name: 'Демонстрация', tone: 'dark', render: (ctx) => <DemoSlide {...ctx} /> },
  { id: 'features', name: 'Возможности', tone: 'light', render: () => <FeaturesSlide /> },
  { id: 'pipeline', name: 'Как работает', tone: 'dark', render: () => <PipelineSlide /> },
  { id: 'stack', name: 'Стек', tone: 'light', render: () => <StackSlide /> },
  { id: 'trainer', name: 'Тренажёр', tone: 'light', render: () => <TrainerSlide /> },
  { id: 'roadmap', name: 'Планы', tone: 'dark', render: () => <RoadmapSlide /> },
  { id: 'final', name: 'Финал', tone: 'dark', render: () => <FinalSlide /> },
]

function hashIndex(count: number): number {
  const raw = window.location.hash.replace('#', '')
  if (raw === '') return 0
  const byId = SLIDES.findIndex((s) => s.id === raw)
  if (byId >= 0) return byId
  const n = Number(raw)
  return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : 0
}

export function PresentationPage() {
  usePageTitle('Презентация')
  const [index, setIndex] = useState<number>(() => (typeof window === 'undefined' ? 0 : hashIndex(SLIDES.length)))
  const [menuOpen, setMenuOpen] = useState(false)
  const [leaving, setLeaving] = useState<number | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const touchRef = useRef<{ x: number; y: number } | null>(null)
  const indexRef = useRef(index)
  useEffect(() => {
    indexRef.current = index
  }, [index])

  const go = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, next))
    setIndex((current) => {
      if (current === clamped) return current
      setLeaving(current)
      try { history.replaceState(null, '', `#${clamped + 1}`) } catch { /* ignore */ }
      return clamped
    })
  }, [])

  const goId = useCallback((id: string) => go(SLIDES.findIndex((s) => s.id === id)), [go])

  // Hash navigation (#3 or #demo) works for deep links from other pages.
  useEffect(() => {
    const onHash = () => setIndex(hashIndex(SLIDES.length))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Leaving slide class is cleared after the transition so it can be restyled.
  useEffect(() => {
    if (leaving === null) return
    const timer = window.setTimeout(() => setLeaving(null), 560)
    return () => window.clearTimeout(timer)
  }, [leaving, index])

  // Lock the outer page while the deck is open. Focusing/scrolling inside the
  // scaled iframe makes browsers scroll the parent document, which pushed the
  // 1600×900 stage out of the viewport (header and demo hint got cut off).
  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const prevHtmlOverflow = html.style.overflow
    const prevBodyOverflow = body.style.overflow
    const prevScrollRestoration = history.scrollRestoration
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    try { history.scrollRestoration = 'manual' } catch { /* ignore */ }
    const reset = () => { if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0) }
    reset()
    window.addEventListener('scroll', reset, { passive: true })
    // Focusing the embedded app can also scroll the parent on some browsers.
    window.addEventListener('focusin', () => window.requestAnimationFrame(reset))
    return () => {
      html.style.overflow = prevHtmlOverflow
      body.style.overflow = prevBodyOverflow
      try { history.scrollRestoration = prevScrollRestoration } catch { /* ignore */ }
      window.removeEventListener('scroll', reset)
    }
  }, [])

  const openMenu = useCallback(() => {
    setMenuOpen(true)
    window.requestAnimationFrame(() => menuButtonRefs.current[indexRef.current]?.focus())
  }, [])
  const closeMenu = useCallback(() => setMenuOpen(false), [])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); return }
      if (e.key !== 'Tab') return
      const items = menuButtonRefs.current.filter(Boolean) as HTMLButtonElement[]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [menuOpen, closeMenu])

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch { /* fullscreen may be denied by the browser */ }
  }, [])

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFs)
    return () => document.removeEventListener('fullscreenchange', onFs)
  }, [])

  // Keyboard: arrows/pg up/down/space to navigate, Home/End, M for menu, F for fullscreen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || menuOpen) return
      const target = e.target instanceof Element ? e.target : null
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.code === 'KeyF') { e.preventDefault(); void toggleFullscreen(); return }
      if (e.code === 'KeyM') { e.preventDefault(); openMenu(); return }
      // Never hijack arrows inside the embedded live app frame.
      if (target && target.closest('iframe')) return
      const onControl = Boolean(target && target.closest('button, a'))
      let next: number | undefined
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (!onControl && e.code === 'Space')) next = indexRef.current + 1
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') next = indexRef.current - 1
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = SLIDES.length - 1
      if (next !== undefined) { e.preventDefault(); go(next) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, menuOpen, openMenu, toggleFullscreen])

  // Swipe navigation on touch screens (ignores controls and the live iframe).
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    const target = e.target as HTMLElement
    touchRef.current = e.touches.length === 1 && !target.closest('iframe, button, a, .pres-menu') ? { x: t.clientX, y: t.clientY } : null
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touchRef.current) return
    const t = e.changedTouches[0]
    const dx = t.clientX - touchRef.current.x
    const dy = t.clientY - touchRef.current.y
    touchRef.current = null
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.6) go(indexRef.current + (dx < 0 ? 1 : -1))
  }

  // Parallax on the cover sheet, mouse only.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (indexRef.current !== 0 || e.pointerType !== 'mouse') return
      const sheet = stageRef.current?.querySelector<HTMLElement>('.pres-sheet')
      if (!sheet) return
      sheet.style.setProperty('--dx', `${(e.clientX / window.innerWidth - 0.5) * 12}px`)
      sheet.style.setProperty('--dy', `${(e.clientY / window.innerHeight - 0.5) * 9}px`)
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  const current = SLIDES[index]

  return (
    <div
      className="pres-root"
      role="application"
      aria-label="Презентация BoardSync AI"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <FitStage stageRef={stageRef} tone={current.tone}>
        <div className="pres-slides">
            {SLIDES.map((slide, i) => {
              const active = i === index
              const isLeaving = i === leaving && i !== index
              return (
                <section
                  key={slide.id}
                  className={`pres-slide ${slide.tone}${active ? ' active' : ''}${isLeaving ? ' leaving' : ''}`}
                  aria-label={slide.name}
                  aria-hidden={!active}
                  inert={active ? undefined : true}
                  data-slide-name={slide.name}
                >
                  <Brand />
                  {active ? slide.render({ active, goTo: goId }) : null}
                </section>
              )
            })}
          </div>

          <footer className="pres-transport">
            <button type="button" className="pres-index-toggle" onClick={openMenu} aria-label="Список слайдов" title="Список слайдов (M)">
              <Icon path="M4 6h16M4 12h16M4 18h16" />
              <span>{current.name}</span>
            </button>
            <nav className="pres-marks" aria-label="Перейти к слайду">
              {SLIDES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`${i + 1}. ${s.name}`}
                  title={`${i + 1}. ${s.name}`}
                  aria-current={i === index ? 'step' : undefined}
                  className={i < index ? 'past' : ''}
                  onClick={() => go(i)}
                >
                  <b />
                </button>
              ))}
            </nav>
            <div className="pres-counter"><strong>{String(index + 1).padStart(2, '0')}</strong> / {String(SLIDES.length).padStart(2, '0')}</div>
            <button type="button" className="pres-icon-btn" title="Предыдущий слайд (←)" aria-label="Предыдущий слайд" disabled={index === 0} onClick={() => go(index - 1)}>
              <Icon path="M15 5l-7 7 7 7" />
            </button>
            <button type="button" className="pres-icon-btn" title="Следующий слайд (→)" aria-label="Следующий слайд" disabled={index === SLIDES.length - 1} onClick={() => go(index + 1)}>
              <Icon path="M9 5l7 7-7 7" />
            </button>
            <button type="button" className="pres-icon-btn pres-fullscreen" title="Полный экран (F)" aria-label={fullscreen ? 'Выйти из полного экрана' : 'Полный экран'} aria-pressed={fullscreen} onClick={() => void toggleFullscreen()}>
              <Icon path={fullscreen ? 'M9 4H4v5m11-5h5v5M9 20H4v-5m11 5h5v-5' : 'M4 9V4h5m11 5V4h-5M4 15v5h5m11-5v5h-5'} />
            </button>
        </footer>
      </FitStage>

      {menuOpen && (
        <div
          className="pres-menu"
          ref={menuRef}
          role="dialog"
          aria-modal="true"
          aria-label="Слайды"
          onClick={(e) => { if (e.target === e.currentTarget) closeMenu() }}
        >
          <div className="pres-menu-top">
            <h2>Слайды</h2>
            <a className="pres-menu-exit" href="/">← В приложение</a>
            <button type="button" className="pres-icon-btn" onClick={closeMenu} aria-label="Закрыть список">
              <Icon path="M6 6l12 12M18 6 6 18" />
            </button>
          </div>
          <div className="pres-menu-items">
            {SLIDES.map((s, i) => (
              <button
                key={s.id}
                ref={(el) => { menuButtonRefs.current[i] = el }}
                type="button"
                className={`pres-menu-item${i === index ? ' current' : ''}`}
                onClick={() => { closeMenu(); go(i) }}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

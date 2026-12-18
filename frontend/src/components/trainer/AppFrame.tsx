/**
 * Renders LLM-generated HTML/CSS/JS in a sandboxed iframe.
 * `allow-scripts` only (no allow-same-origin): the app runs its own JS but
 * cannot touch our page, cookies or storage.
 */
export function AppFrame({
  title,
  document,
  height = 620,
}: {
  title?: string
  document: string
  height?: number
}) {
  if (!document) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-6 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-neutral-900">
        Пустой документ приложения
      </div>
    )
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
      <iframe
        title={title || 'Интерактивное приложение'}
        srcDoc={document}
        sandbox="allow-scripts"
        data-testid="trainer-app-frame"
        className="block w-full"
        style={{ height }}
      />
    </div>
  )
}

/** First letter of a title in uppercase, used as the brand monogram badge. */
export function monogramLetter(title: string): string {
  return (title.trim()[0] ?? '?').toUpperCase()
}

/** Square brand monogram (bold blue tile with a white letter), кафедра ИУ-3 style. */
export function Monogram({ letter, size = 'md' }: { letter: string; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-9 w-9 text-base' : 'h-11 w-11 text-lg'
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-xl bg-brand-primary font-display leading-none text-white ${box}`}
    >
      {letter}
    </span>
  )
}

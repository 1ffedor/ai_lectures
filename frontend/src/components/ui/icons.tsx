import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

/** Outlined 20x20 editor icons (stroke = currentColor), used by tool buttons. */
export function SelectIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M4.5 2.5 15 9l-4.6 1.5L8.6 15 4.5 2.5Z" />
    </svg>
  )
}

export function PenIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="m13.5 3.5 3 3-8.5 8.5-4 1 1-4 8.5-8.5Z" />
      <path d="m11.5 5.5 3 3" />
    </svg>
  )
}

export function LineIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" aria-hidden="true" {...props}>
      <path d="M3.5 16.5 16.5 3.5" />
    </svg>
  )
}

export function ArrowIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M3.5 16.5 16.5 3.5M16.5 3.5H8.5M16.5 3.5v8" />
    </svg>
  )
}

export function RectangleIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3" y="5" width="14" height="10" rx="1.5" />
    </svg>
  )
}

export function EllipseIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}>
      <ellipse cx="10" cy="10" rx="7" ry="5" />
    </svg>
  )
}

export function EraserIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M8.5 16.5H17" />
      <path d="m10.5 3.5 5 5-7.5 7.5H5.5l-2.5-2.5 7.5-10Z" />
      <path d="m7.5 6.5 5 5" />
    </svg>
  )
}

export function TrainerIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
      <path d="m5.5 10.5 3-3 2 2 3.5-3.5" />
      <path d="M7 17h6M10 13.5V17" />
    </svg>
  )
}

import { useEffect, useRef } from 'react'

/**
 * Calls `onImage` when an image is pasted from the clipboard (Ctrl+V / Cmd+V).
 * Ignores pastes that target text inputs, so normal text editing keeps working.
 */
export function useClipboardImage(onImage: (file: File) => void, enabled = true) {
  const handlerRef = useRef(onImage)
  handlerRef.current = onImage

  useEffect(() => {
    if (!enabled) return
    function onPaste(event: ClipboardEvent) {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return

      const items = Array.from(event.clipboardData?.items ?? [])
      const item = items.find((i) => i.kind === 'file' && i.type.startsWith('image/'))
      if (!item) return
      const file = item.getAsFile()
      if (!file) return
      event.preventDefault()
      const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
      const named =
        file.name && file.name !== 'image.png'
          ? file
          : new File([file], `clipboard.${ext}`, { type: file.type || 'image/png' })
      handlerRef.current(named)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [enabled])
}

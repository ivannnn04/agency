'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

// A panel from the bottom on the phone, a dialog on the computer
export default function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    if (!box.current?.contains(document.activeElement)) box.current?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); before?.focus?.() }
  }, [])
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        className="bg-white w-full sm:max-w-md max-h-[92dvh] rounded-t-3xl sm:rounded-3xl flex flex-col outline-none">
        <div className="flex items-center justify-between pl-5 pr-3 pt-3 pb-2 flex-shrink-0">
          <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Закрити" className="w-11 h-11 flex items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"><X size={20} /></button>
        </div>
        <div className="px-5 pb-4 overflow-y-auto overscroll-contain flex-1 min-h-0">{children}</div>
        {footer && <div className="px-5 pt-3 border-t border-gray-100 flex-shrink-0" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>{footer}</div>}
      </div>
    </div>
  )
}

export const field = 'w-full h-12 border border-gray-200 rounded-xl px-3.5 bg-white text-base text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-400'
export const label = 'block text-sm text-gray-500 mb-1.5'

export function Segmented<T extends string>({ value, options, onChange, name, disabled }: {
  value: T; options: [T, string][]; onChange: (v: T) => void; name: string; disabled?: boolean
}) {
  return (
    <div role="group" aria-label={name} className="flex bg-gray-100 rounded-xl p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" disabled={disabled} aria-pressed={value === v} onClick={() => onChange(v)}
          className={`flex-1 min-w-10 h-10 px-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-60 ${value === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

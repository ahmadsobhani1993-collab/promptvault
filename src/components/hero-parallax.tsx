'use client'

import { useRef, type PointerEvent, type ReactNode } from 'react'

export default function HeroParallax({
  children,
  className,
}: {
  children: ReactNode
  className: string
}) {
  const ref = useRef<HTMLElement>(null)

  const resetParallax = () => {
    const element = ref.current
    if (!element) return
    for (const property of ['--mx', '--my', '--far-x', '--far-y', '--near-x', '--near-y']) {
      element.style.setProperty(property, '0')
    }
  }

  const updateParallax = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const element = ref.current
    if (!element) return
    const bounds = element.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return

    const x = Math.max(-0.5, Math.min(0.5, (event.clientX - bounds.left) / bounds.width - 0.5))
    const y = Math.max(-0.5, Math.min(0.5, (event.clientY - bounds.top) / bounds.height - 0.5))

    element.style.setProperty('--mx', String(x))
    element.style.setProperty('--my', String(y))
    element.style.setProperty('--far-x', `${x * 12}px`)
    element.style.setProperty('--far-y', `${y * 12}px`)
    element.style.setProperty('--near-x', `${x * 36}px`)
    element.style.setProperty('--near-y', `${y * 36}px`)
  }

  return (
    <section
      ref={ref}
      className={className}
      onPointerMove={updateParallax}
      onPointerLeave={resetParallax}
    >
      {children}
    </section>
  )
}

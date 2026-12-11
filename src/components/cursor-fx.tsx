'use client'

import { useEffect, useRef } from 'react'

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  friction: number
  gravity: number
  radius: number
  opacity: number
  color: string
  life: number
  maxLife: number
  spark: boolean
}

const MAX_PARTICLES = 400
const COLORS = ['#f1e6cc', '#d9c08a'] as const

export default function CursorFX() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return
    const ctx: CanvasRenderingContext2D = context

    const finePointer = window.matchMedia('(pointer: fine)')
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let enabled = finePointer.matches && !reducedMotion.matches
    let width = 0
    let height = 0
    let frameId: number | null = null
    let lastX: number | null = null
    let lastY: number | null = null
    let particles: Particle[] = []

    const resize = () => {
      width = window.innerWidth
      height = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const stopFrame = () => {
      if (frameId === null) return
      cancelAnimationFrame(frameId)
      frameId = null
    }

    const clearCanvas = () => ctx.clearRect(0, 0, width, height)

    const scheduleFrame = () => {
      if (enabled && !document.hidden && particles.length > 0 && frameId === null) {
        frameId = requestAnimationFrame(drawFrame)
      }
    }

    const addParticle = (x: number, y: number, burst: boolean) => {
      const angle = Math.random() * Math.PI * 2
      const speed = burst ? 1.2 + Math.random() * 3.2 : 0.15 + Math.random() * 0.5
      const life = burst ? 55 + Math.floor(Math.random() * 31) : 40 + Math.floor(Math.random() * 31)

      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        friction: burst ? 0.94 : 0.98,
        gravity: burst ? 0.02 : 0.012,
        radius: 0.7 + Math.random() * (burst ? 1.4 : 0.9),
        opacity: burst ? 0.95 : 0.7,
        color: Math.random() < 0.35 ? COLORS[1] : COLORS[0],
        life,
        maxLife: life,
        spark: Math.random() < (burst ? 0.35 : 0.1),
      })

      if (particles.length > MAX_PARTICLES) {
        particles.splice(0, particles.length - MAX_PARTICLES)
      }
    }

    function drawFrame() {
      frameId = null
      if (!enabled || document.hidden) return

      clearCanvas()
      const active: Particle[] = []

      for (const particle of particles) {
        particle.life -= 1
        particle.vx *= particle.friction
        particle.vy *= particle.friction
        particle.x += particle.vx
        particle.y += particle.vy + particle.gravity

        if (particle.life <= 0) continue

        const progress = particle.life / particle.maxLife
        const alpha = progress * particle.opacity
        const radius = particle.radius * (0.4 + 0.6 * progress)
        ctx.globalAlpha = alpha
        ctx.fillStyle = particle.color
        ctx.beginPath()
        ctx.arc(particle.x, particle.y, radius, 0, Math.PI * 2)
        ctx.fill()

        if (particle.spark) {
          const length = particle.radius * 2 * progress / Math.SQRT2
          ctx.strokeStyle = particle.color
          ctx.lineWidth = 0.6
          ctx.beginPath()
          ctx.moveTo(particle.x - length, particle.y - length)
          ctx.lineTo(particle.x + length, particle.y + length)
          ctx.moveTo(particle.x + length, particle.y - length)
          ctx.lineTo(particle.x - length, particle.y + length)
          ctx.stroke()
        }

        active.push(particle)
      }

      ctx.globalAlpha = 1
      particles = active
      scheduleFrame()
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (!enabled || event.pointerType !== 'mouse') return

      if (lastX === null || lastY === null) {
        lastX = event.clientX
        lastY = event.clientY
        return
      }

      if (Math.hypot(event.clientX - lastX, event.clientY - lastY) < 14) return

      lastX = event.clientX
      lastY = event.clientY
      addParticle(event.clientX, event.clientY, false)
      addParticle(event.clientX, event.clientY, false)
      scheduleFrame()
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!enabled || event.button !== 0 || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return

      lastX = event.clientX
      lastY = event.clientY
      for (let index = 0; index < 26; index += 1) {
        addParticle(event.clientX, event.clientY, true)
      }
      scheduleFrame()
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopFrame()
        return
      }
      scheduleFrame()
    }

    const updateEnabled = () => {
      enabled = finePointer.matches && !reducedMotion.matches
      if (!enabled) {
        stopFrame()
        particles = []
        clearCanvas()
        lastX = null
        lastY = null
      }
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('pointerdown', handlePointerDown, { passive: true })
    document.addEventListener('visibilitychange', handleVisibilityChange)
    finePointer.addEventListener('change', updateEnabled)
    reducedMotion.addEventListener('change', updateEnabled)

    return () => {
      stopFrame()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      finePointer.removeEventListener('change', updateEnabled)
      reducedMotion.removeEventListener('change', updateEnabled)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className="cursor-fx-canvas" />
}

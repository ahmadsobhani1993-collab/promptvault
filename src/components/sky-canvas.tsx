'use client'

import { useEffect, useRef } from 'react'

type Star = {
  x: number
  y: number
  radius: number
  opacity: number
  twinkleSpeed: number
  phase: number
  twinkles: boolean
}

type Meteor = {
  x: number
  y: number
  unitX: number
  unitY: number
  startedAt: number
}

const CLUSTER_CENTERS = [
  [0.14, 0.2],
  [0.37, 0.36],
  [0.65, 0.18],
  [0.84, 0.49],
  [0.43, 0.79],
] as const

const ATLAS_PATTERNS = [
  {
    nodes: [[-0.8, -0.16], [-0.3, 0.04], [0.05, -0.45], [0.48, -0.18], [0.82, 0.28]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 3]],
  },
  {
    nodes: [[-0.72, 0.28], [-0.34, -0.12], [0.08, -0.28], [0.42, 0.12], [0.76, -0.22]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 3]],
  },
  {
    nodes: [[-0.78, -0.3], [-0.35, 0.08], [0.03, -0.18], [0.45, 0.32], [0.8, -0.08]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [0, 2]],
  },
  {
    nodes: [[-0.8, 0.18], [-0.42, -0.2], [-0.02, 0.16], [0.36, -0.32], [0.78, -0.04]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [1, 3]],
  },
  {
    nodes: [[-0.74, -0.08], [-0.36, 0.3], [0.04, -0.28], [0.4, 0.06], [0.78, 0.28]],
    edges: [[0, 1], [1, 2], [2, 3], [3, 4], [0, 2]],
  },
] as const

function createRandom(seed: number) {
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}

function gaussian(random: () => number) {
  return (random() + random() + random() + random() - 2) / 2
}

export default function SkyCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return

    let width = 0
    let height = 0
    let frameId = 0
    let stars: Star[] = []
    let meteor: Meteor | null = null
    let nextMeteorAt = 0
    let random = createRandom(7)
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = motionPreference.matches

    const cancelFrame = () => {
      if (!frameId) return
      cancelAnimationFrame(frameId)
      frameId = 0
    }

    const initialize = () => {
      width = window.innerWidth
      height = window.innerHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)

      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      context.setTransform(dpr, 0, 0, dpr, 0, 0)

      random = createRandom(7)
      const starCount = Math.max(14, Math.round((width * height) / 9000))
      const clusteredCount = Math.round(starCount * 0.65)
      const brightIndexes = new Set(
        Array.from({ length: Math.min(7, starCount) }, (_, index) =>
          Math.round((index * (starCount - 1)) / (Math.min(7, starCount) - 1))
        )
      )
      const twinkleIndexes = new Set(Array.from(brightIndexes).slice(0, 3))

      stars = Array.from({ length: starCount }, (_, index) => {
        let x: number
        let y: number

        if (index < clusteredCount) {
          const center = CLUSTER_CENTERS[index % CLUSTER_CENTERS.length]
          const radius = 80 + random() * 140
          x = center[0] * width + gaussian(random) * (radius / 2)
          y = center[1] * height + gaussian(random) * (radius / 2)
          x = Math.max(0, Math.min(width, x))
          y = Math.max(0, Math.min(height, y))
        } else {
          x = random() * width
          y = random() * height
        }

        const bright = brightIndexes.has(index)
        return {
          x,
          y,
          radius: bright ? 1.1 + random() * 0.7 : 0.5 + random() * 0.5,
          opacity: bright ? 0.75 : 0.18 + random() * 0.25,
          twinkleSpeed: (Math.PI * 2) / (6000 + random() * 4000),
          phase: random() * Math.PI * 2,
          twinkles: twinkleIndexes.has(index),
        }
      })

      meteor = null
      nextMeteorAt = performance.now() + 12000 + random() * 10000
    }

    const drawAtlas = () => {
      const scale = Math.max(48, Math.min(width, height) * 0.17)
      context.save()
      context.lineWidth = 0.8
      context.strokeStyle = 'rgba(184, 151, 90, 0.27)'
      context.fillStyle = 'rgba(239, 232, 218, 0.58)'

      ATLAS_PATTERNS.forEach((pattern, patternIndex) => {
        const center = CLUSTER_CENTERS[patternIndex]
        const points = pattern.nodes.map(([offsetX, offsetY]) => [
          center[0] * width + offsetX * scale,
          center[1] * height + offsetY * scale,
        ])

        context.beginPath()
        pattern.edges.forEach(([from, to]) => {
          const start = points[from]
          const end = points[to]
          if (!start || !end) return
          context.moveTo(start[0], start[1])
          context.lineTo(end[0], end[1])
        })
        if (patternIndex === 1 || patternIndex === 3) context.setLineDash([2, 4])
        context.stroke()
        context.setLineDash([])

        points.forEach(([x, y], index) => {
          context.beginPath()
          context.arc(x, y, index === 2 ? 2 : 1.25, 0, Math.PI * 2)
          context.fill()
        })

        if (patternIndex === 0 || patternIndex === 2 || patternIndex === 4) {
          context.strokeStyle = 'rgba(184, 151, 90, 0.14)'
          context.lineWidth = 0.65
          context.beginPath()
          context.arc(center[0] * width, center[1] * height, scale * 0.72, Math.PI * 0.12, Math.PI * 1.58)
          context.stroke()
          context.strokeStyle = 'rgba(184, 151, 90, 0.27)'
          context.lineWidth = 0.8
        }
      })

      context.restore()
    }

    const draw = (timestamp: number) => {
      context.clearRect(0, 0, width, height)
      drawAtlas()
      context.fillStyle = '#efe8da'

      for (const star of stars) {
        const twinkle = !reducedMotion && star.twinkles
          ? 0.6 + 0.4 * ((Math.sin(timestamp * star.twinkleSpeed + star.phase) + 1) / 2)
          : 1
        context.globalAlpha = star.opacity * twinkle
        context.beginPath()
        context.arc(star.x, star.y, star.radius, 0, Math.PI * 2)
        context.fill()
      }

      context.globalAlpha = 1
      if (reducedMotion) return

      if (!meteor && timestamp >= nextMeteorAt) {
        const angle = Math.PI / 5
        meteor = {
          x: random() * width,
          y: random() * height * 0.45,
          unitX: Math.cos(angle),
          unitY: Math.sin(angle),
          startedAt: timestamp,
        }
        nextMeteorAt = timestamp + 12000 + random() * 10000
      }

      if (meteor) {
        const progress = (timestamp - meteor.startedAt) / 1100
        if (progress >= 1) {
          meteor = null
        } else {
          const headX = meteor.x + meteor.unitX * 220 * progress
          const headY = meteor.y + meteor.unitY * 220 * progress
          const tailX = headX - meteor.unitX * 150
          const tailY = headY - meteor.unitY * 150
          const gradient = context.createLinearGradient(tailX, tailY, headX, headY)
          gradient.addColorStop(0, 'rgba(239,232,218,0)')
          gradient.addColorStop(1, `rgba(239,232,218,${0.42 * (1 - progress)})`)
          context.strokeStyle = gradient
          context.lineWidth = 0.8
          context.beginPath()
          context.moveTo(tailX, tailY)
          context.lineTo(headX, headY)
          context.stroke()
        }
      }
    }

    const animate = (timestamp: number) => {
      frameId = 0
      draw(timestamp)
      if (!reducedMotion && !document.hidden) {
        frameId = requestAnimationFrame(animate)
      }
    }

    const render = () => {
      cancelFrame()
      draw(performance.now())
      if (!reducedMotion && !document.hidden) {
        frameId = requestAnimationFrame(animate)
      }
    }

    const handleVisibilityChange = () => {
      if (document.hidden) {
        cancelFrame()
        return
      }
      render()
    }

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches
      meteor = null
      render()
    }

    const handleResize = () => {
      initialize()
      render()
    }

    initialize()
    render()
    window.addEventListener('resize', handleResize)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    motionPreference.addEventListener('change', handleMotionChange)

    return () => {
      cancelFrame()
      window.removeEventListener('resize', handleResize)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      motionPreference.removeEventListener('change', handleMotionChange)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 h-full w-full" />
}

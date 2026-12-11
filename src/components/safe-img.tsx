'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { canOptimizeImage, getImageUrl, getVideoPosterUrl } from '@/lib/image-utils'

export default function SafeImg({
  src, alt, className, loading, isDetail = false, width, height, fill, sizes, priority = false, quality, unoptimized
}: {
  src: string; alt: string; className?: string; loading?: 'lazy' | 'eager'
  isDetail?: boolean; width?: number; height?: number; fill?: boolean
  sizes?: string; priority?: boolean; quality?: number; unoptimized?: boolean
}) {
  const resolvedSrc = getImageUrl(src)
  const [failed, setFailed] = useState(!resolvedSrc)
  useEffect(() => {
    setFailed(!resolvedSrc)
  }, [resolvedSrc])

  const fallback = (
    <div
      role="img"
      aria-label={alt}
      className={`grid place-items-center bg-[#14110d] text-[var(--muted)] ${className ?? ''}`}
      style={!fill && width && height ? { aspectRatio: `${width} / ${height}` } : undefined}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-8 w-8">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <circle cx="8.5" cy="9" r="1.5" />
        <path d="m21 15-5-5L5 20" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )

  if (failed) {
    return fill ? <div className="relative h-full w-full">{fallback}</div> : fallback
  }

  const cur = resolvedSrc
  const isVideo = !!cur && (cur.match(/\.(mp4|webm|ogg|ogv|mov)($|\?)/i) || cur.includes('/video/upload/'))

  const seekToPreviewFrame = (video: HTMLVideoElement) => {
    if (Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = Math.min(Math.max(video.duration * 0.08, 0.25), 1.5)
    }
  }

  if (isVideo && !isDetail) {
    return (
      <div className="relative w-full h-full overflow-hidden bg-gradient-to-br from-[#24201a] to-black">
        <video
          src={cur}
          preload="metadata"
          muted
          playsInline
          poster={getVideoPosterUrl(cur)}
          onLoadedData={(event) => seekToPreviewFrame(event.currentTarget)}
          onSeeked={(event) => event.currentTarget.pause()}
          onError={() => setFailed(true)}
          className={`${className} pointer-events-none object-cover w-full h-full`}
        />
        <div className="absolute bottom-2 left-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 backdrop-blur text-gold-bright pointer-events-none">
          <svg className="h-3 w-3 fill-current ml-0.5" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" /></svg>
        </div>
      </div>
    )
  }

  if (isVideo && isDetail) {
    return (
      <div className="relative w-full overflow-hidden rounded-2xl border border-line bg-[#0B0B0D] aspect-[4/3] md:aspect-video flex items-center justify-center shadow-lg">
        <video
          src={cur}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={(event) => seekToPreviewFrame(event.currentTarget)}
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        >مرورگر شما از پخش ویدیو پشتیبانی نمی‌کند.</video>
      </div>
    )
  }

  if (fill) {
    return (
      <div className="relative w-full h-full">
        <Image
          src={cur}
          alt={alt}
          fill
          sizes={sizes ?? '100vw'}
          priority={priority}
          fetchPriority={priority ? 'high' : undefined}
          quality={quality}
          className={`object-cover ${className}`}
          loading={priority ? undefined : (loading ?? 'lazy')}
          unoptimized={unoptimized ?? !canOptimizeImage(cur)}
          onError={() => setFailed(true)}
        />
      </div>
    )
  }

  return (
    <Image
      src={cur} alt={alt}
      width={width || 400} height={height || 300}
      sizes={sizes}
      priority={priority}
      fetchPriority={priority ? 'high' : undefined}
      quality={quality}
      className={className}
      loading={priority ? undefined : (loading ?? 'lazy')}
      unoptimized={unoptimized ?? !canOptimizeImage(cur)}
      onError={() => setFailed(true)}
    />
  )
}

'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import CopyButton from '@/components/copy-button'

interface Section {
  id: string
  titleFa: string
  titleEn: string
  text: string
  isCustomizable: boolean
  hintFa: string
  hintEn: string
}

function parseSmartAnatomy(raw: string): { sections: Section[]; negative: string; ar: string } {
  let main = raw
  let negative = ''
  let ar = ''

  const arMatch = raw.match(/--(?:ar|aspect)\s+([0-9:]+)/i) || raw.match(/(?:Vertical portrait|portrait|landscape|ratio)\s+([0-9:]+)/i)
  if (arMatch) {
    ar = arMatch[1]
  }

  const negMatch = raw.match(/(?:Negative prompt:|Negative:)\s*([\s\S]*?)(?=(?:\n\n|$))/i)
  if (negMatch) {
    negative = negMatch[1].trim()
    main = raw.replace(negMatch[0], '').trim()
  }

  const sections: Section[] = []
  const hasLabels = /\b(?:Expression|Outfit|Action|Environment|Lighting|Art Style|Details|Shot with):/i.test(main)

  if (hasLabels) {
    const parts = main.split(/(?=\b(?:Expression|Outfit|Action|Environment|Lighting|Art Style|Details|Shot with):)/gi)
    parts.forEach((p, idx) => {
      const clean = p.trim()
      if (!clean) return

      let titleFa = 'جزئیات صحنه'
      let titleEn = 'Scene Details'
      let customizable = true
      let hintFa = 'قابل ویرایش دلخواه'
      let hintEn = 'Editable field'

      if (/^Shot with/i.test(clean) || /camera|sensor|iso|f\//i.test(clean)) {
        titleFa = 'تنظیمات دوربین و رندر'
        titleEn = 'Camera & Tech Specs'
        customizable = false
        hintFa = 'پیشنهاد برای حفظ کیفیت و زاویه ثابت بماند.'
        hintEn = 'Recommended to keep for style consistency.'
      } else if (/^Lighting:/i.test(clean) || /lighting|shadows/i.test(clean)) {
        titleFa = 'نورپردازی و فضا'
        titleEn = 'Lighting & Atmosphere'
        customizable = true
        hintFa = 'تغییر تن رنگی و نور صحنه.'
        hintEn = 'Customize tone and scene illumination.'
      } else if (/^Environment:/i.test(clean) || /background|room|studio/i.test(clean)) {
        titleFa = 'محیط و پس‌زمینه'
        titleEn = 'Environment & Scene'
        customizable = true
        hintFa = 'مکان و دکور صحنه را ادیت کنید.'
        hintEn = 'Edit backdrop or scene environment.'
      } else if (idx === 0) {
        titleFa = 'سوژه اصلی و کاراکتر'
        titleEn = 'Main Subject & Target'
        customizable = true
        hintFa = 'سوژه، محصول یا فرد اصلی پرامپت.'
        hintEn = 'Main subject, product, or character.'
      }

      sections.push({
        id: `sec-${idx}`,
        titleFa,
        titleEn,
        text: clean.replace(/^[A-Za-z\s]+:\s*/, '').trim() || clean,
        isCustomizable: customizable,
        hintFa,
        hintEn
      })
    })
  } else {
    // تقسیم‌بندی بر اساس جملات و کاما
    const chunks = main.split(/,\s*(?![^()]*\))/).map(s => s.trim()).filter(Boolean)
    let subjectParts: string[] = []
    let lightingParts: string[] = []
    let sceneParts: string[] = []
    let cameraParts: string[] = []

    chunks.forEach((chunk) => {
      if (/(?:lighting|volumetric|neon|shadow|glow|dramatic|moody|soft light)/i.test(chunk)) {
        lightingParts.push(chunk)
      } else if (/(?:photorealistic|8k|film still|35mm|close-up|depth of field|bokeh|detailed|shot on)/i.test(chunk)) {
        cameraParts.push(chunk)
      } else if (/(?:background|projection|studio|table|countertop|floor|room|kitchen|outdoor|indoor)/i.test(chunk)) {
        sceneParts.push(chunk)
      } else {
        subjectParts.push(chunk)
      }
    })

    if (subjectParts.length > 0) {
      sections.push({
        id: 'sec-subject',
        titleFa: 'سوژه اصلی و کاراکتر',
        titleEn: 'Main Subject & Features',
        text: subjectParts.join(', '),
        isCustomizable: true,
        hintFa: 'نام محصول، مشخصات چهره یا ویژگی‌های سوژه را مستقیم تغییر دهید.',
        hintEn: 'Customize subject, product name, or main model attributes.'
      })
    }

    if (sceneParts.length > 0) {
      sections.push({
        id: 'sec-scene',
        titleFa: 'محیط و المان‌های پس‌زمینه',
        titleEn: 'Environment & Background',
        text: sceneParts.join(', '),
        isCustomizable: true,
        hintFa: 'فضای بک‌گراند، دکور و افکت‌های جانبی.',
        hintEn: 'Scene surroundings, backdrop, and props.'
      })
    }

    if (lightingParts.length > 0) {
      sections.push({
        id: 'sec-lighting',
        titleFa: 'نورپردازی و اتمسفر',
        titleEn: 'Lighting & Atmosphere',
        text: lightingParts.join(', '),
        isCustomizable: true,
        hintFa: 'تن رنگی، زاویه نور و کنتراست تصویر.',
        hintEn: 'Color tone, light intensity, and contrast.'
      })
    }

    if (cameraParts.length > 0) {
      sections.push({
        id: 'sec-camera',
        titleFa: 'تنظیمات فنی و کیفیت رندر',
        titleEn: 'Camera & Quality Specs',
        text: cameraParts.join(', '),
        isCustomizable: false,
        hintFa: 'پارامترهای کیفیتی دوربین (پیشنهاد: دست نخورد).',
        hintEn: 'Technical camera and resolution parameters.'
      })
    }
  }

  return { sections, negative, ar }
}

export default function PromptReveal({
  slug,
  copyLabel,
  copiedLabel,
  hint,
  locale = 'fa',
}: {
  slug: string
  copyLabel: string
  copiedLabel: string
  hint: string
  locale?: 'fa' | 'en'
}) {
  const [text, setText] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [viewMode, setViewMode] = useState<'anatomy' | 'raw'>('raw')
  const [editableSections, setEditableSections] = useState<Section[]>([])
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isEn = locale === 'en'

  const loadPrompt = async () => {
    if (text) return text
    if (loading) return null
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/prompt-content?slug=' + encodeURIComponent(slug))
      if (!res.ok) throw new Error(`Could not load prompt (${res.status})`)
      const data: unknown = await res.json()
      if (!data || typeof data !== 'object' || !('prompt' in data) || typeof data.prompt !== 'string' || !data.prompt.trim()) {
        throw new Error('Prompt content was empty or invalid')
      }
      setText(data.prompt)
      return data.prompt
    } catch (loadError) {
      console.error('[Prompt] Failed to load prompt content:', loadError)
      setError(isEn ? 'Could not load the prompt. Please try again.' : 'دریافت پرامپت انجام نشد؛ دوباره تلاش کنید.')
      return null
    } finally {
      setLoading(false)
    }
  }

  const handleCopyPrompt = async () => {
    const promptText = text ?? await loadPrompt()
    if (!promptText) return

    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable')
      await navigator.clipboard.writeText(promptText)
    } catch (clipboardError) {
      const textarea = document.createElement('textarea')
      textarea.value = promptText
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const copiedSuccessfully = document.execCommand('copy')
      document.body.removeChild(textarea)
      if (!copiedSuccessfully) {
        console.error('[Prompt] Failed to copy prompt:', clipboardError)
        setError(isEn ? 'Copy failed. Select and copy the prompt text.' : 'کپی انجام نشد؛ متن را انتخاب و کپی کنید.')
        return
      }
    }

    setError('')
    setCopied(true)
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
    copiedTimer.current = setTimeout(() => setCopied(false), 2000)
  }

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current)
  }, [])

  const parsed = useMemo(() => {
    return text ? parseSmartAnatomy(text) : null
  }, [text])

  useEffect(() => {
    if (parsed?.sections) {
      setEditableSections(parsed.sections)
    }
  }, [parsed])

  const handleSectionTextChange = (id: string, newText: string) => {
    setEditableSections(prev =>
      prev.map(sec => (sec.id === id ? { ...sec, text: newText } : sec))
    )
  }

  const currentMergedPrompt = useMemo(() => {
    if (viewMode === 'raw' && text) {
      return text.replace(/(?:Negative prompt:|Negative:)\s*[\s\S]*$/i, '').trim()
    }
    return editableSections.map(s => s.text).filter(Boolean).join(', ')
  }, [editableSections, viewMode, text])

  return (
    <>
      <div className="mt-6 rounded-2xl border border-line bg-[#110e0b] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-[var(--bronze-text)]">
              {isEn ? 'Prompt' : 'پرامپت'}
            </h2>
            {parsed?.ar && (
              <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[11px] text-ink-muted">
                AR {parsed.ar}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleCopyPrompt}
            disabled={loading}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--bronze)] px-5 py-3 text-sm font-bold text-[#15110b] transition-colors hover:brightness-110 disabled:cursor-wait disabled:opacity-70 sm:w-auto"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
              <rect x="8" y="8" width="12" height="13" rx="2" />
              <path d="M16 8V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2" />
            </svg>
            {loading ? (isEn ? 'Loading…' : 'در حال دریافت…') : copied ? copiedLabel : copyLabel}
          </button>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-[#e2a99e]">{error}</p>}

        {text ? (
          <>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex rounded-lg border border-line bg-[#0d0b09] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('anatomy')}
                  className={`rounded-md px-3 py-1.5 transition-colors ${viewMode === 'anatomy' ? 'bg-[var(--bronze)] font-bold text-[#15110b]' : 'text-ink-muted hover:text-ink'}`}
                >
                  {isEn ? 'Anatomy (Editable)' : 'آناتومی (ویرایش‌پذیر)'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('raw')}
                  className={`rounded-md px-3 py-1.5 transition-colors ${viewMode === 'raw' ? 'bg-[var(--bronze)] font-bold text-[#15110b]' : 'text-ink-muted hover:text-ink'}`}
                >
                  {isEn ? 'Raw' : 'متن خام'}
                </button>
              </div>
              <CopyButton
                text={currentMergedPrompt}
                label={isEn ? 'Copy edited text' : 'کپی متن ویرایش‌شده'}
                copiedLabel={isEn ? 'Copied!' : 'کپی شد!'}
              />
            </div>

            {viewMode === 'raw' ? (
              <p dir="ltr" className="mt-4 rounded-xl border border-line bg-[#110e0b] p-4 text-left font-mono text-sm leading-7 text-ink whitespace-pre-wrap">
                {text}
              </p>
            ) : (
              <div className="mt-5 space-y-4">
                {editableSections.map((sec, i) => (
                  <div key={sec.id} className="rounded-xl border border-line bg-[#14110d] p-4 transition-colors focus-within:border-[var(--bronze-soft)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--bronze-text)]">
                        {i + 1}. {isEn ? sec.titleEn : sec.titleFa}
                      </span>
                      <span className="rounded border border-line px-2 py-0.5 text-[10px] text-ink-muted">
                        {sec.isCustomizable ? (isEn ? 'Editable' : 'قابل ویرایش') : (isEn ? 'Recommended' : 'پیشنهادی')}
                      </span>
                    </div>
                    <textarea
                      rows={3}
                      dir="ltr"
                      value={sec.text}
                      onChange={(e) => handleSectionTextChange(sec.id, e.target.value)}
                      className="mt-3 min-h-[75px] w-full rounded-lg border border-line bg-[#0d0b09] p-3 text-left font-mono text-xs leading-6 text-ink transition-colors focus:border-[var(--bronze-soft)]"
                      placeholder={isEn ? 'Type to customize this section...' : 'این بخش را مطابق نیاز خود ویرایش کنید...'}
                    />
                    <p className="mt-2 text-[11px] text-ink-muted">{isEn ? sec.hintEn : sec.hintFa}</p>
                  </div>
                ))}

                {parsed?.negative && (
                  <div className="rounded-xl border border-[#a8473a]/50 bg-[#21110e] p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#e2a99e]">{isEn ? 'Negative Prompt' : 'پرامپت منفی'}</span>
                      <CopyButton text={parsed.negative} label={isEn ? 'Copy' : 'کپی'} copiedLabel={isEn ? 'Copied' : 'کپی شد'} />
                    </div>
                    <p dir="ltr" className="mt-2 text-left font-mono text-xs leading-6 text-ink">{parsed.negative}</p>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="mt-4 text-sm leading-7 text-ink-muted">{hint}</p>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[#0d0b09] p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] md:hidden">
        <button
          type="button"
          onClick={handleCopyPrompt}
          disabled={loading}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--bronze)] px-5 py-3 text-sm font-bold text-[#15110b] disabled:opacity-70"
        >
          {loading ? (isEn ? 'Loading…' : 'در حال دریافت…') : copied ? copiedLabel : copyLabel}
        </button>
      </div>
    </>
  )
}





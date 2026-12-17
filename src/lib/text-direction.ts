export type TextDirection = 'ltr' | 'rtl'

export function getTextDirection(text: string, fallback: TextDirection = 'rtl'): TextDirection {
  const rtlCount = text.match(/\p{Script=Arabic}/gu)?.length ?? 0
  const ltrCount = text.match(/\p{Script=Latin}/gu)?.length ?? 0

  if (rtlCount === ltrCount) return fallback
  return rtlCount > ltrCount ? 'rtl' : 'ltr'
}

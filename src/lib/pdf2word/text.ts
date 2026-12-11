const ARABIC_LETTERS = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g
const LATIN_LETTERS = /[A-Za-z]/g

export function countArabic(text: string): number {
  return text.match(ARABIC_LETTERS)?.length ?? 0
}

export function countLatin(text: string): number {
  return text.match(LATIN_LETTERS)?.length ?? 0
}

export type ScriptClass = 'arabic' | 'latin' | 'neutral'

export function classifyScript(text: string): ScriptClass {
  if (countArabic(text) > 0) return 'arabic'
  if (countLatin(text) > 0) return 'latin'
  return 'neutral'
}

export function normalizePersian(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u0640/g, '')
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
}

export function toLatinDigits(text: string): string {
  return text
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
}

export function looksReversed(text: string): boolean {
  const normalized = ` ${text.replace(/\s+/g, ' ')} `
  const count = (words: string[]) => words.reduce((total, word) => total + normalized.split(word).length - 1, 0)
  const normalMatches = count([' است ', ' این ', ' که ', ' از ', ' را ', ' با ', ' به ', ' در '])
  const reversedMatches = count([' تسا ', ' نیا ', ' هک ', ' زا ', ' ار ', ' اب ', ' هب ', ' رد '])
  return reversedMatches >= 3 && reversedMatches > normalMatches * 1.5
}

import {
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'

const PERSIAN_FONT = 'Tahoma'
const LATIN_FONT = 'Calibri'
const ARABIC_SCRIPT = '\\u0600-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF'
const INLINE_SEGMENTS = new RegExp(`([${ARABIC_SCRIPT}\\u200c]+)|([^${ARABIC_SCRIPT}\\u200c]+)`, 'g')
const HEADING = /^(#{1,6})\s+(.*)$/
const LIST = /^(\s*)([-+*]|\d+[.)])\s+(.*)$/

interface InlinePart {
  text: string
  bold: boolean
  italic: boolean
}

function isRightToLeft(text: string): boolean {
  const arabicCount = text.match(new RegExp(`[${ARABIC_SCRIPT}]`, 'g'))?.length ?? 0
  const latinCount = text.match(/[A-Za-z]/g)?.length ?? 0
  return arabicCount >= latinCount && arabicCount > 0
}

function parseInline(text: string): InlinePart[] {
  const parts: InlinePart[] = []
  let buffer = ''
  let bold = false
  let italic = false

  const flush = () => {
    if (buffer) {
      parts.push({ text: buffer, bold, italic })
      buffer = ''
    }
  }

  for (let index = 0; index < text.length; index++) {
    const character = text[index]
    if (character === '\\' && index + 1 < text.length) {
      buffer += text[++index]
    } else if (character === '*') {
      flush()
      if (text[index + 1] === '*') {
        bold = !bold
        index++
      } else {
        italic = !italic
      }
    } else {
      buffer += character
    }
  }

  flush()
  return parts
}

function makeRuns(parts: InlinePart[], forceBold = false): TextRun[] {
  const runs: TextRun[] = []
  for (const part of parts) {
    for (const match of part.text.matchAll(INLINE_SEGMENTS)) {
      const text = match[0]
      const isArabic = Boolean(match[1])
      const isLatin = /[A-Za-z]/.test(text)
      const bold = forceBold || part.bold
      runs.push(new TextRun({
        text,
        bold,
        boldComplexScript: bold,
        italics: part.italic,
        italicsComplexScript: part.italic,
        rightToLeft: isArabic || (!isLatin && isRightToLeft(text)),
      }))
    }
  }
  return runs
}

function splitTableRow(line: string): string[] {
  const cells: string[] = []
  let buffer = ''
  const contents = line.trim().replace(/^\|/, '').replace(/\|$/, '')

  for (let index = 0; index < contents.length; index++) {
    if (contents[index] === '\\' && contents[index + 1] === '|') {
      buffer += '\\|'
      index++
    } else if (contents[index] === '|') {
      cells.push(buffer.trim())
      buffer = ''
    } else {
      buffer += contents[index]
    }
  }

  cells.push(buffer.trim())
  return cells.map((cell) => cell.replace(/\\\|/g, '|'))
}

const HEADING_LEVELS = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]

function numberingLevels(format: (typeof LevelFormat)[keyof typeof LevelFormat], marker: (level: number) => string) {
  return [0, 1, 2].map((level) => ({
    level,
    format,
    text: marker(level),
    style: { paragraph: { indent: { left: 720 + level * 360, hanging: 360 } } },
  }))
}

export async function markdownToDocxBlob(markdown: string): Promise<Blob> {
  const lines = markdown.replace(/\r/g, '').split('\n')
  const children: Array<Paragraph | Table> = []
  let numberingInstance = 0
  let previousList: 'none' | 'bullet' | 'number' = 'none'
  let index = 0

  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index++
      continue
    }

    const heading = line.match(HEADING)
    if (heading) {
      const text = heading[2].trim()
      const rtl = isRightToLeft(text)
      children.push(new Paragraph({
        heading: HEADING_LEVELS[heading[1].length - 1],
        bidirectional: rtl,
        children: makeRuns(parseInline(text)),
      }))
      previousList = 'none'
      index++
      continue
    }

    if (line.trim().startsWith('|')) {
      const rows: string[][] = []
      while (index < lines.length && lines[index].trim().startsWith('|')) {
        const cells = splitTableRow(lines[index])
        if (!cells.every((cell) => /^:?-{3,}:?$/.test(cell))) rows.push(cells)
        index++
      }

      if (rows.length) {
        const columnCount = Math.max(...rows.map((row) => row.length))
        const tableRtl = isRightToLeft(rows.flat().join(' '))
        children.push(new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: tableRtl,
          rows: rows.map((row, rowIndex) => new TableRow({
            tableHeader: rowIndex === 0,
            children: Array.from({ length: columnCount }, (_, columnIndex) => {
              const text = row[columnIndex] ?? ''
              const rtl = isRightToLeft(text) || (!text && tableRtl)
              return new TableCell({
                width: { size: Math.floor(100 / columnCount), type: WidthType.PERCENTAGE },
                margins: { top: 60, bottom: 60, left: 100, right: 100 },
                children: [new Paragraph({
                  bidirectional: rtl,
                  children: makeRuns(parseInline(text), rowIndex === 0),
                })],
              })
            }),
          })),
        }))
        children.push(new Paragraph({ children: [] }))
      }

      previousList = 'none'
      continue
    }

    const listItem = line.match(LIST)
    if (listItem) {
      const ordered = /\d/.test(listItem[2])
      const level = Math.min(2, Math.floor(listItem[1].length / 2))
      const kind = ordered ? 'number' : 'bullet'
      if (ordered && previousList !== 'number') numberingInstance++
      const text = listItem[3]
      children.push(new Paragraph({
        bidirectional: isRightToLeft(text),
        numbering: ordered
          ? { reference: 'numbers', level, instance: numberingInstance }
          : { reference: 'bullets', level },
        spacing: { after: 60 },
        children: makeRuns(parseInline(text)),
      }))
      previousList = kind
      index++
      continue
    }

    const paragraphLines: string[] = []
    while (
      index < lines.length
      && lines[index].trim()
      && !HEADING.test(lines[index])
      && !LIST.test(lines[index])
      && !lines[index].trim().startsWith('|')
    ) {
      paragraphLines.push(lines[index].trim())
      index++
    }
    const text = paragraphLines.join(' ')
    children.push(new Paragraph({
      bidirectional: isRightToLeft(text),
      spacing: { after: 140, line: 320 },
      children: makeRuns(parseInline(text)),
    }))
    previousList = 'none'
  }

  const headingStyle = (id: string, name: string, size: number) => ({
    id,
    name,
    basedOn: 'Normal',
    next: 'Normal',
    quickFormat: true,
    run: { bold: true, boldComplexScript: true, size, sizeComplexScript: size },
    paragraph: { spacing: { before: 320, after: 160 } },
  })

  const document = new Document({
    creator: 'PromptFa',
    styles: {
      default: {
        document: {
          run: {
            font: { ascii: LATIN_FONT, hAnsi: LATIN_FONT, cs: PERSIAN_FONT },
            size: 24,
            sizeComplexScript: 24,
          },
        },
      },
      paragraphStyles: [
        headingStyle('Heading1', 'Heading 1', 36),
        headingStyle('Heading2', 'Heading 2', 30),
        headingStyle('Heading3', 'Heading 3', 26),
        headingStyle('Heading4', 'Heading 4', 24),
      ],
    },
    numbering: {
      config: [
        { reference: 'bullets', levels: numberingLevels(LevelFormat.BULLET, (level) => ['•', '◦', '▪'][level]) },
        { reference: 'numbers', levels: numberingLevels(LevelFormat.DECIMAL, (level) => `%${level + 1}.`) },
      ],
    },
    sections: [{
      properties: { page: { margin: { top: 1440, bottom: 1440, left: 1300, right: 1300 } } },
      children,
    }],
  })

  return Packer.toBlob(document)
}

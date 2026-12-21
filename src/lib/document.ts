import { formatJson, jsonForXml, jsonPreview } from './json'
import { hasXmlError, jsonToXml, serializeXml, xmlElementToJson } from './xml'
import { xmlPreview } from './tree'

export type Format = 'json' | 'xml'

export type TreeNode = {
  start: number
  focusEnd: number
  end: number
  id: string
  label: string
  path: string
  type: string
  value?: string
  copyValue?: string
  children?: TreeNode[]
  omittedChildren?: number
}

export type TreeBuildResult = {
  warning?: string
  tree?: TreeNode
  totalNodes: number
  truncated: boolean
}

export type ParseResult = {
  source?: string
  ok: boolean
  format: Format
  value?: unknown
  error?: string
  line?: number
  column?: number
}

export const jsonSample = `{
  "project": "Structura",
  "ready": true,
  "formats": ["JSON", "XML"],
  "meta": {
    "version": 1,
    "private": true
  }
}`

export const xmlSample = `<?xml version="1.0" encoding="UTF-8"?>
<project name="Structura">
  <ready>true</ready>
  <formats>
    <format>JSON</format>
    <format>XML</format>
  </formats>
  <meta version="1" private="true" />
</project>`

export function detectFormat(text: string): Format {
  return text.trimStart().startsWith('<') ? 'xml' : 'json'
}

export function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export function decodeBase64(text: string): string {
  const compact = text.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!compact) return ''
  if (/[^A-Za-z0-9+/=]/.test(compact) || compact.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) {
    throw new Error('内容不是有效的 Base64')
  }
  const padded = compact.padEnd(Math.ceil(compact.length / 4) * 4, '=')
  try {
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    if (error instanceof DOMException) throw new Error('内容不是有效的 Base64')
    throw new Error('Base64 解码结果不是有效的 UTF-8 文本')
  }
}

function jsonErrorPosition(text: string, message: string) {
  const match = message.match(/position\s+(\d+)/i)
  if (!match) return {}
  const position = Number(match[1])
  const before = text.slice(0, position)
  const lines = before.split('\n')
  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

export function stripJsonComments(text: string): string {
  if (!text.includes('//') && !text.includes('/*')) return text
  let result = ''
  let inString = false
  let inLineComment = false
  let inBlockComment = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    const next = text[index + 1]

    if (inLineComment) {
      if (character === '\n' || character === '\r') {
        inLineComment = false
        result += character
      } else result += ' '
      continue
    }

    if (inBlockComment) {
      if (character === '*' && next === '/') {
        result += '  '
        index += 1
        inBlockComment = false
      } else result += character === '\n' || character === '\r' ? character : ' '
      continue
    }

    if (inString) {
      result += character
      if (character === '\\' && next !== undefined) {
        result += next
        index += 1
      } else if (character === '"') inString = false
      continue
    }

    if (character === '"') {
      inString = true
      result += character
    } else if (character === '/' && next === '/') {
      inLineComment = true
      result += '  '
      index += 1
    } else if (character === '/' && next === '*') {
      inBlockComment = true
      result += '  '
      index += 1
    } else result += character
  }

  if (inBlockComment) throw new Error('JSON 块注释缺少结束符 */')
  return result
}

export function parseDocument(text: string, forcedFormat?: Format): ParseResult {
  const format = forcedFormat ?? detectFormat(text)
  if (!text.trim()) return { ok: false, format, error: '请输入 JSON 或 XML 内容' }

  if (format === 'json') {
    try {
      return { ok: true, format, source: text, value: JSON.parse(stripJsonComments(text)) }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'JSON 解析失败'
      return { ok: false, format, error: message, ...jsonErrorPosition(text, message) }
    }
  }

  const document = new DOMParser().parseFromString(text, 'application/xml')
  const parserError = hasXmlError(document)
  if (parserError) {
    const message = parserError.textContent?.replace(/\s+/g, ' ').trim() || 'XML 解析失败'
    const lineMatch = message.match(/line\s+(\d+)/i)
    const columnMatch = message.match(/column\s+(\d+)/i)
    return {
      ok: false,
      format,
      error: message,
      line: lineMatch ? Number(lineMatch[1]) : undefined,
      column: columnMatch ? Number(columnMatch[1]) : undefined,
    }
  }
  return { ok: true, format, source: text, value: document }
}

export function formatDocument(text: string, format: Format, compact = false): string {
  const parsed = parseDocument(text, format)
  if (!parsed.ok) throw new Error(parsed.error)
  if (format === 'json') return formatJson(text, compact)
  const body = serializeXml(parsed.value as XMLDocument, compact)
  const declaration = text.match(/^\s*(<\?xml\s+[^?]*\?>)/i)?.[1]
  return declaration ? `${declaration}${compact ? '' : '\n'}${body}` : body
}

export function unescapeText(text: string): string {
  if (!text.trim()) throw new Error('请输入需要去转义的内容')

  try {
    const parsed = JSON.parse(text)
    if (typeof parsed === 'string') return parsed
    throw new Error('当前内容已经是有效 JSON，无需去转义')
  } catch (error) {
    if (error instanceof Error && error.message === '当前内容已经是有效 JSON，无需去转义') throw error
  }

  const backslashDecoded = text.replace(
    /\\(?:u[\da-fA-F]{4}|x[\da-fA-F]{2}|["'\\/bfnrt])/g,
    (sequence) => {
      if (sequence[1] === 'u') return String.fromCharCode(Number.parseInt(sequence.slice(2), 16))
      if (sequence[1] === 'x') return String.fromCharCode(Number.parseInt(sequence.slice(2), 16))
      const escapes: Record<string, string> = {
        '"': '"', "'": "'", '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t',
      }
      return escapes[sequence[1]] ?? sequence
    },
  )
  const entityDecoded = backslashDecoded.replace(
    /&(lt|gt|amp|quot|apos|#\d+|#x[\da-fA-F]+);/g,
    (entity, name: string) => {
      const named: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
      if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
      if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10))
      return named[name] ?? entity
    },
  )

  if (entityDecoded === text) throw new Error('未检测到可去除的转义字符')
  return entityDecoded
}

export function toTreeLimited(parsed: ParseResult, maxNodes = 20_000): TreeBuildResult {
  if (!parsed.ok || !parsed.source) return { totalNodes: 0, truncated: false }
  const limit = Math.max(1, maxNodes)
  return parsed.format === 'json'
    ? jsonPreview(parsed.source, limit)
    : xmlPreview(parsed.value as XMLDocument, parsed.source, limit)
}

export function convertDocument(text: string, format: Format): { text: string; format: Format } {
  const parsed = parseDocument(text, format)
  if (!parsed.ok) throw new Error(parsed.error)
  if (format === 'json') return { format: 'xml', text: jsonToXml(jsonForXml(text)) }
  const doc = parsed.value as XMLDocument
  if (doc.doctype || [...doc.childNodes].some(node => node !== doc.documentElement)) {
    throw new Error('JSON 无法保留 XML 文档声明以外的外层节点，已保留原文')
  }
  const root = doc.documentElement
  return { format: 'json', text: JSON.stringify({ [root.tagName]: xmlElementToJson(root) }, null, 2) }
}

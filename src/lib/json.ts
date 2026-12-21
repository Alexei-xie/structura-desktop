import { parseTree, visit, type Node as JsonNode } from 'jsonc-parser'
import type { TreeBuildResult, TreeNode } from './document'

// Input is validated before formatting. Copy the original tokens, including
// numeric spelling, duplicate keys, escaped strings and comments.
export function formatJson(text: string, compact: boolean) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  let previous = ''
  let depth = 0
  let result = ''
  const token = (offset: number, length: number) => {
    const raw = text.slice(offset, offset + length)
    const kind = raw[0] === '/' ? raw.slice(0, 2) : raw[0]
    const closing = kind === '}' || kind === ']'
    const afterOpen = previous === '{' || previous === '['
    if (closing) depth--
    if (previous === '//' || (!compact && (
      (closing && !afterOpen) || (afterOpen && !closing) || previous === ','
    ))) {
      result += newline + (compact ? '' : '  '.repeat(depth))
    } else if (!compact && previous && (previous === ':' ||
      previous === '/*' || kind === '//' || kind === '/*')) {
      result += ' '
    }
    result += raw
    if (kind === '{' || kind === '[') {
      if (++depth > 512 && !compact) throw new Error('嵌套超过 512 层，无法安全缩进')
    }
    previous = kind
  }
  const value = (_value: unknown, offset: number, length: number) => token(offset, length)
  visit(text, {
    onArrayBegin: token, onArrayEnd: token, onObjectBegin: token, onObjectEnd: token,
    onComment: token, onSeparator: value, onObjectProperty: value, onLiteralValue: value,
    onError() { throw new Error('无法安全地格式化当前 JSON') },
  })
  return result
}

// XML values are textual. Never round a number through JS Number on the way.
export function jsonForXml(text: string): unknown {
  const read = (node: JsonNode): unknown => {
    if (node.type === 'array') return (node.children ?? []).map(read)
    if (node.type === 'object') {
      const record: Record<string, unknown> = Object.create(null)
      for (const property of node.children ?? []) {
        const [key, child] = property.children!
        if (key.value in record) throw new Error('存在重复属性，无法无损转换：' + key.value)
        record[key.value] = read(child)
      }
      return record
    }
    return node.type === 'number' ? text.slice(node.offset, node.offset + node.length) : node.value
  }
  const root = parseTree(text)
  if (!root) throw new Error('无法读取 JSON')
  return read(root)
}

type Frame = {
  node?: TreeNode
  array: boolean
  count: number
  key?: { label: string; offset: number; length: number }
  keys?: Set<string>
}

// Keep only the preview. In particular a million-element array does not
// allocate a million source spans or construct paths for the omitted rows.
export function jsonPreview(text: string, limit: number): TreeBuildResult {
  const frames: Frame[] = []
  let tree: TreeNode | undefined
  let totalNodes = 0
  let truncated = false
  let warning: string | undefined
  function add(type: string, offset: number, length: number, value?: unknown) {
    const parent = frames[frames.length - 1]
    const index = parent ? parent.count++ : 0
    if (totalNodes >= limit || frames.length >= 256 || (parent && !parent.node)) {
      truncated = true
      return
    }
    const key = parent?.key
    const label = !parent ? 'root' : key?.label ?? String(index)
    const path = !parent ? '$' : parent.node!.path + (parent.array ? '[' + index + ']' :
      /^[$A-Z_][0-9A-Z_$]*$/i.test(label) ? '.' + label : '[' + JSON.stringify(label) + ']')
    const start = key?.offset ?? offset
    const node: TreeNode = { id: String(start), label, path, type, start, end: offset + length, focusEnd: start + (key?.length ?? length) }
    if (value !== undefined) {
      node.value = text.slice(offset, offset + length)
      node.copyValue = typeof value === 'string' ? value : node.value
    }
    if (parent) (parent.node!.children ??= []).push(node)
    else tree = node
    totalNodes++
    return node
  }
  function finish(offset: number, length: number) {
    const { node, count } = frames.pop()!
    if (!node) return
    node.end = offset + length
    node.type += ' · ' + count
    const omitted = count - (node.children?.length ?? 0)
    if (omitted) node.omittedChildren = omitted
  }
  visit(text, {
    onObjectBegin(offset, length) {
      frames.push({ node: add('object', offset, length), array: false, count: 0 })
    },
    onObjectProperty(label, offset, length, line, column) {
      const frame = frames[frames.length - 1]
      if (!frame.node || totalNodes >= limit) return
      const keys = frame.keys ??= new Set()
      if (keys.has(label)) warning ??= `第 ${line + 1} 行第 ${column + 1} 列有重复属性：${label}`
      keys.add(label)
      frame.key = { label, offset, length }
    },
    onArrayBegin(offset, length) {
      frames.push({ node: add('array', offset, length), array: true, count: 0 })
    },
    onObjectEnd: finish,
    onArrayEnd: finish,
    onLiteralValue(value, offset, length) {
      add(value === null ? 'null' : typeof value, offset, length, value)
    },
  })
  return { tree, totalNodes, truncated, warning }
}

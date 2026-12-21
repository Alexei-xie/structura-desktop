import type { TreeBuildResult, TreeNode } from './document'

// The DOM provides values and namespace-aware names, but no source offsets.
// Walk the validated markup once, matching start tags to DOM elements in order.
export function xmlPreview(document: XMLDocument, source: string, maxNodes: number): TreeBuildResult {
  const tags = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^>"'\[]|"[^"]*"|'[^']*'|\[[\s\S]*?\])*>|<\/?([^\s/>]+)(?:[^>"']|"[^"]*"|'[^']*')*>/g
  function nextTag() {
    let token
    while ((token = tags.exec(source))) {
      if (token[1]) return token
    }
    return undefined
  }
  let totalNodes = 0
  let truncated = false
  function build(element: Element, path: string, depth: number): TreeNode {
    const token = nextTag()
    const start = token?.index ?? 0
    const name = element.tagName
    const children: TreeNode[] = []
    const node: TreeNode = { id: path, label: name, path, type: 'element', start,
      focusEnd: start + 1 + name.length, end: source.length }
    totalNodes++
    const attrs = /([^\s=]+)\s*=\s*(?:"[^"]*"|'[^']*')/g
    for (const attribute of element.attributes) {
      if (totalNodes >= maxNodes) { truncated = true; break }
      const match = attrs.exec(token?.[0] ?? '')
      const attributePath = path + '/@' + attribute.name
      const offset = start + (match?.index ?? 0)
      children.push({ id: attributePath, label: '@' + attribute.name, path: attributePath,
        type: 'attribute', value: attribute.value, copyValue: attribute.value, start: offset,
        end: offset + (match?.[0].length ?? 0), focusEnd: offset + attribute.name.length })
      totalNodes++
    }
    if (!element.children.length) {
      const value = element.textContent
      if (value) node.value = node.copyValue = value
    } else if (totalNodes >= maxNodes || depth >= 255) {
      truncated = true
    } else {
      const totals = new Map<string, number>()
      const seen = new Map<string, number>()
      for (const { tagName } of element.children) totals.set(tagName, (totals.get(tagName) ?? 0) + 1)
      let textIndex = 0
      let previousEnd = tags.lastIndex
      for (const child of element.childNodes) {
        if (truncated) break
        if (child.nodeType === Node.ELEMENT_NODE) {
          if (totalNodes >= maxNodes) { truncated = true; break }
          const name = (child as Element).tagName
          const index = (seen.get(name) ?? 0) + 1
          seen.set(name, index)
          const suffix = (totals.get(name) ?? 0) > 1 ? '[' + index + ']' : ''
          children.push(build(child as Element, path + '/' + name + suffix, depth + 1))
          previousEnd = tags.lastIndex
        } else if (child.nodeType === Node.COMMENT_NODE || child.nodeType === Node.PROCESSING_INSTRUCTION_NODE) {
          const terminator = child.nodeType === Node.COMMENT_NODE ? '-->' : '?>'
          previousEnd = source.indexOf(terminator, previousEnd) + terminator.length
        } else if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
          const cdata = child.nodeType === Node.CDATA_SECTION_NODE
          const from = previousEnd + (cdata ? '<![CDATA['.length : 0)
          const end = source.indexOf(cdata ? ']]>' : '<', from)
          previousEnd = end + (cdata ? 3 : 0)
          textIndex++
          const value = child.nodeValue ?? ''
          if (!value.trim()) continue
          if (totalNodes >= maxNodes) { truncated = true; break }
          const textPath = path + '/text()[' + textIndex + ']'
          children.push({ id: textPath, path: textPath, label: '#text', type: 'text', value,
            copyValue: value, start: from, focusEnd: end, end })
          totalNodes++
        }
      }
    }
    if (!truncated) {
      if (!token?.[0].endsWith('/>')) nextTag()
      node.end = tags.lastIndex || source.length
    }
    if (children.length) {
      node.children = children
      node.type += ' · ' + children.length
    }
    return node
  }
  const root = document.documentElement
  const tree = build(root, '/' + root.tagName, 0)
  return { tree, totalNodes, truncated }
}

export function nodeAtOffset(tree: TreeNode, offset: number): TreeNode {
  let node = tree
  while (node.children?.length) {
    const children = node.children
    let low = 0
    let high = children.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (children[middle].start <= offset) low = middle + 1
      else high = middle
    }
    const candidate = children[low - 1]
    if (!candidate || offset >= candidate.end) break
    node = candidate
  }
  return node
}

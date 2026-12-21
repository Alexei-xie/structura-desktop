function escapeXml(value: string, attribute = false) {
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\r/g, '&#13;')
  return attribute ? escaped.replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;') : escaped
}

export function serializeXml(document: XMLDocument, compact: boolean) {
  if (document.doctype) throw new Error('无法安全格式化含 DOCTYPE 的文档，已保留原文')
  const render = (node: Node, depth: number, preserve = false): string => {
    if (node.nodeType === Node.TEXT_NODE) return escapeXml(node.nodeValue ?? '')
    if (node.nodeType !== Node.ELEMENT_NODE) return new XMLSerializer().serializeToString(node)
    const element = node as Element
    const space = element.getAttribute('xml:space')
    if (space === 'preserve' || space === 'default') preserve = space === 'preserve'
    const attributes = [...element.attributes]
      .map(attr => ` ${attr.name}="${escapeXml(attr.value, true)}"`).join('')
    const children = [...element.childNodes]
    const tag = element.tagName + attributes
    if (!children.length) return '<' + tag + ' />'
    // Keep mixed content, inline separators, and whitespace-only leaf values.
    const inline = preserve || !element.children.length || children.some(child =>
      child.nodeType === Node.CDATA_SECTION_NODE || (child.nodeType === Node.TEXT_NODE &&
        (!!child.nodeValue?.trim() || !/[\r\n]/.test(child.nodeValue ?? ''))))
    const body = (inline ? children : children.filter(child => child.nodeType !== Node.TEXT_NODE))
      .map(child => render(child, depth + 1, preserve))
    const indent = '  '.repeat(depth)
    const sep = '\n' + indent + '  '
    const content = compact || inline ? body.join('') : sep + body.join(sep) + '\n' + indent
    return `<${tag}>${content}</${element.tagName}>`
  }
  return [...document.childNodes].map(node => render(node, 0)).join(compact ? '' : '\n')
}

type Data = Record<string, unknown>
const isObject = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value)

function checkName(name: string, doc: XMLDocument) {
  // Never interpolate markup from a JSON key. The final parse also checks namespaces.
  if (!name || /[\s<>"'&=\/?!]/u.test(name)) throw new Error('无效的 XML 名称：' + name)
  try { doc.createElement(name) }
  catch { throw new Error('无效的 XML 名称：' + name) }
}

function scalar(value: unknown, attribute = false): string {
  if (value !== null && typeof value === 'object') throw new Error('XML 属性和文本只能是标量')
  return escapeXml(value === null ? '' : String(value), attribute)
}

export function jsonToXml(value: unknown) {
  const validationDoc = document.implementation.createDocument(null, '')
  const names = new Set<string>()
  const validate = (name: string) => {
    if (!names.has(name)) checkName(name, validationDoc)
    names.add(name)
  }
  const render = (name: string, item: unknown): string => {
    validate(name)
    if (Array.isArray(item)) {
      return item.length ? item.map(entry => render(name, Array.isArray(entry) ? { item: entry } : entry)).join('') : '<' + name + ' />'
    }
    if (!isObject(item)) return `<${name}>${scalar(item)}</${name}>`
    let attributes = ''
    const children: [string, unknown][] = []
    for (const [key, child] of Object.entries(item)) {
      if (key.startsWith('@')) {
        validate(key.slice(1))
        attributes += ` ${key.slice(1)}="${scalar(child, true)}"`
      } else if (key !== '#text' && key !== '#content') children.push([key, child])
    }
    let body = ''
    if ('#content' in item) {
      const content = item['#content']
      if (!Array.isArray(content) || children.length || '#text' in item) throw new Error('#content 必须是独立的有序内容数组')
      body = content.map(part => {
        if (!isObject(part)) return scalar(part)
        const entries = Object.entries(part)
        if (entries.length !== 1) throw new Error('#content 每项只能包含一个元素')
        return render(...entries[0])
      }).join('')
    } else {
      if ('#text' in item) body += scalar(item['#text'])
      body += children.map(([childName, child]) => render(childName, child)).join('')
    }
    return body ? `<${name}${attributes}>${body}</${name}>` : `<${name}${attributes} />`
  }
  const entries = isObject(value) ? Object.entries(value) : []
  const single = entries.length === 1 && !/^[@#]/.test(entries[0][0])
  const [name, data] = single ? entries[0] : ['root', value]
  const body = render(name, Array.isArray(data) ? (data.length ? { item: data } : {}) : data)
  const doc = new DOMParser().parseFromString(body, 'application/xml')
  if (hasXmlError(doc)) throw new Error('转换结果不是有效 XML，请检查名称、命名空间或控制字符')
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + serializeXml(doc, false)
}

export function hasXmlError(doc: XMLDocument) {
  return [...doc.getElementsByTagName('parsererror')].find(el =>
    el.namespaceURI === 'http://www.mozilla.org/newlayout/xml/parsererror.xml' ||
    el.namespaceURI === 'http://www.w3.org/1999/xhtml')
}

export function xmlElementToJson(element: Element, preserve = false): unknown {
  const space = element.getAttribute('xml:space')
  if (space === 'preserve' || space === 'default') preserve = space === 'preserve'
  const result: Data = Object.create(null)
  for (const attr of element.attributes) result['@' + attr.name] = attr.value
  const nodes = [...element.childNodes]
  if (nodes.some(node => node.nodeType === Node.COMMENT_NODE || node.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) {
    throw new Error('JSON 无法保留 XML 注释或处理指令，已保留原文')
  }
  if (!element.children.length) {
    const text = element.textContent ?? ''
    if (!element.attributes.length) return text
    if (text) result['#text'] = text
    return result
  }
  // Use ordered entries for mixed text or interleaved repeated names.
  const seen = new Set<string>()
  let last = ''
  const content = !preserve && nodes.every(node => node.nodeType === Node.ELEMENT_NODE ||
    (node.nodeType === Node.TEXT_NODE && !node.nodeValue?.trim() && /[\r\n]/.test(node.nodeValue ?? '')))
    ? [...element.children] : nodes
  const ordered = content.some(node => {
    if (node.nodeType !== Node.ELEMENT_NODE) return true
    const name = (node as Element).tagName
    if (last !== name && seen.has(name)) return true
    seen.add(name)
    last = name
    return false
  })
  if (ordered) {
    result['#content'] = content.map(node => node.nodeType === Node.ELEMENT_NODE
      ? { [(node as Element).tagName]: xmlElementToJson(node as Element, preserve) } : node.nodeValue)
    return result
  }
  for (const child of element.children) {
    const value = xmlElementToJson(child, preserve)
    const existing = result[child.tagName]
    if (existing === undefined) result[child.tagName] = value
    else if (Array.isArray(existing)) existing.push(value)
    else result[child.tagName] = [existing, value]
  }
  return result
}

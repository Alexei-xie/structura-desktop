/// <reference lib="webworker" />

import { parseDocument, toTreeLimited } from '../lib/document'

const context: DedicatedWorkerGlobalScope = self as unknown as DedicatedWorkerGlobalScope

function documentStats(text: string) {
  let lineCount = 1
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) lineCount += 1
  }
  return { lineCount, bytes: new TextEncoder().encode(text).byteLength }
}

context.onmessage = (event: MessageEvent<{ id: number; text: string; maxNodes: number }>) => {
  const { id, text, maxNodes } = event.data
  const parsed = parseDocument(text, 'json')
  const treeResult = toTreeLimited(parsed, maxNodes)
  const { value: _value, source: _source, ...summary } = parsed
  context.postMessage({ id, parsed: summary, ...treeResult, ...documentStats(text) })
}

export {}

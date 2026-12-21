import { useEffect, useMemo, useRef, useState } from 'react'
import { parseDocument, toTreeLimited, type Format, type ParseResult, type TreeNode } from '../lib/document'

const MAX_TREE_NODES = 20_000
export const LARGE_DOCUMENT_LENGTH = 1_000_000

type DocumentAnalysis = {
  parsed: ParseResult
  warning?: string
  tree?: TreeNode
  totalNodes: number
  truncated: boolean
  lineCount: number
  bytes: number
}

function documentStats(text: string) {
  let lineCount = 1
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) lineCount += 1
  }
  return { lineCount, bytes: new TextEncoder().encode(text).byteLength }
}

function analyzeDocument(text: string, format: Format): DocumentAnalysis {
  const parsed = parseDocument(text, format)
  const treeResult = toTreeLimited(parsed, MAX_TREE_NODES)
  const { source: _source, value: _value, ...summary } = parsed
  return { parsed: summary, ...treeResult, ...documentStats(text) }
}

export function useDocumentAnalysis(text: string, format: Format) {
  const [analysis, setAnalysis] = useState<DocumentAnalysis>(() => analyzeDocument(text, format))
  const version = useMemo(() => ({}), [text, format])
  const [completed, setCompleted] = useState(version)
  const requestId = useRef(0)

  useEffect(() => {
    const id = ++requestId.current
    let active = true
    let worker: Worker | undefined

    const timer = window.setTimeout(() => {
      if (format === 'json') {
        worker = new Worker(new URL('../workers/json-analysis.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = (event: MessageEvent<DocumentAnalysis & { id: number }>) => {
          if (!active || event.data.id !== requestId.current) return
          const { id: _id, ...nextAnalysis } = event.data
          setAnalysis(nextAnalysis)
          setCompleted(version)
          worker?.terminate()
        }
        worker.onerror = () => {
          if (!active || id !== requestId.current) return
          setAnalysis({
            parsed: { ok: false, format, error: '后台解析失败，请重新导入文档' },
            tree: undefined,
            totalNodes: 0,
            truncated: false,
            ...documentStats(text),
          })
          setCompleted(version)
        }
        worker.postMessage({ id, text, maxNodes: MAX_TREE_NODES })
        return
      }
      if (!active || id !== requestId.current) return
      setAnalysis(analyzeDocument(text, format))
      setCompleted(version)
    }, text.length >= LARGE_DOCUMENT_LENGTH ? 450 : 160)

    return () => {
      active = false
      window.clearTimeout(timer)
      worker?.terminate()
    }
  }, [format, text, version])

  return { ...analysis, analyzing: version !== completed }
}

import { useRef, useState } from 'react'
import type { Format } from '../lib/document'

const HISTORY_KEY = 'structura.history.v1'
const AUTO_KEY = 'structura.auto-history.v1'
const MAX_ENTRY = 750_000
const MAX_TOTAL = 2_500_000

type Snapshot = { text: string; format: Format; label: string }
type Entry = Snapshot & { id: number }

function readHistory(): Entry[] {
  try {
    const entries = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(entries) ? entries.filter(item => typeof item?.text === 'string' &&
      (item.format === 'json' || item.format === 'xml') && typeof item.id === 'number').slice(0, 12) : []
  } catch { return [] }
}

export function useHistory(announce: (message: string) => void) {
  const [history, setHistory] = useState(readHistory)
  const current = useRef(history)
  const [automatic, setAutomatic] = useState(() => localStorage.getItem(AUTO_KEY) !== 'off')
  const sequence = useRef(Date.now())
  const persist = (next: Entry[]) => {
    current.current = next
    setHistory(next)
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next.filter(item => item.text.length <= MAX_ENTRY)))
      return true
    } catch { return false }
  }
  const save = (message: string, snapshots: Snapshot[], manual = false) => {
    if (!manual && !automatic) { announce(message); return }
    let next = current.current
    let large = false
    for (const snapshot of snapshots) {
      if (!snapshot.text.trim()) continue
      // On a large-to-large import, keep the document being replaced.
      if (large && snapshot.text.length > MAX_ENTRY) continue
      sequence.current = Math.max(Date.now(), sequence.current + 1)
      const entry = { ...snapshot, id: sequence.current }
      const sessionOnly = entry.text.length > MAX_ENTRY
      large ||= sessionOnly
      next = [entry, ...next.filter(item => item.text !== entry.text &&
        (!sessionOnly || item.text.length <= MAX_ENTRY))].slice(0, 12)
    }
    if (next === current.current) { announce(manual ? '空文档无需快照' : message); return }
    let remaining = MAX_TOTAL
    next = next.filter(item => item.text.length > MAX_ENTRY || (remaining -= item.text.length) >= 0)
    const stored = persist(next)
    const note = !stored ? '存储失败，快照仅本次有效' : large ? '大文档仅在本次会话保留最近一次快照' : ''
    announce(note ? message + ' · ' + note : message)
  }
  const toggle = () => {
    try {
      localStorage.setItem(AUTO_KEY, automatic ? 'off' : 'on')
      setAutomatic(!automatic)
    } catch { announce('无法保存自动快照设置') }
  }
  const clear = () => {
    try {
      localStorage.removeItem(HISTORY_KEY)
      current.current = []
      setHistory([])
    } catch { announce('清除历史失败') }
  }
  return { history, save, clear, automatic, toggle }
}

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TreeNode } from '../lib/document'

function HighlightMatch({ text, query }: { text: string; query: string }) {
  // Avoid mounting thousands of highlights for a single very long value.
  if (text.length > 4096) text = text.slice(0, 4096) + '…'
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return <>{text}</>
  const lowerText = text.toLocaleLowerCase()
  const parts: React.ReactNode[] = []
  let cursor = 0
  let matchIndex = lowerText.indexOf(needle)
  while (matchIndex >= 0) {
    if (matchIndex > cursor) parts.push(text.slice(cursor, matchIndex))
    parts.push(<mark key={`${matchIndex}-${cursor}`} className="tree-match">{text.slice(matchIndex, matchIndex + needle.length)}</mark>)
    cursor = matchIndex + needle.length
    matchIndex = lowerText.indexOf(needle, cursor)
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return <>{parts.length ? parts : text}</>
}

type Props = {
  tree: TreeNode
  selectedId?: string
  fontSize: number
  onSelect: (node: TreeNode) => void
  onCopy: (value: string, kind: '属性' | '值') => void
  query: string
  searchExpandedPaths?: Set<string>
  matchedPaths?: Set<string>
}

export default function TreeView({ tree, selectedId, fontSize, onSelect, onCopy, query, searchExpandedPaths, matchedPaths }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(new Map<string, boolean>())
  const [viewport, setViewport] = useState({ top: 0, height: 800 })
  const height = fontSize + 18
  const parents = useMemo(() => {
    const map = new Map<string, string>()
    function visit(node: TreeNode) {
      for (const child of node.children ?? []) {
        map.set(child.id, node.id)
        visit(child)
      }
    }
    visit(tree)
    return map
  }, [tree])
  useLayoutEffect(() => {
    if (!selectedId) return
    setOpen(prev => {
      let next = prev
      let parent = parents.get(selectedId)
      while (parent) {
        if (prev.get(parent) !== true) {
          if (next === prev) next = new Map(prev)
          next.set(parent, true)
        }
        parent = parents.get(parent)
      }
      return next
    })
  }, [selectedId, parents])

  const { rows, indices } = useMemo(() => {
    const indices = new Map<string, number>()
    const result: { node: TreeNode; depth: number; expanded: boolean }[] = []
    function visit(node: TreeNode, depth: number) {
      const expanded = (open.get(node.id) ?? depth < 2) || !!searchExpandedPaths?.has(node.path)
      indices.set(node.id, result.length)
      result.push({ node, depth, expanded })
      if (expanded) node.children?.forEach(child => visit(child, depth + 1))
    }
    visit(tree, 0)
    return { rows: result, indices }
  }, [tree, open, searchExpandedPaths])
  useLayoutEffect(() => {
    const scroller = container.current!.parentElement!
    const update = () => setViewport({ top: scroller.scrollTop, height: scroller.clientHeight })
    const observer = new ResizeObserver(update)
    observer.observe(scroller)
    scroller.addEventListener('scroll', update)
    update()
    return () => { observer.disconnect(); scroller.removeEventListener('scroll', update) }
  }, [])
  useLayoutEffect(() => {
    if (!selectedId) return
    const index = indices.get(selectedId)
    if (index === undefined) return
    const root = container.current!
    const scroller = root.parentElement!
    const top = root.getBoundingClientRect().top - scroller.getBoundingClientRect().top + index * height
    if (top < 0 || top + height > scroller.clientHeight) scroller.scrollTop += top - scroller.clientHeight / 2
  }, [selectedId, indices, height])

  const copyUnlessSelecting = (
    event: React.MouseEvent<HTMLElement>,
    value: string,
    kind: '属性' | '值',
  ) => {
    event.stopPropagation()
    const selection = window.getSelection()
    const selectedText = selection?.toString() ?? ''
    if (selectedText && selection?.anchorNode && event.currentTarget.contains(selection.anchorNode)) return
    onCopy(value, kind)
  }
  const start = Math.max(0, Math.floor(viewport.top / height) - 10)
  const end = Math.ceil((viewport.top + viewport.height) / height) + 10
  return <div ref={container} style={{ height: rows.length * height, position: 'relative' }}>
    {rows.slice(start, end).map(({ node, depth, expanded }, index) => {
      const hasChildren = Boolean(node.children?.length)
      const select = () => {
        onSelect(node)
        if (hasChildren) setOpen(prev => new Map(prev).set(node.id, !expanded))
      }
      return <div key={node.id}
        className={`tree-row ${selectedId === node.id ? 'selected' : ''} ${matchedPaths?.has(node.path) ? 'search-hit' : ''}`}
        data-tree-path={node.path}
        style={{ position: 'absolute', height, top: (start + index) * height, paddingLeft: 12 + depth * 18 }}
        onClick={select}
        onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select() }
        }}
        role="button" tabIndex={0} title={node.path}
      >
        <span className={`chevron ${expanded ? 'open' : ''}`}>{hasChildren ? '›' : '·'}</span>
        <span
          className="node-label"
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => copyUnlessSelecting(event, node.label, '属性')}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.stopPropagation(); onCopy(node.label, '属性') } }}
          role="button"
          tabIndex={0}
          title={`单击复制属性；拖拽可选择部分字符：${node.label}`}
        ><HighlightMatch text={node.label} query={query} /></span>
        <span className={`node-type ${node.type.split(' ')[0]}`}>{node.type}</span>
        {node.value !== undefined && (
          <span
            className="node-value"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => copyUnlessSelecting(event, node.copyValue ?? node.value ?? '', '值')}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.stopPropagation(); onCopy(node.copyValue ?? node.value ?? '', '值') } }}
            role="button"
            tabIndex={0}
            title="单击复制原始值；拖拽可选择部分字符"
          ><HighlightMatch text={node.value} query={query} /></span>
        )}
      </div>
    })}
  </div>
}

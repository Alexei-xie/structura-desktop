import { useLayoutEffect, useRef } from 'react'
import { monaco } from '../lib/monaco'

type Props = {
  original: string
  modified: string
  language: string
  options: monaco.editor.IDiffEditorConstructionOptions
  onOriginal: (value: string) => void
  onModified: (value: string) => void
  onEditor: (editor: monaco.editor.IStandaloneDiffEditor | null) => void
  onDiff: (editor: monaco.editor.IStandaloneDiffEditor) => void
}

// Remount on preview transitions so a normalized model never owns edit listeners.
export default function DocumentDiff(props: Props) {
  const host = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor>()
  const syncing = useRef(false)
  const latest = useRef(props)
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => {
    const initial = latest.current
    const editor = monaco.editor.createDiffEditor(host.current!, initial.options)
    const original = monaco.editor.createModel(initial.original, initial.language)
    const modified = monaco.editor.createModel(initial.modified, initial.language)
    const subscriptions = [editor.onDidUpdateDiff(() => latest.current.onDiff(editor))]
    if (!initial.options.readOnly) {
      subscriptions.push(
        original.onDidChangeContent(() => { if (!syncing.current) latest.current.onOriginal(original.getValue()) }),
        modified.onDidChangeContent(() => { if (!syncing.current) latest.current.onModified(modified.getValue()) }),
      )
    }
    const viewModel = editor.createViewModel({ original, modified })
    editor.setModel(viewModel)
    editorRef.current = editor
    initial.onEditor(editor)
    return () => {
      editorRef.current = undefined
      latest.current.onEditor(null)
      subscriptions.forEach(s => s.dispose())
      editor.setModel(null)
      // Cancel any pending worker request before disposing its input models.
      viewModel.dispose()
      editor.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [])
  useLayoutEffect(() => {
    const editor = editorRef.current!
    const models = editor.getModel()!
    syncing.current = true
    try {
      for (const side of ['original', 'modified'] as const) {
        const model = models[side]
        if (model.getLanguageId() !== props.language) monaco.editor.setModelLanguage(model, props.language)
        if (model.getValue() !== props[side]) model.setValue(props[side])
      }
      editor.updateOptions(props.options)
    } finally { syncing.current = false }
  }, [props.language, props.original, props.modified, props.options])
  return <div ref={host} style={{ height: '100%' }} />
}

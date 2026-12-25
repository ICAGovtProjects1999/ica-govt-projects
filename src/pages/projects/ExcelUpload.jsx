import { useRef, useState } from 'react'
import { downloadTemplate, readTable } from '../../lib/excel'

// Two buttons for one section of the project form: download the template, upload the filled file.
// onRows(rows) gets the rows read from the file and returns a list of error texts (empty = loaded).
export default function ExcelUpload({ fileName, headers, example, allowed, onRows, disabled }) {
  const input = useRef(null)
  const [messages, setMessages] = useState([])
  const [busy, setBusy] = useState(false)

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setMessages([])
    try {
      const rows = await readTable(file)
      if (rows.length === 0) { setMessages(['The file has no data rows. Fill the template and upload it again.']); return }
      const errors = onRows(rows)
      setMessages(errors.length ? errors : [`Loaded ${rows.length} row${rows.length === 1 ? '' : 's'} from ${file.name}. Check them below, then save.`])
    } catch (err) {
      setMessages([`The file could not be read (${err.message}). Use the template, in .xlsx format.`])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="muted" style={{ margin: '6px 0' }}>
      <button type="button" className="secondary" onClick={() => downloadTemplate(fileName, headers, example, allowed)}>Download Excel template</button>{' '}
      <button type="button" className="secondary" disabled={disabled || busy} onClick={() => input.current?.click()}>{busy ? 'Reading...' : 'Upload Excel'}</button>
      <input ref={input} type="file" accept=".xlsx" onChange={onFile} style={{ display: 'none' }} />
      {messages.length > 0 && (
        <ul className={messages.length === 1 && messages[0].startsWith('Loaded') ? '' : 'error'} style={{ margin: '6px 0' }}>
          {messages.slice(0, 12).map((m, i) => <li key={i}>{m}</li>)}
          {messages.length > 12 && <li>...and {messages.length - 12} more.</li>}
        </ul>
      )}
    </div>
  )
}

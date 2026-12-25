import { useState } from 'react'

// A date box where you simply type DD/MM/YYYY: the slashes come by themselves and the cursor never has to jump
// between day, month and year parts. The value kept by the page is an ISO date (YYYY-MM-DD) or '' while incomplete,
// exactly like a normal date input; onChange gets an event-like object { target: { value } }.
const toText = (iso) => (/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '') ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

function format(raw) {
  const parts = ['']
  const max = [2, 2, 4]
  for (const ch of raw) {
    const i = parts.length - 1
    if (/\d/.test(ch)) {
      if (parts[i].length < max[i]) parts[i] += ch
      else if (i < 2) parts.push(ch)
    } else if (ch === '/' && parts[i] !== '' && i < 2) parts.push('')
  }
  return parts.join('/')
}

function toIso(text) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  if (!m) return ''
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1900 || mo < 1 || mo > 12 || d < 1) return ''
  const last = new Date(y, mo, 0).getDate()
  if (d > last) return ''
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export default function DateInput({ value, onChange, disabled, required, style, className, placeholder = 'DD/MM/YYYY' }) {
  const [text, setText] = useState(toText(value))
  const [seen, setSeen] = useState(value ?? '')
  if ((value ?? '') !== seen) { setSeen(value ?? ''); setText(toText(value)) }

  function handle(e) {
    const next = format(e.target.value)
    const iso = toIso(next)
    setText(next)
    e.target.setCustomValidity(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(next) && !iso ? 'This date does not exist' : '')
    if (iso !== (value ?? '')) { setSeen(iso); onChange?.({ target: { value: iso } }) }
  }
  return (
    <input
      type="text" inputMode="numeric" autoComplete="off" maxLength={10}
      value={text} onChange={handle} disabled={disabled} required={required} placeholder={placeholder}
      pattern="[0-9]{1,2}/[0-9]{1,2}/[0-9]{4}" title="Type the date as DD/MM/YYYY" style={style} className={className}
    />
  )
}

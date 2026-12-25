// Excel helpers for the project form: download a template and read an uploaded .xlsx into row objects.
import writeExcelFile from 'write-excel-file/browser'
import { readSheet } from 'read-excel-file/browser'

const head = (text) => ({ value: text, fontWeight: 'bold' })

// headers: ['State', 'Target']; example: [['Gujarat', 100]]; allowed: { sheet: 'Allowed names', title: 'States', values: [...] } (optional)
export async function downloadTemplate(fileName, headers, example, allowed) {
  const template = {
    sheet: 'Template',
    data: [headers.map(head), ...example.map((row) => row.map((v) => (v === '' || v == null ? null : { value: v })))],
    columns: headers.map(() => ({ width: 22 })),
  }
  const sheets = [template]
  if (allowed?.values?.length) {
    sheets.push({
      sheet: 'Allowed names',
      data: [[head(allowed.title)], ...allowed.values.map((v) => [{ value: v }])],
      columns: [{ width: 36 }],
    })
  }
  await writeExcelFile(sheets).toFile(fileName)
}

const clean = (v) => (v == null ? '' : String(v).trim())

// Returns [{ header lower-cased: value, __row: n }] for the first sheet; fully empty rows are skipped.
export async function readTable(file) {
  const result = await readSheet(file)
  const rows = Array.isArray(result) ? result : (result?.rows ?? result?.data ?? [])
  if (rows.length < 2) return []
  const headers = rows[0].map((h) => clean(h).toLowerCase())
  const out = []
  rows.slice(1).forEach((cells, i) => {
    const obj = { __row: i + 2 }
    let any = false
    headers.forEach((h, c) => {
      const v = cells[c]
      if (h) obj[h] = typeof v === 'number' || typeof v === 'boolean' || v instanceof Date ? v : clean(v)
      if (clean(v) !== '') any = true
    })
    if (any) out.push(obj)
  })
  return out
}

export const norm = (s) => clean(s).toLowerCase().replace(/\s+/g, ' ')
export const toNumber = (v) => {
  if (v === '' || v == null) return null
  const n = Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) && n >= 0 ? n : NaN
}
export const toYesNo = (v) => ['yes', 'y', 'true', '1', 'paid'].includes(norm(v))

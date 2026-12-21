import { formatDate, formatMoney } from '../../lib/format'

// The invoice the system generates once Accounts has made the accounting entry. Nobody types it.
// Training and residential are shown as two parts of one invoice. Print or save as PDF from the browser.
export default function InvoiceView({ inv }) {
  const s = inv.supplier ?? {}
  const gst = Boolean(inv.gst_applicable)
  const trade = inv.batches?.project_job_roles?.trades?.name
  const lines = [
    { key: 'training', text: `Training services${trade ? ` - ${trade}` : ''}, batch ${inv.batches?.code ?? ''} (${inv.batches?.candidates ?? '-'} candidates) - ${inv.training_percent}% of the training fee`, amount: inv.training_amount },
    ...(Number(inv.residential_percent) > 0 ? [{ key: 'residential', text: `Residential facility, batch ${inv.batches?.code ?? ''} (${inv.batches?.residential_candidates ?? '-'} candidates) - ${inv.residential_percent}% of the residential charges`, amount: inv.residential_amount }] : []),
  ]
  const place = [s.address, s.city, s.state, s.pincode].filter(Boolean).join(', ')
  return (
    <div className="invoice-sheet card">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0 }}>{gst ? 'TAX INVOICE' : 'INVOICE'}</h2>
          <p className="muted" style={{ margin: 0 }}>{inv.tranche_name}</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div><strong>Invoice no:</strong> {inv.invoice_no}</div>
          <div><strong>Date:</strong> {formatDate(inv.invoice_date)}</div>
          <div className="muted">Accounting entry {inv.entry_ref} dated {formatDate(inv.entry_date)}</div>
        </div>
      </div>
      <div className="grid2" style={{ marginTop: 12 }}>
        <div>
          <strong>From</strong>
          <div>{s.name}</div>
          <div>{place}</div>
          <div>PAN: {s.pan ?? '-'}{s.gst ? ` | GSTIN: ${s.gst}` : ''}</div>
          {s.cin && <div>CIN: {s.cin}</div>}
          {(s.email || s.phone) && <div>{[s.email, s.phone].filter(Boolean).join(' | ')}</div>}
        </div>
        <div>
          <strong>Bill to</strong>
          <div>{inv.bill_dept_name}</div>
          <div>Department account no: {inv.bill_account_no}</div>
          <div>PAN: {inv.bill_pan} | TAN: {inv.bill_tan}</div>
          <div>GSTIN: {inv.bill_gst}</div>
        </div>
      </div>
      <table style={{ marginTop: 12 }}>
        <thead><tr><th>Particulars</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
        <tbody>
          {lines.map((l) => <tr key={l.key}><td>{l.text}</td><td style={{ textAlign: 'right' }}>{formatMoney(l.amount)}</td></tr>)}
          <tr><td><strong>Taxable value</strong></td><td style={{ textAlign: 'right' }}><strong>{formatMoney(inv.taxable_value)}</strong></td></tr>
          {gst && Number(inv.cgst) > 0 && <><tr><td>CGST @ {Number(inv.gst_rate) / 2}%</td><td style={{ textAlign: 'right' }}>{formatMoney(inv.cgst)}</td></tr><tr><td>SGST @ {Number(inv.gst_rate) / 2}%</td><td style={{ textAlign: 'right' }}>{formatMoney(inv.sgst)}</td></tr></>}
          {gst && Number(inv.igst) > 0 && <tr><td>IGST @ {Number(inv.gst_rate)}%</td><td style={{ textAlign: 'right' }}>{formatMoney(inv.igst)}</td></tr>}
          {!gst && <tr><td className="muted">GST not applicable</td><td /></tr>}
          <tr><td><strong>Total payable</strong></td><td style={{ textAlign: 'right' }}><strong>{formatMoney(inv.total_amount)}</strong></td></tr>
        </tbody>
      </table>
      <div style={{ marginTop: 12 }}>
        <strong>Bank details for payment</strong>
        <div>{s.bank_account_holder} | {s.bank_name}{s.bank_branch ? `, ${s.bank_branch}` : ''}</div>
        <div>Account no: {s.bank_account_no} | IFSC: {s.bank_ifsc}</div>
      </div>
      <p className="muted" style={{ marginTop: 12 }}>This is a computer-generated invoice. {s.signatory ? `Authorised signatory: ${s.signatory}.` : ''}</p>
    </div>
  )
}

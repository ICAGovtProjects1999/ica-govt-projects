import { daysUntil } from './format'
import { REQUEST_KIND, effectiveLastDate } from './tenders'

// "Needs your action": what is waiting for the signed-in role, worked out from the data on screen.
export function buildActions(roles, tenders, requests) {
  const items = []
  const closingSoon = (t) => {
    const d = daysUntil(effectiveLastDate(t))
    return d !== null && d >= 0 && d <= 3
  }
  if (roles.includes('ZONE_COMMANDER')) {
    for (const t of tenders) {
      if (t.status === 'identified') items.push({ id: `d-${t.id}`, tender: t, text: 'Go / no-bid decision needed', level: closingSoon(t) ? 'red' : 'amber' })
      if (t.status === 'go') {
        const mine = requests.filter((r) => r.tender_id === t.id)
        if (mine.length > 0 && mine.every((r) => ['paid', 'not_required'].includes(r.status))) {
          items.push({ id: `s-${t.id}`, tender: t, text: 'All requests complete - ready to submit the bid', level: 'amber' })
        } else if (closingSoon(t)) {
          items.push({ id: `c-${t.id}`, tender: t, text: 'Closing soon and the bid is not yet submitted', level: 'red' })
        }
      }
    }
  }
  if (roles.includes('BD')) {
    for (const t of tenders) {
      if (t.status === 'identified' && closingSoon(t)) items.push({ id: `b-${t.id}`, tender: t, text: 'Closing soon and still waiting for the AVP decision', level: 'red' })
    }
  }
  if (roles.includes('ACCOUNTS')) {
    for (const r of requests) if (r.status === 'requested') items.push({ id: `a-${r.id}`, tender: r.tenders, tenderId: r.tender_id, text: `${REQUEST_KIND[r.kind]} request waiting for your entry`, level: 'amber' })
  }
  if (roles.includes('PAYMENT')) {
    for (const r of requests) if (r.status === 'entered') items.push({ id: `p-${r.id}`, tender: r.tenders, tenderId: r.tender_id, text: `${REQUEST_KIND[r.kind]} entered by Accounts - waiting for payment`, level: 'amber' })
  }
  return items
}


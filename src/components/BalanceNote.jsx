import { useEffect, useState } from 'react'
import { balanceOf, num } from '../lib/finance'
import { formatMoney } from '../lib/format'
import { db } from '../lib/supabase'

// Shows the security deposit balance of a centre and warns (never blocks) when a payment of `amount` is more than what is left.
export default function BalanceNote({ tcId, amount = 0 }) {
  const [b, setB] = useState(null)
  useEffect(() => {
    let cancelled = false
    db.rpc('tc_balances').then(({ data }) => { if (!cancelled) setB(balanceOf((data ?? []).find((x) => x.tc_id === tcId))) })
    return () => { cancelled = true }
  }, [tcId])
  if (!b) return null
  const short = num(amount) - b.available
  return (
    <p className={short > 0 ? 'error-text' : 'muted'} style={{ margin: '6px 0' }}>
      Security deposit of this centre: {formatMoney(b.deposited)} confirmed, {formatMoney(b.paid)} paid, {formatMoney(b.committed)} in pending requests; available {formatMoney(b.available)}.
      {short > 0 && num(amount) > 0 ? ` This payment is ${formatMoney(short)} more than the available deposit. The request can still be raised, but the centre should deposit the amount.` : ''}
    </p>
  )
}

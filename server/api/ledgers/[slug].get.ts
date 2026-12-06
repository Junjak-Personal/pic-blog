import type { PointRow } from '#shared/types/db'
import type { LedgerEntry } from '#shared/utils/ledger'

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const db = useDb()
  const entries = db.prepare<[number], LedgerEntry>(`SELECT id,spent_at,item,amount,currency,category,preparation,point_id,source_note
    FROM ledger_entry WHERE post_id=? ORDER BY spent_at DESC,rowid DESC`).all(trip.id)
  const points = db.prepare<[number], Pick<PointRow, 'id' | 'title' | 'order_index'>>(
    'SELECT id,title,order_index FROM point WHERE post_id=? ORDER BY order_index').all(trip.id)
  return { trip, entries, points }
})

import type { PointRow } from '#shared/types/db'

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const db = useDb()
  const entries = listLedgerEntries(db, trip.id)
  const { converted_basis: _basis, ...rest } = trip
  const points = db.prepare<[number], Pick<PointRow, 'id' | 'title' | 'order_index'>>(
    'SELECT id,title,order_index FROM point WHERE post_id=? ORDER BY order_index').all(trip.id)
  return { trip: { ...rest, ...conversionOf(trip, currencySums(db, trip.id)) }, entries, points }
})

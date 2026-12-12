import type { PostRow } from '#shared/types/db'
import type { CurrencyCode } from '#shared/utils/extras'
import { conversionOf, type LedgerTrip } from '../../utils/ledger'
import { primaryFirst } from '#shared/utils/ledger'

type TripRow = Pick<PostRow, 'id' | 'title' | 'slug' | 'started_at' | 'ended_at'>
  & Pick<LedgerTrip, 'currency' | 'converted_krw' | 'converted_basis'>
type TotalRow = { post_id: number; currency: CurrencyCode; amount: number; count: number }

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const db = useDb()
  const trips = db.prepare<[], TripRow>(
    `SELECT p.id,p.title,p.slug,COALESCE(t.start_date,p.started_at) AS started_at,
      COALESCE(t.end_date,p.ended_at) AS ended_at,COALESCE(t.currency,'KRW') AS currency,
      t.converted_krw,t.converted_basis FROM post p
      LEFT JOIN ledger_trip t ON t.post_id=p.id ORDER BY COALESCE(t.start_date,p.started_at,p.created_at) DESC,p.id DESC`
  ).all()
  // 통화가 섞이면 환율로 합치지 않는다. 여행마다 통화별 합계를 따로 낸다.
  const rows = db.prepare<[], TotalRow>(
    `SELECT post_id,currency,SUM(amount) AS amount,COUNT(*) AS count FROM ledger_entry
      GROUP BY post_id,currency ORDER BY post_id,MIN(rowid)`
  ).all()
  const byTrip = Map.groupBy(rows, row => row.post_id)
  return trips.map(({ converted_basis, converted_krw, ...trip }) => {
    const sums = byTrip.get(trip.id) ?? []
    return {
      ...trip,
      ...conversionOf({ converted_krw, converted_basis }, sums),
      entry_count: sums.reduce((count, row) => count + row.count, 0),
      totals: primaryFirst(sums.map(({ currency, amount }) => ({ currency, amount })), trip.currency),
    }
  })
})

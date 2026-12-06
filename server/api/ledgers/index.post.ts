import { isCurrency } from '#shared/utils/extras'
import { validLedgerDate } from '#shared/utils/ledger'

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const { title, start_date, end_date, currency } = ledgerFields(await readBody(event))
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 100 ||
    !validLedgerDate(start_date) || !validLedgerDate(end_date) || end_date < start_date ||
    typeof currency !== 'string' || !isCurrency(currency)) {
    throw createError({ statusCode: 400, message: '여행 이름과 기간, 기본 통화를 확인하세요.' })
  }
  const db = useDb()
  return db.transaction(() => {
    const slug = uniqueSlug(db, start_date)
    const now = new Date().toISOString()
    const row = db.prepare('INSERT INTO post(slug,title,started_at,ended_at,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run(slug, title.trim(), start_date + 'T00:00:00', end_date + 'T23:59:59', now, now)
    db.prepare('INSERT INTO ledger_trip(post_id,start_date,end_date,currency) VALUES(?,?,?,?)')
      .run(row.lastInsertRowid, start_date, end_date, currency)
    return { slug }
  })()
})

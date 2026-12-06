export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const id = getRouterParam(event, 'id') || ''
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw createError({ statusCode: 400, message: '소비 식별자를 확인하세요.' })
  const entry = parseLedgerEntry(await readBody(event))
  const result = useDb().prepare(`INSERT INTO ledger_entry(id,post_id,spent_at,item,amount,currency,category,preparation)
    VALUES(@id,@post_id,@spent_at,@item,@amount,@currency,@category,@preparation)
    ON CONFLICT(id) DO UPDATE SET spent_at=excluded.spent_at,item=excluded.item,amount=excluded.amount,
    currency=excluded.currency,category=excluded.category,preparation=excluded.preparation
    WHERE ledger_entry.post_id=excluded.post_id`).run({ ...entry, id, post_id: trip.id })
  if (!result.changes) throw createError({ statusCode: 409, message: '소비를 저장할 수 없습니다.' })
  return { id }
})

export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const id = getRouterParam(event, 'id') || ''
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw createError({ statusCode: 400, message: '소비 식별자를 확인하세요.' })
  const entry = parseLedgerEntry(await readBody(event))
  const saved = saveLedgerEntry(useDb(), trip.id, id, entry)
  if (!saved) throw createError({ statusCode: 409, message: '소비를 저장할 수 없습니다.' })
  return { id }
})

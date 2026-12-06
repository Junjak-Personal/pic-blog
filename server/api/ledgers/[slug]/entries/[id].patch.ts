export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const { point_id } = ledgerFields(await readBody(event))
  const db = useDb()
  if (point_id !== null && (typeof point_id !== 'number' || !Number.isSafeInteger(point_id) ||
    !db.prepare('SELECT 1 FROM point WHERE post_id=? AND id=?').get(trip.id, point_id))) {
    throw createError({ statusCode: 400, message: '이 여행에 속한 장소를 선택하세요.' })
  }
  const result = db.prepare('UPDATE ledger_entry SET point_id=? WHERE post_id=? AND id=?')
    .run(point_id, trip.id, getRouterParam(event, 'id'))
  if (!result.changes) throw createError({ statusCode: 404, message: '소비 내역을 찾을 수 없습니다.' })
  return { ok: true }
})

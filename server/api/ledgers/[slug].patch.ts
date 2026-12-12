import { MAX_AMOUNT } from '#shared/utils/extras'

/**
 * 원화 환산 합계를 넣거나(숫자) 지운다(null). 환율로 계산하지 않는다 — 사람이 카드 명세서 같은 데서
 * 본 실제 금액만 받는다. 넣는 순간의 소비 모양(건수·통화별 합계)을 같이 남겨, 그 뒤로 바뀌면 화면이 알려 준다.
 */
export default defineEventHandler(async (event) => {
  await requireEditor(event)
  const trip = readLedgerTrip(event)
  const { converted_krw } = ledgerFields(await readBody(event))
  if (converted_krw !== null && (typeof converted_krw !== 'number' || !Number.isFinite(converted_krw)
    || converted_krw < 0 || converted_krw > MAX_AMOUNT)) {
    throw createError({ statusCode: 400, message: '원화 환산 합계를 확인하세요.' })
  }
  // 여행 행이 없으면(가계부를 만들기 전의 글) 기간을 지어내지 않는다.
  if (!trip.start_date || !trip.end_date) {
    throw createError({ statusCode: 400, message: '여행 기간을 먼저 정하세요.' })
  }
  const db = useDb()
  const sums = currencySums(db, trip.id)
  const basis = converted_krw === null ? null : ledgerBasis(sums)
  db.prepare(`INSERT INTO ledger_trip(post_id,start_date,end_date,currency,converted_krw,converted_basis) VALUES(?,?,?,?,?,?)
    ON CONFLICT(post_id) DO UPDATE SET converted_krw=excluded.converted_krw,converted_basis=excluded.converted_basis`)
    .run(trip.id, trip.start_date, trip.end_date, trip.currency, converted_krw, basis)
  return conversionOf({ converted_krw, converted_basis: basis }, sums)
})

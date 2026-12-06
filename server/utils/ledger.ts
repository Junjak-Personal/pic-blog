import type { H3Event } from 'h3'
import type { PostRow } from '#shared/types/db'
import type { CurrencyCode } from '#shared/utils/extras'
import { isCurrency, MAX_AMOUNT, MAX_ITEM } from '#shared/utils/extras'
import { expenseCategories, validLedgerDate, type LedgerEntry } from '#shared/utils/ledger'

export function readLedgerTrip(event: H3Event) {
  const slug = getRouterParam(event, 'slug') || ''
  const trip = useDb().prepare<[string], Pick<PostRow, 'id' | 'slug' | 'title'> & {
    start_date: string | null; end_date: string | null; currency: CurrencyCode
  }>(`SELECT p.id,p.slug,p.title,
    COALESCE(t.start_date,substr(p.started_at,1,10)) AS start_date,
    COALESCE(t.end_date,substr(p.ended_at,1,10)) AS end_date,
    COALESCE(t.currency,'KRW') AS currency
    FROM post p LEFT JOIN ledger_trip t ON t.post_id=p.id WHERE p.slug=?`).get(slug)
  if (!trip) throw createError({ statusCode: 404, statusMessage: '여행을 찾을 수 없습니다' })
  return trip
}

export function ledgerFields(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw createError({ statusCode: 400, message: '입력값을 확인하세요.' })
  return raw as Record<string, unknown>
}

export function parseLedgerEntry(raw: unknown): Omit<LedgerEntry, 'id' | 'point_id'> {
  const { spent_at, item, amount, currency, category, preparation } = ledgerFields(raw)
  const group = expenseCategories.find(c => c === category)
  if (typeof spent_at !== 'string' || !validLedgerDate(spent_at.slice(0, 10))
    || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(spent_at)
    || typeof item !== 'string' || item.length > MAX_ITEM
    || typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT
    || typeof currency !== 'string' || !isCurrency(currency) || !group || (preparation !== 0 && preparation !== 1)) {
    throw createError({ statusCode: 400, message: '금액, 분류와 소비 일시를 확인하세요.' })
  }
  return { spent_at, item: item.trim(), amount: Math.round(amount * 100) / 100, currency, category: group, preparation }
}

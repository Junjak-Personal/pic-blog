import type Database from 'better-sqlite3'
import type { H3Event } from 'h3'
import type { PostRow } from '#shared/types/db'
import type { CurrencyCode } from '#shared/utils/extras'
import { isCurrency, MAX_AMOUNT, MAX_ITEM } from '#shared/utils/extras'
import { expenseCategories, validLedgerDate, type LedgerEntry } from '#shared/utils/ledger'

export type LedgerTrip = Pick<PostRow, 'id' | 'slug' | 'title'> & {
  start_date: string | null; end_date: string | null; currency: CurrencyCode
  /** 사람이 직접 넣은 원화 환산 합계. 앱은 환율로 바꾸지 않는다 — 카드 명세서 같은 실제 값만 받는다. */
  converted_krw: number | null
  /** 환산 합계를 넣을 때의 소비 모양(ledgerBasis). 화면에 내보내지 않고 conversionOf 로만 읽는다. */
  converted_basis: string | null
}

type CurrencySum = { currency: CurrencyCode; amount: number; count: number }

export function currencySums(db: Database.Database, tripId: number) {
  return db.prepare<[number], CurrencySum>(
    'SELECT currency,SUM(amount) AS amount,COUNT(*) AS count FROM ledger_entry WHERE post_id=? GROUP BY currency').all(tripId)
}

/**
 * 소비의 모양 — 건수와 통화별 합계. 환산 합계를 넣을 때 이것을 같이 남기고, 지금 모양과 비교한다.
 * 건수만 보면 금액만 고친 경우를 놓친다. 통화 순서·부동소수 끝자리 차이로 다르게 나오지 않게 정렬·반올림한다.
 */
export function ledgerBasis(sums: readonly CurrencySum[]) {
  const totals = [...sums].sort((a, b) => a.currency.localeCompare(b.currency))
    .map(s => [s.currency, Math.round(s.amount * 100) / 100])
  return JSON.stringify({ count: sums.reduce((n, s) => n + s.count, 0), totals })
}

/** 화면·MCP 가 쓰는 환산 정보. 넣을 때의 모양을 모르면(basis 없음) 바뀌었다고 본다 — 맞다고 단정하지 않는다. */
export function conversionOf(trip: Pick<LedgerTrip, 'converted_krw' | 'converted_basis'>, sums: readonly CurrencySum[]) {
  if (trip.converted_krw === null) return { converted_krw: null, converted_count: null, converted_stale: false }
  const basis = trip.converted_basis
  const count = basis ? (JSON.parse(basis) as { count: number }).count : null
  return { converted_krw: trip.converted_krw, converted_count: count, converted_stale: basis !== ledgerBasis(sums) }
}

export function findLedgerTrip(db: Database.Database, slug: string) {
  return db.prepare<[string], LedgerTrip>(`SELECT p.id,p.slug,p.title,
    COALESCE(t.start_date,substr(p.started_at,1,10)) AS start_date,
    COALESCE(t.end_date,substr(p.ended_at,1,10)) AS end_date,
    COALESCE(t.currency,'KRW') AS currency,t.converted_krw,t.converted_basis
    FROM post p LEFT JOIN ledger_trip t ON t.post_id=p.id WHERE p.slug=?`).get(slug)
}

export function readLedgerTrip(event: H3Event) {
  const trip = findLedgerTrip(useDb(), getRouterParam(event, 'slug') || '')
  if (!trip) throw createError({ statusCode: 404, statusMessage: '여행을 찾을 수 없습니다' })
  return trip
}

export function listLedgerEntries(db: Database.Database, tripId: number) {
  return db.prepare<[number], LedgerEntry>(`SELECT id,spent_at,item,amount,currency,category,preparation,point_id,source_note
    FROM ledger_entry WHERE post_id=? ORDER BY spent_at,rowid`).all(tripId)
}

/**
 * 소비 한 건을 넣거나 고친다. 원본 메모(source_note)는 처음 넣을 때만 쓰고 고칠 때는 건드리지 않는다 —
 * 값이 어디서 왔는지를 남기는 기록이라서다. 다른 여행의 소비 id 와 겹치면 아무것도 바꾸지 않고 false.
 */
export function saveLedgerEntry(db: Database.Database, tripId: number, id: string, entry: Omit<LedgerEntry, 'id' | 'point_id'>, sourceNote: string | null = null) {
  return db.prepare(`INSERT INTO ledger_entry(id,post_id,spent_at,item,amount,currency,category,preparation,source_note)
    VALUES(@id,@post_id,@spent_at,@item,@amount,@currency,@category,@preparation,@source_note)
    ON CONFLICT(id) DO UPDATE SET spent_at=excluded.spent_at,item=excluded.item,amount=excluded.amount,
    currency=excluded.currency,category=excluded.category,preparation=excluded.preparation
    WHERE ledger_entry.post_id=excluded.post_id`).run({
    id, post_id: tripId, spent_at: entry.spent_at, item: entry.item, amount: entry.amount,
    currency: entry.currency, category: entry.category, preparation: entry.preparation, source_note: sourceNote,
  }).changes > 0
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

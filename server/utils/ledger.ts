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
  /** 환산 합계를 넣을 때의 소비 건수. 지금 건수와 다르면 그 뒤로 소비가 바뀐 것이다. */
  converted_count: number | null
}

export function findLedgerTrip(db: Database.Database, slug: string) {
  return db.prepare<[string], LedgerTrip>(`SELECT p.id,p.slug,p.title,
    COALESCE(t.start_date,substr(p.started_at,1,10)) AS start_date,
    COALESCE(t.end_date,substr(p.ended_at,1,10)) AS end_date,
    COALESCE(t.currency,'KRW') AS currency,t.converted_krw,t.converted_count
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

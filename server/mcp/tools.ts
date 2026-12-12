import type Database from 'better-sqlite3'
import type { PostDetail, PostSummary } from '#shared/types/db'
import { editPost, postVersion } from '../utils/post-edit'
import { editPoint } from '../utils/point-edit'
import { conversionOf, currencySums, findLedgerTrip, listLedgerEntries, parseLedgerEntry, saveLedgerEntry } from '../utils/ledger'
import { CURRENCIES, totalsOf } from '#shared/utils/extras'
import { expenseCategories, primaryFirst, type LedgerEntry } from '#shared/utils/ledger'

const str = { type: 'string' }
const text = { type: ['string', 'null'] }
const version = { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'read_post 또는 list_posts 에서 받은 version' }
const base = (properties: object, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false })
const ledgerId = { type: 'string', pattern: '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$', description: 'read_ledger 에서 받은 소비 id' }
const ledgerValues = {
  spent_at: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$', description: '현지 소비 일시 YYYY-MM-DDTHH:mm. 날짜는 사용자가 말한 날만 쓴다. 시각을 말하지 않았으면 12:00 으로 쓰고 그렇게 했다고 알린다.' },
  item: { type: 'string', maxLength: 60, description: '사용처. 사용자가 말한 이름 그대로.' },
  amount: { type: 'number', minimum: 0, description: '사용자가 말한 금액. 환산하거나 추정하지 않는다.' },
  currency: { type: 'string', enum: CURRENCIES.map((c) => c.code), description: '사용자가 말한 통화. 말하지 않았으면 read_ledger 의 여행 기본 통화.' },
  category: { type: 'string', enum: expenseCategories, description: '분명하지 않으면 미분류.' },
  preparation: { type: 'boolean', description: '여행 전 준비 지출로도 표시할지. 사용자가 그렇게 말했을 때만 true.' },
}
const note = (description: string) => ({ type: 'string', minLength: 1, maxLength: 500, description })
export const MCP_TOOLS = [
  { name: 'list_posts', description: '비공개를 포함한 모든 기록 목록을 읽습니다.', inputSchema: base({}, []), annotations: { readOnlyHint: true } },
  { name: 'read_post', description: '기록·포인트·사진 메타데이터와 편집 버전을 읽습니다. 이미지 파일은 반환하지 않습니다.', inputSchema: base({ slug: str }, ['slug']), annotations: { readOnlyHint: true } },
  { name: 'update_post', description: '읽은 버전의 기록 제목·요약·기간을 고칩니다. 공개 전환·삭제는 불가능합니다.', inputSchema: base({ slug: str, version, title: str, summary: text, started_at: text, ended_at: text }, ['slug', 'version']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: 'read_ledger', description: '여행 가계부의 기간·기본 통화·소비 목록(오래된 순)·통화별 합계를 읽습니다. 환율 환산은 하지 않습니다.', inputSchema: base({ slug: str }, ['slug']), annotations: { readOnlyHint: true } },
  { name: 'add_ledger_entry', description: '사용자가 말한 소비 한 건을 가계부에 넣습니다. 금액·날짜·통화를 지어내지 마세요. 말에 없으면 먼저 사용자에게 묻습니다. 금액은 source_note 안에 숫자로 있어야 합니다.', inputSchema: base({ slug: str, ...ledgerValues, source_note: note('사용자가 이 소비에 대해 한 말 원문. 요약하거나 고쳐 쓰지 않는다. 웹의 「원본 메모」로 남는다.') }, ['slug', 'spent_at', 'amount', 'currency', 'source_note']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
  { name: 'update_ledger_entry', description: '가계부 소비 한 건의 값을 고칩니다. 준 필드만 바뀝니다. 금액을 바꿀 때는 그 금액이 user_request 안에 숫자로 있어야 합니다. 삭제·장소 연결은 웹에서만 합니다.', inputSchema: base({ slug: str, id: ledgerId, ...ledgerValues, user_request: note('사용자가 이 수정을 요청한 말 원문.') }, ['slug', 'id', 'user_request']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true } },
  { name: 'update_point', description: '읽은 기록 버전의 포인트 글을 고칩니다. 사진·그룹·좌표는 수정하지 않습니다.', inputSchema: base({ id: { type: 'integer', minimum: 1 }, version, title: text, body: text, tags: { type: 'array', items: str }, links: { type: 'array', items: base({ label: str, url: str }, ['url']) }, expenses: { type: 'array', items: base({ item: str, amount: { type: 'number' }, currency: str }, ['amount', 'currency']) } }, ['id', 'version']), annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
]

interface Store {
  db: Database.Database
  list: () => PostSummary[]
  read: (slug: string) => PostDetail | null
}
const fields: Record<string, string[]> = {
  list_posts: [], read_post: ['slug'],
  update_post: ['slug', 'version', 'title', 'summary', 'started_at', 'ended_at'],
  update_point: ['id', 'version', 'title', 'body', 'tags', 'links', 'expenses'],
  read_ledger: ['slug'],
  add_ledger_entry: ['slug', 'spent_at', 'item', 'amount', 'currency', 'category', 'preparation', 'source_note'],
  update_ledger_entry: ['slug', 'id', 'spent_at', 'item', 'amount', 'currency', 'category', 'preparation', 'user_request'],
}
const versioned = new Set(['update_post', 'update_point'])

function input(name: string, raw: unknown) {
  if (!Object.hasOwn(fields, name)) throw new Error('알 수 없는 도구입니다')
  if (raw === undefined && name === 'list_posts') return {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('인자는 객체여야 합니다')
  const b = raw as Record<string, unknown>
  if (Object.keys(b).some((k) => !fields[name]!.includes(k))) throw new Error('이 도구에서 허용하지 않는 필드입니다')
  if (name !== 'list_posts' && name !== 'update_point' && (typeof b.slug !== 'string' || !b.slug || b.slug.length > 200)) throw new Error('slug 가 필요합니다')
  if (name === 'update_point' && (typeof b.id !== 'number' || !Number.isSafeInteger(b.id) || b.id <= 0)) throw new Error('올바른 포인트 id 가 필요합니다')
  if (versioned.has(name) && (typeof b.version !== 'string' || !/^[a-f0-9]{64}$/.test(b.version))) throw new Error('읽은 version 이 필요합니다')
  if (name === 'update_ledger_entry' && (typeof b.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(b.id))) throw new Error('read_ledger 에서 받은 소비 id 가 필요합니다')
  for (const key of ['source_note', 'user_request'] as const) {
    if (fields[name]!.includes(key) && (typeof b[key] !== 'string' || !b[key].trim() || b[key].length > 500)) throw new Error(`${key} 에 사용자가 한 말 원문을 넣어야 합니다`)
  }
  if (b.preparation !== undefined && typeof b.preparation !== 'boolean') throw new Error('preparation 은 true 또는 false 여야 합니다')
  return b
}

/**
 * 원문에 적힌 금액 후보. 「1,350엔」「3만 2천원」「1.5만」을 읽는다.
 * 환각 방지 장치다 — LLM 이 말에 없는 금액을 만들어 넣으면 여기서 막는다.
 */
export function amountsIn(text: string) {
  const plain = text.replace(/(\d),(?=\d{3})/g, '$1')
  const found = new Set<number>()
  for (const m of plain.matchAll(/\d+(?:\.\d+)?/g)) found.add(Number(m[0]))
  for (const m of plain.matchAll(/(?:\d+(?:\.\d+)?\s*[만천]\s*)+\d*/g)) {
    let total = 0
    for (const part of m[0].matchAll(/(\d+(?:\.\d+)?)\s*([만천])?/g)) total += Number(part[1]) * (part[2] === '만' ? 1e4 : part[2] === '천' ? 1e3 : 1)
    found.add(Math.round(total * 100) / 100)
  }
  return found
}

function requireStated(amount: unknown, text: string, field: string) {
  if (typeof amount === 'number' && !amountsIn(text).has(Math.round(amount * 100) / 100)) {
    throw new Error(`금액 ${amount} 이(가) ${field} 에 없습니다. 금액을 지어내지 말고 사용자에게 확인한 뒤 그 말을 원문 그대로 넣으세요.`)
  }
}

function ledgerTrip(db: Database.Database, slug: string) {
  const trip = findLedgerTrip(db, slug)
  if (!trip) throw new Error('여행을 찾을 수 없습니다')
  return trip
}

function ledgerValuesOf(b: Record<string, unknown>) {
  const values: Record<string, unknown> = {}
  for (const key of ['spent_at', 'item', 'amount', 'currency', 'category'] as const) if (b[key] !== undefined) values[key] = b[key]
  if (b.preparation !== undefined) values.preparation = Number(b.preparation)
  return values
}

function readLedger(db: Database.Database, slug: string) {
  const trip = ledgerTrip(db, slug)
  const entries = listLedgerEntries(db, trip.id)
  return {
    slug: trip.slug, title: trip.title, start_date: trip.start_date, end_date: trip.end_date, currency: trip.currency,
    entries: entries.map((e) => ({ ...e, preparation: Boolean(e.preparation) })),
    totals: primaryFirst(totalsOf(entries), trip.currency),
    // 사람이 넣은 원화 환산 합계(없으면 null). 환율로 계산한 값이 아니다.
    // converted_stale 이 true 면 넣은 뒤로 소비가 바뀌어 지금 합계와 맞지 않을 수 있다.
    ...conversionOf(trip, currencySums(db, trip.id)),
  }
}

function writeLedger(db: Database.Database, name: string, b: Record<string, unknown>) {
  const trip = ledgerTrip(db, b.slug as string)
  if (name === 'add_ledger_entry') {
    requireStated(b.amount, b.source_note as string, 'source_note')
    const id = crypto.randomUUID()
    const entry = parseLedgerEntry({ item: '', category: '미분류', preparation: 0, ...ledgerValuesOf(b) })
    saveLedgerEntry(db, trip.id, id, entry, (b.source_note as string).trim())
    return { ok: true, id, entry }
  }
  requireStated(b.amount, b.user_request as string, 'user_request')
  const current = db.prepare<[string, number], LedgerEntry>('SELECT spent_at,item,amount,currency,category,preparation FROM ledger_entry WHERE id=? AND post_id=?').get(b.id as string, trip.id)
  if (!current) throw new Error('이 여행에서 소비를 찾을 수 없습니다')
  const entry = parseLedgerEntry({ ...current, ...ledgerValuesOf(b) })
  saveLedgerEntry(db, trip.id, b.id as string, entry)
  return { ok: true, id: b.id, entry }
}

/** Adapter boundary is shared by the HTTP route and isolated tests. */
export function callTool(store: Store, name: string, args: unknown) {
  const b = input(name, args)
  return store.db.transaction(() => {
    if (name === 'read_ledger') return readLedger(store.db, b.slug as string)
    if (name === 'add_ledger_entry' || name === 'update_ledger_entry') return writeLedger(store.db, name, b)
    if (name === 'list_posts') return store.list().map((p) => ({ slug: p.slug, title: p.title, summary: p.summary, started_at: p.started_at, ended_at: p.ended_at, is_public: p.is_public, point_count: p.point_count, photo_count: p.photo_count, version: postVersion(store.db, p.id) }))
    if (name === 'read_post') {
      const p = store.read(b.slug as string)
      if (!p) throw new Error('기록을 찾을 수 없습니다')
      return {
        slug: p.slug, title: p.title, summary: p.summary, started_at: p.started_at, ended_at: p.ended_at, is_public: p.is_public,
        version: postVersion(store.db, p.id),
        points: p.points.map((pt) => ({ id: pt.id, order_index: pt.order_index, title: pt.title, body: pt.body, tags: pt.tags, links: pt.links, expenses: pt.expenses, first_shot_at: pt.first_shot_at,
          photos: pt.photos.map((ph) => ({ id: ph.id, shot_at: ph.shot_at, camera: ph.camera })) })),
      }
    }
    if (name === 'update_post') editPost(store.db, b.slug as string, b, b.version as string)
    else editPoint(store.db, b.id as number, b, b.version as string)
    const row = name === 'update_post'
      ? store.db.prepare<[string], { id: number }>('SELECT id FROM post WHERE slug = ?').get(b.slug as string)
      : store.db.prepare<[number], { id: number }>('SELECT post_id AS id FROM point WHERE id = ?').get(b.id as number)
    return { ok: true, version: postVersion(store.db, row!.id) }
  })()
}

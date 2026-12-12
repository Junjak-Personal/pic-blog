import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SCHEMA } from '../utils/db'
import { getPost, listPosts, syncPostCover, fillPointCovers } from '../utils/queries'
import { amountsIn, callTool, MCP_TOOLS } from './tools'
import { postVersion } from '../utils/post-edit'

let db: Database.Database
beforeEach(() => {
  db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  db.exec(`INSERT INTO post(id,slug,title,is_public,created_at,updated_at) VALUES (1,'private','private title',0,'now','now'),(2,'other','other title',1,'now','now');
    INSERT INTO point(id,post_id,lat,lng,order_index) VALUES (11,1,37,127,0),(22,2,38,128,0);
    INSERT INTO photo(id,point_id,display_path,thumb_path,w,h,lat,lng,order_index) VALUES (101,11,'private/a.jpg','private/t.jpg',400,300,37,127,0),(202,22,'other/a.jpg','other/t.jpg',400,300,38,128,0);`)
  vi.stubGlobal('createError', (input: { statusCode: number; statusMessage: string }) => Object.assign(new Error(input.statusMessage), input))
  vi.stubGlobal('useDb', () => db)
  vi.stubGlobal('syncPostCover', syncPostCover)
  vi.stubGlobal('fillPointCovers', fillPointCovers)
})
afterEach(() => { db.close(); vi.unstubAllGlobals() })
const call = (name: string, args: unknown = {}) => callTool({ db, list: () => listPosts(true), read: (slug) => getPost(slug, true) }, name, args)

describe('Picblog MCP tool boundary', () => {
  it('exposes only the planned tools and includes private status without image URLs/coordinates', () => {
    expect(MCP_TOOLS.map((t) => t.name)).toEqual(['list_posts', 'read_post', 'update_post', 'read_ledger', 'add_ledger_entry', 'update_ledger_entry', 'update_point'])
    expect(call('list_posts')).toEqual(expect.arrayContaining([expect.objectContaining({ slug: 'private', is_public: false })]))
    const content = JSON.stringify(call('read_post', { slug: 'private' }))
    expect(content).toContain('private title')
    expect(content).not.toContain('private/a.jpg')
    expect(content).not.toContain('"lat"')
  })
  it('writes use the current full-content version and reject stale edits atomically', () => {
    const version = postVersion(db, 1)
    call('update_point', { id: 11, version, title: '새 제목' })
    expect(db.prepare('SELECT title FROM point WHERE id = 11').get()).toEqual({ title: '새 제목' })
    expect(() => call('update_post', { slug: 'private', version, title: 'stale overwrite' })).toThrow('다시 읽고')
    expect(db.prepare('SELECT title FROM post WHERE id = 1').get()).toEqual({ title: 'private title' })
  })
  it('same timestamp photo/group changes invalidate revisions; another post revision cannot edit this post', () => {
    const version = postVersion(db, 1)
    db.prepare('UPDATE photo SET camera = ? WHERE id = 101').run('edited')
    expect(() => call('update_point', { id: 11, version, title: 'stale' })).toThrow('다시 읽고')
    expect(() => call('update_point', { id: 22, version: postVersion(db, 1), title: 'wrong post' })).toThrow('다시 읽고')
  })
  it('rejects publication, deletion, photo reassignment and unsafe links without partial writes', () => {
    const version = postVersion(db, 1)
    expect(() => call('update_post', { slug: 'private', version, is_public: true })).toThrow('허용하지 않는')
    expect(() => call('delete_post', { slug: 'private' })).toThrow('알 수 없는')
    expect(() => call('update_point', { id: 11, version, cover_photo_id: 202 })).toThrow('허용하지 않는')
    expect(() => call('update_point', { id: 11, version, title: 'partial', links: [{ url: 'javascript:alert(1)' }] })).toThrow('http 또는 https')
    expect(db.prepare('SELECT title FROM point WHERE id = 11').get()).toEqual({ title: null })
  })
  it('retains shared web validation for title, tags, periods and expenses', () => {
    const version = postVersion(db, 1)
    expect(() => call('update_post', { slug: 'private', version, title: '' })).toThrow('비어')
    expect(() => call('update_post', { slug: 'private', version, started_at: '2026-11-02T00:00:00', ended_at: '2026-11-01T00:00:00' })).toThrow('시작이 종료보다')
    expect(() => call('update_point', { id: 11, version, tags: [42] })).toThrow('문자열')
    expect(() => call('update_point', { id: 11, version, expenses: [{ amount: -1, currency: 'KRW' }] })).toThrow('0보다')
    call('update_point', { id: 11, version, tags: [' a ', 'a'], links: [{ url: 'https://example.com' }] })
    expect(db.prepare('SELECT tags FROM point WHERE id = 11').get()).toEqual({ tags: '["a"]' })
  })
})

describe('Picblog MCP ledger tools', () => {
  const ENTRY = '00000000-0000-4000-8000-000000000001'
  beforeEach(() => {
    db.exec(`INSERT INTO ledger_trip(post_id,start_date,end_date,currency) VALUES (1,'2026-10-03','2026-10-05','JPY');
      INSERT INTO ledger_entry(id,post_id,spent_at,item,amount,currency,category,preparation,source_note) VALUES
        ('${ENTRY}',1,'2026-10-04T12:30','카레',1350,'JPY','식비',0,'카레 1350엔'),
        ('00000000-0000-4000-8000-000000000002',1,'2026-09-20T21:10','항공권',412000,'KRW','교통',0,NULL);`)
  })
  const entryRow = (id: string) => db.prepare('SELECT item,amount,currency,category,preparation,source_note FROM ledger_entry WHERE id = ?').get(id)

  it('read_ledger returns entries oldest first and per-currency totals with the trip currency first', () => {
    const ledger = call('read_ledger', { slug: 'private' }) as { currency: string; entries: { item: string; preparation: boolean }[]; totals: { currency: string; amount: number }[] }
    expect(ledger.currency).toBe('JPY')
    expect(ledger.entries.map((e) => e.item)).toEqual(['항공권', '카레'])
    expect(ledger.entries[0]!.preparation).toBe(false)
    expect(ledger.totals).toEqual([{ currency: 'JPY', amount: 1350 }, { currency: 'KRW', amount: 412000 }])
  })

  it('add_ledger_entry keeps the user words as source_note and rejects an amount that is not in them', () => {
    const added = call('add_ledger_entry', { slug: 'private', spent_at: '2026-10-05T15:00', item: '아이스크림', amount: 32000, currency: 'KRW', category: '식비', source_note: '아이스크림 3만 2천원' }) as { id: string }
    expect(entryRow(added.id)).toEqual({ item: '아이스크림', amount: 32000, currency: 'KRW', category: '식비', preparation: 0, source_note: '아이스크림 3만 2천원' })
    const count = () => db.prepare('SELECT COUNT(*) AS n FROM ledger_entry').get()
    const before = count()
    expect(() => call('add_ledger_entry', { slug: 'private', spent_at: '2026-10-05T15:00', amount: 980, currency: 'JPY', source_note: '편의점에서 아이스크림 샀어' })).toThrow('지어내지')
    expect(() => call('add_ledger_entry', { slug: 'private', spent_at: '2026-10-05T15:00', amount: 980, currency: 'JPY' })).toThrow('원문')
    expect(() => call('add_ledger_entry', { slug: 'private', spent_at: '2026-10-05T15:00', amount: 980, currency: 'JPY', source_note: '980엔', point_id: 11 })).toThrow('허용하지 않는')
    expect(() => call('add_ledger_entry', { slug: 'private', spent_at: '2026-13-05T15:00', amount: 980, currency: 'JPY', source_note: '980엔' })).toThrow('소비 일시')
    expect(count()).toEqual(before)
  })

  it('update_ledger_entry changes only the given fields, keeps source_note, and guards amount changes', () => {
    call('update_ledger_entry', { slug: 'private', id: ENTRY, category: '기타', user_request: '카레는 기타로 바꿔줘' })
    expect(entryRow(ENTRY)).toEqual({ item: '카레', amount: 1350, currency: 'JPY', category: '기타', preparation: 0, source_note: '카레 1350엔' })
    expect(() => call('update_ledger_entry', { slug: 'private', id: ENTRY, amount: 1500, user_request: '카레 금액 고쳐줘' })).toThrow('지어내지')
    call('update_ledger_entry', { slug: 'private', id: ENTRY, amount: 1500, preparation: true, user_request: '카레 1,500엔이었어. 준비에도 넣어줘' })
    expect(entryRow(ENTRY)).toEqual({ item: '카레', amount: 1500, currency: 'JPY', category: '기타', preparation: 1, source_note: '카레 1350엔' })
    expect(() => call('update_ledger_entry', { slug: 'other', id: ENTRY, category: '식비', user_request: '식비로' })).toThrow('찾을 수 없습니다')
  })

  it('reads amounts written with commas, decimals and Korean units', () => {
    expect([...amountsIn('라멘 1,100엔, 맥주 2.5달러')]).toEqual(expect.arrayContaining([1100, 2.5]))
    expect(amountsIn('숙소 12만원').has(120000)).toBe(true)
    expect(amountsIn('3만 500원').has(30500)).toBe(true)
    expect(amountsIn('1.5만원').has(15000)).toBe(true)
  })
})

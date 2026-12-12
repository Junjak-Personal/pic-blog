import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'

let handle: Database.Database | null = null

/** E2E 시드(tests/e2e/seed.ts)도 이 값으로 DB 를 만든다 — 스키마를 두 벌 두지 않으려고 export 한다. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS post (
  id             INTEGER PRIMARY KEY,
  slug           TEXT NOT NULL UNIQUE,
  title          TEXT NOT NULL,
  summary        TEXT,
  cover_photo_id INTEGER REFERENCES photo(id),
  started_at     TEXT,
  ended_at       TEXT,
  is_public      INTEGER NOT NULL DEFAULT 0,
  -- 이 기록을 묶을 때 쓴 클러스터 반경(m). 편집 화면에서 「현재 50m」 를 보여주고
  -- 재클러스터링 기준으로 쓴다. 업로드 이전 기록은 NULL 이다.
  cluster_radius INTEGER,
  -- 일차별 경계(다음 날 끝나는 시각)와 공백 기준. JSON 배열 — shared/utils/trip-day.ts 가 SSOT.
  -- 지정한 일차만 담는다. 빈 배열 = 모든 일차가 자정 경계 · 90분 공백.
  day_settings   TEXT NOT NULL DEFAULT '[]',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS point (
  id            INTEGER PRIMARY KEY,
  post_id       INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  lat           REAL NOT NULL,
  lng           REAL NOT NULL,
  title         TEXT,
  body          TEXT,
  tags          TEXT NOT NULL DEFAULT '[]',
  first_shot_at TEXT,
  order_index   INTEGER NOT NULL,
  -- 이 포인트의 대표 썸네일(지도 마커 · 편집 목록). NULL 이면 첫 사진을 쓴다.
  -- 🔴 일부러 REFERENCES 를 걸지 않았다. FK 를 걸면 사진을 지울 때마다 세 곳에서
  --    「먼저 대표를 옮기고 나서 지운다」 순서를 지켜야 하고, 한 곳만 놓쳐도
  --    트랜잭션 전체가 FOREIGN KEY constraint 로 죽는다 (post.cover_photo_id 가 실제로 그랬다).
  --    지운 사진을 가리키게 되어도 화면은 첫 사진으로 되돌아갈 뿐이고,
  --    regroup·photos DELETE 가 그 자리에서 NULL 로 되돌린다.
  cover_photo_id INTEGER,
  -- 기타 정보. tags 와 같은 JSON 배열 문자열이다 (shared/utils/extras.ts 가 SSOT).
  --   links    [{ label, url }]        — 구글 지도 등
  --   expenses [{ item, amount, currency }]
  links          TEXT NOT NULL DEFAULT '[]',
  expenses       TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS photo (
  id           INTEGER PRIMARY KEY,
  point_id     INTEGER NOT NULL REFERENCES point(id) ON DELETE CASCADE,
  display_path TEXT NOT NULL,
  thumb_path   TEXT NOT NULL,
  w            INTEGER NOT NULL,
  h            INTEGER NOT NULL,
  lat          REAL NOT NULL,
  lng          REAL NOT NULL,
  shot_at      TEXT,
  camera       TEXT,
  f_number     REAL,
  exposure     TEXT,
  iso          INTEGER,
  order_index  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ledger_trip (
  post_id INTEGER PRIMARY KEY REFERENCES post(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL, currency TEXT NOT NULL,
  converted_krw REAL, converted_count INTEGER
);
CREATE TABLE IF NOT EXISTS ledger_entry (
  id TEXT PRIMARY KEY NOT NULL,
  post_id INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  spent_at TEXT NOT NULL, item TEXT NOT NULL, amount REAL NOT NULL,
  currency TEXT NOT NULL, category TEXT NOT NULL, preparation INTEGER NOT NULL DEFAULT 0,
  point_id INTEGER REFERENCES point(id) ON DELETE SET NULL,
  source_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_ledger_post ON ledger_entry(post_id, spent_at);
CREATE INDEX IF NOT EXISTS idx_ledger_point ON ledger_entry(point_id);

CREATE INDEX IF NOT EXISTS idx_point_post  ON point(post_id, order_index);
CREATE INDEX IF NOT EXISTS idx_photo_point ON photo(point_id, order_index);
`

export function dataDir() {
  return resolve(useRuntimeConfig().dataDir)
}

export function photosDir() {
  return join(dataDir(), 'photos')
}

/**
 * 이미 만들어진 테이블에 열을 더한다.
 * CREATE TABLE IF NOT EXISTS 는 기존 테이블을 손대지 않으므로, 스키마에 열을 추가해도
 * 운영 DB 에는 반영되지 않는다. 여기서 한 번 더 맞춘다 — 있으면 아무 일도 하지 않는다.
 */
function addColumnIfMissing(db: Database.Database, table: string, column: string, decl: string) {
  const cols = db.prepare<[], { name: string }>(`PRAGMA table_info(${table})`).all()
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${decl}`)
  }
}

export function useDb() {
  if (handle) return handle

  const dir = dataDir()
  mkdirSync(dir, { recursive: true })
  mkdirSync(photosDir(), { recursive: true })

  const db = new Database(join(dir, 'pic-blog.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  addColumnIfMissing(db, 'ledger_entry', 'source_note', 'TEXT')
  addColumnIfMissing(db, 'ledger_trip', 'converted_krw', 'REAL')
  addColumnIfMissing(db, 'ledger_trip', 'converted_count', 'INTEGER')
  addColumnIfMissing(db, 'post', 'cluster_radius', 'INTEGER')
  addColumnIfMissing(db, 'post', 'day_settings', `TEXT NOT NULL DEFAULT '[]'`)
  addColumnIfMissing(db, 'point', 'cover_photo_id', 'INTEGER')
  addColumnIfMissing(db, 'point', 'links', `TEXT NOT NULL DEFAULT '[]'`)
  addColumnIfMissing(db, 'point', 'expenses', `TEXT NOT NULL DEFAULT '[]'`)

  handle = db

  /*
   * 이미 쌓여 있는 「지정 없음」(NULL)을 각 포인트의 첫 사진으로 메운다.
   * 🔴 화면은 하나도 안 바뀐다 — 읽는 쪽이 이미 NULL 을 첫 사진으로 되짚고 있었다.
   *    저장된 값이 화면과 같아질 뿐이라 몇 번을 돌려도 안전하고, 그래서 부팅마다 돌린다.
   *    (handle 을 먼저 세운 뒤에 부른다 — fillPointCovers 가 useDb() 를 다시 부른다.)
   */
  fillPointCovers()

  return db
}

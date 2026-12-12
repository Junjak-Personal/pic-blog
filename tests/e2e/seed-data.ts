/** E2E 시드가 만드는 기록 — seed.ts 와 spec 이 같이 읽는다. 부수 효과가 없어야 spec 이 import 할 수 있다. */
export const SEED = {
  public: { id: 1, slug: 'e2e-public', title: 'E2E 공개 기록', photoId: 1 },
  private: { id: 2, slug: 'e2e-private', title: 'E2E 비공개 기록', photoId: 2 },
  /** 로그인 spec 이 제목을 고치는 기록 — 다른 spec 이 보는 기록을 건드리지 않으려고 따로 둔다 */
  editable: { id: 3, slug: 'e2e-editable', title: 'E2E 편집용 기록', photoId: 3 },
  /**
   * 일차 경계 spec 전용 — 같은 자리에서 8/22 23:50 · 8/23 00:20 · 8/23 10:00.
   * 기본(자정 · 90분)으로는 포인트 3개, 1일차 끝을 02:00 으로 미루면 앞의 둘이 붙어 2개다.
   */
  days: { id: 4, slug: 'e2e-days', title: 'E2E 일차 경계 기록', photoId: 4 },
  /** 가계부 spec 전용 — 여행 10/3~10/5, 기본 통화 엔. 사진 id 는 days(4~6) 다음인 7 */
  ledger: { id: 5, slug: 'e2e-ledger', title: 'E2E 여행 가계부', photoId: 7 },
} as const

export const LEDGER_TRIP = { start_date: '2026-10-03', end_date: '2026-10-05', currency: 'JPY' } as const

/**
 * 여행 전 준비 지출 1건(원), 여행 중 원·엔 섞인 날 1일, 여행 중인데 「준비」로도 표시한 소비 1건.
 * 합계: 엔 26,500 · 원 416,500 · 5건.
 */
export const LEDGER_ENTRIES = [
  { id: '00000000-0000-4000-8000-000000000001', spent_at: '2026-09-20T21:10', item: '왕복 항공권', amount: 412000, currency: 'KRW', category: '교통', preparation: 0 },
  { id: '00000000-0000-4000-8000-000000000002', spent_at: '2026-10-03T09:40', item: '공항 김밥', amount: 4500, currency: 'KRW', category: '식비', preparation: 0 },
  { id: '00000000-0000-4000-8000-000000000003', spent_at: '2026-10-03T19:10', item: '료칸 1박', amount: 24800, currency: 'JPY', category: '숙박', preparation: 0 },
  { id: '00000000-0000-4000-8000-000000000004', spent_at: '2026-10-04T08:15', item: '교통 패스', amount: 350, currency: 'JPY', category: '교통', preparation: 1 },
  { id: '00000000-0000-4000-8000-000000000005', spent_at: '2026-10-05T12:30', item: '카레', amount: 1350, currency: 'JPY', category: '식비', preparation: 0 },
] as const

/** SEED.days 의 사진 촬영 시각 — 포인트도 이 순서로 하나씩이다 (기본 규칙으로 묶은 결과) */
export const DAYS_SHOTS = ['2026-08-22T23:50:00', '2026-08-23T00:20:00', '2026-08-23T10:00:00'] as const

export type SeedPost = (typeof SEED)[keyof typeof SEED]

export const photoPath = (post: SeedPost, variant: 'display' | 'thumb') =>
  `/photos/${post.slug}/${post.photoId}_${variant}.jpg`

/**
 * E2E 서버 전용 편집 비밀번호. 🔴 운영·로컬의 실제 비밀번호가 아니다 — 저장소가 공개라서
 * 실제 값은 여기 절대 적지 않는다. playwright.config 가 아래 해시를 E2E 서버에만 넣는다.
 * 해시: `node scripts/hash-password.mjs '<EDITOR_PASSWORD>'`
 */
export const EDITOR_PASSWORD = 'e2e-only-password-not-real'
export const EDITOR_PASSWORD_HASH =
  '$scrypt$n=16384,r=8,p=1$PsJhxIzID4ka1EGBqt/VaQ$LKluW/+jSs3kg8BJc0Gw3PaGNCT2RG3kZTf9tE/8aGNP9daw001Vnfc0jVBBWBY7YECb78SWsPF6Va2AmImPNw'

import { expect, test, type Page } from '@playwright/test'
import { login } from './login.ts'
import { SEED } from './seed-data.ts'

/**
 * 여행 가계부 — 묶음 순서·「준비」 규칙·통화별 합계·저장 흐름.
 * 시드: SEED.ledger (seed-data.ts 의 LEDGER_ENTRIES). 마지막 테스트가 소비를 하나 더하므로 순서대로 돈다.
 */
test.describe.configure({ mode: 'serial' })

const tripUrl = `/editor/ledger/${SEED.ledger.slug}`
const group = (page: Page, heading: string) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 3, name: heading, exact: true }) })

test.beforeEach(async ({ page }) => {
  await login(page)
})

test('여행 목록 카드는 기본 통화 합계 한 줄과 다른 통화 수, 건수를 보여 준다', async ({ page }) => {
  await page.goto('/editor/ledger')
  const card = page.getByRole('link', { name: new RegExp(SEED.ledger.title) })
  // 통화가 몇 개든 금액은 한 줄 — 엔(기본 통화) 합계 + 「외 1개 통화」
  await expect(card.getByTestId(/^ledger-trip-amount-/)).toHaveText(/^26,500엔\s*\+1외 1개 통화$/)
  await expect(card).not.toContainText('416,500원')
  await expect(card).toContainText('5건')
})

test('전체 보기는 「준비」 묶음 다음에 일차 순서로 쌓고, 합계는 통화마다 한 줄이다', async ({ page }) => {
  await page.goto(tripUrl)
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([
    '준비',
    '1일차 · 10/3 토',
    '2일차 · 10/4 일',
    '3일차 · 10/5 월',
    '통화별 지출',
    '카테고리별 지출',
    '일자별 지출',
  ])
  // 기본 통화(엔)가 먼저, 원이 다음 줄
  await expect(page.locator('.summary .totals > span')).toHaveText(['26,500엔', '416,500원'])

  // 여행 전 소비만 「준비」에 모이고, 날짜가 함께 보인다
  const prep = group(page, '준비')
  await expect(prep.getByRole('button')).toHaveCount(1)
  await expect(prep).toContainText('왕복 항공권')
  await expect(prep).toContainText('09.20 21:10')

  // 여행 중에 「준비」로도 표시한 소비는 그날 묶음에 남는다
  await expect(group(page, '2일차 · 10/4 일')).toContainText('교통 패스')
  // 한 날에 원·엔이 섞이면 묶음 합계도 두 줄이다
  await expect(group(page, '1일차 · 10/3 토').locator('.totals > span')).toHaveText(['24,800엔', '4,500원'])
})

test('준비 탭은 여행 전 소비와 「준비」로 표시한 소비를 한 묶음으로 보여 준다', async ({ page }) => {
  await page.goto(tripUrl)
  await page.getByTestId('ledger-day-open-prep').click()
  await expect(page.locator('.day-group h3')).toHaveText(['준비'])
  const entries = group(page, '준비').getByRole('button')
  await expect(entries).toHaveCount(2)
  await expect(entries.nth(0)).toContainText('왕복 항공권')
  await expect(entries.nth(1)).toContainText('교통 패스')
})

test('요약 머리는 보기마다 「… 지출 내역 N건」이고, 전체 아래 일차별 막대를 누르면 그날로 간다', async ({ page }) => {
  await page.goto(tripUrl)
  await expect(page.getByTestId('ledger-summary-label')).toHaveText(/^전체 지출 내역\s*5건$/)

  // 막대는 기본 통화(엔)만 센다. 같은 날의 원은 막대 밖에 따로 적는다.
  const chart = page.getByTestId('ledger-daily-chart')
  await expect(chart.locator('.bar-value')).toHaveText(['24,800엔', '350엔', '1,350엔'])
  await expect(chart).toContainText('막대에 넣지 않은 다른 통화: 4,500원')

  await page.getByTestId('ledger-daily-bar-2026-10-04').click()
  await expect(page.getByTestId('ledger-summary-label')).toHaveText(/^10\/04 \(일\) 지출 내역\s*1건$/)
  await expect(page.getByTestId('ledger-daily-chart')).toHaveCount(0)

  await page.getByTestId('ledger-day-open-prep').click()
  await expect(page.getByTestId('ledger-summary-label')).toHaveText(/^준비 지출 내역\s*2건$/)
})

test('모바일에서는 「소비 추가」가 하단에 고정된다', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto(tripUrl)
  await expect(page.getByTestId('ledger-entry-add-bottom')).toBeVisible()
  await expect(page.getByTestId('ledger-entry-add')).toBeHidden()
})

test('지출 분석은 목록 아래 통화별 → 카테고리별 → 일자별 순이고, 날짜·준비 보기에도 있다(일자별 제외)', async ({ page }) => {
  await page.goto(tripUrl)
  const analysis = page.getByTestId('ledger-analysis')
  await expect(analysis.getByRole('heading', { level: 3 })).toHaveText(['통화별 지출', '카테고리별 지출', '일자별 지출'])
  // 통화마다 합계와 건수 — 기본 통화(엔)가 먼저
  await expect(page.getByTestId('ledger-by-currency').locator('li')).toHaveText([/^엔.*26,500엔\s*3건$/, /^원.*416,500원\s*2건$/])
  // 목록(마지막 날 묶음)보다 아래에 있다
  const listBottom = (await group(page, '3일차 · 10/5 월').boundingBox())!.y
  expect((await analysis.boundingBox())!.y).toBeGreaterThan(listBottom)

  await page.getByTestId('ledger-day-open-2026-10-03').click()
  await expect(analysis.getByRole('heading', { level: 3 })).toHaveText(['통화별 지출', '카테고리별 지출'])
  await expect(page.getByTestId('ledger-by-currency').locator('li')).toHaveText([/24,800엔\s*1건$/, /4,500원\s*1건$/])

  await page.getByTestId('ledger-day-open-prep').click()
  await expect(analysis.getByRole('heading', { level: 3 })).toHaveText(['통화별 지출', '카테고리별 지출'])
})

test('추가한 소비는 오래된 순 자리에 들어가고, 포커스를 받고, 새로고침 뒤에도 남는다', async ({ page }) => {
  await page.goto(tripUrl)
  await page.getByTestId('ledger-entry-add').click()
  await page.getByTestId('ledger-amount-input').fill('980')
  await page.getByTestId('ledger-item-input').fill('E2E 아이스크림')
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/entries/'))
  await page.getByTestId('ledger-entry-save').click()
  expect((await saved).status()).toBe(200)

  // 오늘이 여행 뒤라 기본 날짜는 마지막 날(10/5)이다
  const entry = group(page, '3일차 · 10/5 월').getByRole('button', { name: /E2E 아이스크림/ })
  await expect(entry).toBeFocused()

  await page.reload()
  await expect(group(page, '3일차 · 10/5 월').getByRole('button', { name: /E2E 아이스크림/ })).toBeVisible()
  await expect(page.locator('.summary .totals > span')).toHaveText(['27,480엔', '416,500원'])
})

test('소비 추가·수정은 따로 된 페이지이고, 저장·취소하면 보던 날 보기로 돌아온다', async ({ page }) => {
  await page.goto(tripUrl)
  await page.getByTestId('ledger-day-open-2026-10-04').click()
  await expect(page).toHaveURL(/\?day=2026-10-04$/)

  // 추가: 시트가 아니라 페이지로 가고, 날짜는 보던 날이다
  await page.getByTestId('ledger-entry-add').click()
  await expect(page).toHaveURL(new RegExp(`/editor/ledger/${SEED.ledger.slug}/entry\\?day=2026-10-04$`))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('ledger-datetime-open')).toContainText('2026.10.04')
  await page.getByTestId('ledger-entry-cancel').click()
  await expect(page).toHaveURL(/\?day=2026-10-04$/)
  await expect(page.getByTestId('ledger-summary-label')).toHaveText(/^10\/04 \(일\) 지출 내역\s*1건$/)

  // 수정: 고치고 저장하면 그날 보기로 돌아와 알림과 포커스를 받는다
  await page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000004').click()
  await expect(page.getByRole('heading', { level: 1, name: '소비 수정' })).toBeVisible()
  await expect(page.getByTestId('ledger-item-input')).toHaveValue('교통 패스')
  await page.getByTestId('ledger-item-input').fill('교통 패스 2일권')
  await page.getByTestId('ledger-entry-save').click()
  await expect(page).toHaveURL(/\?day=2026-10-04$/)
  await expect(page.getByRole('status').filter({ hasText: '소비를 저장했습니다.' })).toBeVisible()
  await expect(page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000004')).toBeFocused()
  await expect(page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000004')).toContainText('교통 패스 2일권')
})

test('원화 환산 합계는 사람이 넣은 값만 쓰고, 그 뒤로 금액만 바뀌어도 알려 준다', async ({ page }) => {
  await page.goto(tripUrl)
  await expect(page.getByTestId('ledger-converted')).toHaveCount(0)
  await page.getByTestId('ledger-convert-edit').click()
  await page.getByTestId('ledger-convert-input').fill('650000')
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().endsWith(`/api/ledgers/${SEED.ledger.slug}`))
  await page.getByTestId('ledger-convert-save').click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByTestId('ledger-converted')).toHaveText('650,000원')
  await expect(page.getByText('넣은 뒤로 소비가 바뀌었습니다')).toHaveCount(0)

  // 목록 카드는 통화별 합계 대신 환산 합계를 보여 준다
  await page.goto('/editor/ledger')
  const card = page.getByRole('link', { name: new RegExp(SEED.ledger.title) })
  await expect(card.getByTestId(/^ledger-trip-amount-/)).toHaveText('650,000원')
  await expect(card).toContainText('6건 · 원화 환산')

  // 건수는 그대로 두고 금액만 고쳐도(카레 1,350 → 1,400엔) 바뀌었다고 알린다
  await page.goto(tripUrl)
  await page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000005').click()
  await page.getByTestId('ledger-amount-input').fill('1400')
  await page.getByTestId('ledger-entry-save').click()
  await expect(page.getByText('넣은 뒤로 소비가 바뀌었습니다. 넣을 때는 6건이었습니다.')).toBeVisible()
  await expect(page.getByTestId('ledger-converted')).toHaveText('650,000원')
  await page.goto('/editor/ledger')
  await expect(page.getByRole('link', { name: new RegExp(SEED.ledger.title) })).toContainText('6건 · 환산 뒤 바뀜')

  // 다시 넣으면 지금 모양이 기준이 되어 안내가 사라진다
  await page.goto(tripUrl)
  await page.getByTestId('ledger-convert-edit').click()
  await page.getByTestId('ledger-convert-input').fill('652000')
  await page.getByTestId('ledger-convert-save').click()
  await expect(page.getByTestId('ledger-converted')).toHaveText('652,000원')
  await expect(page.getByText('넣은 뒤로 소비가 바뀌었습니다')).toHaveCount(0)

  // 칸을 비우고 저장하면 지워지고, 목록은 다시 기본 통화 합계로 돌아간다
  await page.getByTestId('ledger-convert-edit').click()
  await page.getByTestId('ledger-convert-input').fill('')
  await page.getByTestId('ledger-convert-save').click()
  await expect(page.getByTestId('ledger-converted')).toHaveCount(0)
  await page.goto('/editor/ledger')
  await expect(page.getByRole('link', { name: new RegExp(SEED.ledger.title) }).getByTestId(/^ledger-trip-amount-/)).toHaveText(/^27,530엔/)
})

test('일차 칩도 통화가 섞이면 기본 통화 합계에 「+N」 배지를 붙인다', async ({ page }) => {
  await page.goto(tripUrl)
  // 10/3 은 료칸(엔)과 공항 김밥(원)이 섞인 날이다
  await expect(page.locator('.day-chip').filter({ has: page.getByTestId('ledger-day-open-2026-10-03') }).locator('.day-total'))
    .toHaveText(/^24,800엔\s*\+1외 1개 통화$/)
})

test('가계부 머리의 ‹ 는 로고 대신 한 단계 위(여행 → 여행 목록 → 기록 관리)로 간다', async ({ page }) => {
  await page.goto(tripUrl)
  await page.getByRole('button', { name: '여행 목록으로' }).click()
  await expect(page).toHaveURL(/\/editor\/ledger$/)
  await page.getByRole('button', { name: '기록 관리로' }).click()
  await expect(page).toHaveURL(/\/editor$/)
})

test('좁은 화면에서는 저장·취소와 날짜의 취소·적용이 하단 CTA 에 있고, 그 버튼으로 저장된다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(tripUrl)
  await page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000003').click()
  await expect(page.getByTestId('ledger-entry-save')).toBeHidden()
  await expect(page.getByTestId('ledger-entry-save-bottom')).toBeVisible()

  await page.getByTestId('ledger-datetime-open').click()
  await expect(page.getByTestId('ledger-date-apply')).toBeHidden()
  await page.getByTestId('ledger-date-apply-bottom').click()
  await expect(page.getByTestId('ledger-entry-save-bottom')).toBeVisible()

  await page.getByTestId('ledger-item-input').fill('료칸 1박 (조식)')
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/entries/'))
  await page.getByTestId('ledger-entry-save-bottom').click()
  expect((await saved).status()).toBe(200)
  await expect(page.getByTestId('ledger-entry-edit-00000000-0000-4000-8000-000000000003')).toContainText('료칸 1박 (조식)')
})

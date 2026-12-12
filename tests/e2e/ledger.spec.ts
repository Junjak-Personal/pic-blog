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

test('여행 목록 카드에 통화별 합계와 건수가 보인다', async ({ page }) => {
  await page.goto('/editor/ledger')
  const card = page.getByRole('link', { name: new RegExp(SEED.ledger.title) })
  await expect(card).toContainText('26,500엔')
  await expect(card).toContainText('416,500원')
  await expect(card).toContainText('5건')
})

test('전체 보기는 「준비」 묶음 다음에 일차 순서로 쌓고, 합계는 통화마다 한 줄이다', async ({ page }) => {
  await page.goto(tripUrl)
  await expect(page.getByRole('heading', { level: 3 })).toHaveText([
    '준비',
    '1일차 · 10/3 토',
    '2일차 · 10/4 일',
    '3일차 · 10/5 월',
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
  await expect(page.getByRole('heading', { level: 3 })).toHaveText(['준비'])
  const entries = group(page, '준비').getByRole('button')
  await expect(entries).toHaveCount(2)
  await expect(entries.nth(0)).toContainText('왕복 항공권')
  await expect(entries.nth(1)).toContainText('교통 패스')
})

test('모바일에서는 「소비 추가」가 하단에 고정되고 카테고리 막대는 접혀 있다', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 })
  await page.goto(tripUrl)
  await expect(page.getByTestId('ledger-entry-add-bottom')).toBeVisible()
  await expect(page.getByTestId('ledger-entry-add')).toBeHidden()
  await expect(page.locator('details.breakdown')).not.toHaveAttribute('open', '')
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

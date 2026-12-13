import { expect, test, type Page } from '@playwright/test'
import { login } from './login.ts'
import { SEED } from './seed-data.ts'

/**
 * 화면마다 달라지던 상단바 높이와 하단 CTA 를 한 값으로 묶어 두는 검사. 데이터는 바꾸지 않는다.
 * 상단바는 tokens.css 의 --topbar-h(60px) / --topbar-h-sm(56px, ≤900px) 이다. Chromium 에는 상태바 인셋이 없어 0 이다.
 */
const PAGES = [
  '/',
  `/p/${SEED.public.slug}`,
  '/editor',
  '/editor/ledger',
  `/editor/ledger/${SEED.ledger.slug}`,
  `/editor/ledger/${SEED.ledger.slug}/entry`,
  `/editor/${SEED.editable.slug}`,
  '/editor/new',
  `/editor/add/${SEED.editable.slug}`,
  `/editor/organize/${SEED.editable.slug}`,
  '/editor/ai',
]
const VIEWPORTS = [
  { width: 1280, height: 800, topbar: 60 },
  { width: 800, height: 900, topbar: 56 },
  { width: 390, height: 844, topbar: 56 },
]
const CTA_PAGES = [
  `/editor/ledger/${SEED.ledger.slug}`,
  `/editor/ledger/${SEED.ledger.slug}/entry`,
  '/editor/new',
  `/editor/${SEED.editable.slug}`,
]

test.beforeEach(async ({ page }) => {
  test.setTimeout(120_000)
  await login(page)
})

async function open(page: Page, path: string) {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expect(page.locator('header').filter({ visible: true }).first(), path).toBeVisible()
  // 상단바가 보인 뒤 레이아웃이 가라앉을 때까지 한 프레임 쉰다
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
}

for (const vp of VIEWPORTS) {
  test(`상단바 높이는 모든 화면에서 ${vp.topbar}px 이다 (${vp.width}px 폭)`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    const found: Record<string, string> = {}
    for (const path of PAGES) {
      await open(page, path)
      // 화면의 첫 <header> 가 상단바다 (본문 안 요약 머리는 그 뒤에 온다)
      const box = await page.locator('header').filter({ visible: true }).first().boundingBox()
      found[path] = box ? `y=${Math.round(box.y)} h=${Math.round(box.height * 10) / 10}` : '없음'
    }
    expect(found).toEqual(Object.fromEntries(PAGES.map(path => [path, `y=0 h=${vp.topbar}`])))
  })
}

test('하단 CTA 바와 그 안의 버튼은 모든 화면에서 같은 모양이다 (390px 폭)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const bars: Record<string, number> = {}
  const buttons: Record<string, string[]> = {}
  for (const path of CTA_PAGES) {
    await open(page, path)
    const cta = page.locator('.cta').filter({ visible: true }).first()
    await expect(cta, path).toBeVisible()
    bars[path] = Math.round(((await cta.boundingBox())?.height ?? 0) * 10) / 10
    buttons[path] = await cta.locator('.row > *').evaluateAll(list => list.map((el) => {
      const s = getComputedStyle(el)
      return [Math.round(el.getBoundingClientRect().height * 10) / 10, s.fontSize, s.fontWeight, s.borderRadius, s.paddingLeft].join(' ')
    }))
  }
  const barHeights = new Set(Object.values(bars))
  expect(barHeights.size, `CTA 바 높이가 화면마다 다르다: ${JSON.stringify(bars)}`).toBe(1)
  const shapes = new Set(Object.values(buttons).flat())
  expect(shapes.size, `CTA 버튼 모양이 화면마다 다르다: ${JSON.stringify(buttons)}`).toBe(1)
  expect([...shapes][0]!.split(' ')[0]).toBe('44')
})

<script setup lang="ts">
/**
 * 소비 추가·수정 — 페이지 한 장.
 *
 * 예전에는 가계부 위에 뜨는 바텀시트였다. 시트는 body 로 나간 position: fixed 상자라
 * editor 레이아웃의 키보드 처리(--vvh 로 셸 줄이기 · WebKit 이 민 문서 되돌리기)를 받지
 * 못했고, 폰에서 금액·사용처를 칠 때와 날짜를 고를 때 화면이 흔들렸다.
 * 다른 편집 화면처럼 셸 안의 한 칸으로 두면 같은 처리를 그대로 받는다.
 *
 * 주소: /editor/ledger/<slug>/entry            새 소비 (?day= 가계부에서 보던 날 · prep · all)
 *       /editor/ledger/<slug>/entry?id=<id>    수정
 * 저장하면 가계부로 돌아가며 ?day=(보던 날)와 ?saved=(방금 저장한 줄)를 넘긴다.
 */
import { NumberFieldRoot, NumberFieldInput, CheckboxRoot, CheckboxIndicator } from 'reka-ui'
import { Button as JdsButton, ChoiceGroup } from '@junjak-personal/design-system-vue'
import BottomCta from '~/components/BottomCta.vue'
import { expenseCategories, type LedgerEntry } from '#shared/utils/ledger'
import { DEFAULT_CURRENCY, MAX_AMOUNT, MAX_ITEM, type CurrencyCode } from '#shared/utils/extras'
import { formatDateTime, localIso } from '#shared/utils/format'

import { Icon, type IconifyIcon } from '@iconify/vue'
import food from '@iconify-icons/material-symbols/restaurant'
import transport from '@iconify-icons/material-symbols/directions-bus-outline'
import shopping from '@iconify-icons/material-symbols/shopping-bag-outline'
import lodging from '@iconify-icons/material-symbols/hotel-outline'
import sights from '@iconify-icons/material-symbols/museum-outline'
import other from '@iconify-icons/material-symbols/category-outline'
import unclassified from '@iconify-icons/material-symbols/label-off-outline'
import check from '@iconify-icons/material-symbols/check'
import dateRange from '@iconify-icons/material-symbols/date-range-outline'
import next from '@iconify-icons/material-symbols/chevron-right'

type Category = LedgerEntry['category']
const categoryIcons = {
  식비: food, 교통: transport, 쇼핑: shopping, 숙박: lodging, 관광: sights, 기타: other, 미분류: unclassified,
} satisfies Record<Category, IconifyIcon>
const categoryOptions = expenseCategories.map(value => ({ value, label: value, icon: categoryIcons[value] }))

definePageMeta({ layout: 'editor', key: route => route.fullPath })
const route = useRoute()
const slug = String(route.params.slug)
const endpoint = `/api/ledgers/${encodeURIComponent(slug)}` as const
/** 가계부에서 보던 보기 — 'all' · 'prep' · 'YYYY-MM-DD'. 돌아갈 때 그대로 돌려준다. */
const view = typeof route.query.day === 'string' && route.query.day ? route.query.day : 'all'
const editId = typeof route.query.id === 'string' ? route.query.id : ''
const { data, status } = await useFetch(endpoint)

const existing = computed(() => editId ? data.value?.entries.find(e => e.id === editId) : undefined)
const title = computed(() => choosingDate.value ? '날짜와 시간' : editId ? '소비 수정' : '소비 추가')
const form = ref<LedgerEntry>(initialForm())
const amount = ref<number | undefined>(existing.value?.amount)
const choosingDate = ref(false)
const busy = ref(false)
const error = ref('')
const pageTitle = useTemplateRef('pageTitle')
const dateButton = useTemplateRef('dateButton')
const backTo = computed(() => tripUrl(view))
useHead({ title: () => `${title.value} — 여행 가계부` })

function tripUrl(day: string, saved?: string) {
  const query = new URLSearchParams()
  if (day !== 'all') query.set('day', day)
  if (saved) query.set('saved', saved)
  const qs = query.toString()
  return `/editor/ledger/${encodeURIComponent(slug)}${qs ? '?' + qs : ''}`
}
/** 새 소비의 날짜: 보던 날이 있으면 그날, 전체에서 오늘이 여행 뒤면 마지막 날, 아니면 오늘. 시각은 지금. */
function initialForm(): LedgerEntry {
  if (existing.value) return { ...existing.value }
  const now = localIso(Date.now()).slice(0, 16)
  const trip = data.value?.trip
  const today = now.slice(0, 10)
  const end = trip?.end_date
  const day = view === 'all' || view === 'prep' ? (view === 'all' && end && today > end ? end : today) : view
  const currency: CurrencyCode = trip?.currency ?? DEFAULT_CURRENCY
  return {
    id: crypto.randomUUID(), item: '', amount: 0, currency, category: '미분류',
    spent_at: day + now.slice(10), preparation: Number(view === 'prep'), point_id: null,
  }
}
async function openDate() {
  choosingDate.value = true
  await nextTick()
  pageTitle.value?.focus()
}
async function closeDate() {
  choosingDate.value = false
  await nextTick()
  dateButton.value?.focus()
}
async function save() {
  await nextTick()
  if (busy.value) return
  if (amount.value === undefined || !Number.isFinite(amount.value)) {
    error.value = '금액을 입력해 주세요.'
    return
  }
  busy.value = true
  error.value = ''
  const e = form.value
  try {
    await $fetch(`${endpoint}/entries/${e.id}`, { method: 'PUT', body: { ...e, amount: amount.value } })
    // 날짜 보기에서 다른 날로 옮겼으면 그날 보기로 간다 — 방금 저장한 줄이 보여야 한다.
    const day = e.spent_at.slice(0, 10)
    const prep = day < (data.value?.trip.start_date ?? '')
    const stay = view === 'all' || (view === 'prep' && (e.preparation || prep))
    await navigateTo(tripUrl(stay ? view : prep ? 'prep' : day, e.id), { replace: true })
  } catch {
    error.value = '소비를 저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="entry-page" data-ledger-theme data-jds-theme="dark">
    <header class="entry-head">
      <AppBack v-if="!choosingDate" always :fallback="backTo" label="가계부로" data-testid="ledger-entry-back" />
      <h1 ref="pageTitle" tabindex="-1">{{ title }}</h1>
    </header>
    <main class="entry-main">
      <p v-if="status === 'pending' && !data" role="status">불러오는 중…</p>
      <p v-else-if="status === 'error' || (editId && data && !existing)" role="alert">
        소비를 불러오지 못했습니다. <NuxtLink :to="backTo" class="btn outline">가계부로</NuxtLink>
      </p>
      <template v-else-if="data">
        <LedgerDateTime v-if="choosingDate" v-model="form.spent_at" :trip-start="data.trip.start_date" :trip-end="data.trip.end_date" @close="closeDate" />
        <form v-else id="ledger-entry-form" novalidate @submit.prevent="save">
          <div class="field">
            <label for="ledger-amount">금액</label>
            <NumberFieldRoot id="ledger-amount" v-model="amount" class="money" locale="ko-KR"
              :min="0" :max="MAX_AMOUNT" :step="0.01" :format-options="{ maximumFractionDigits: 2 }" disable-wheel-change>
              <NumberFieldInput class="input" required aria-required="true" placeholder="0" data-testid="ledger-amount-input" />
              <CurrencySelect v-model="form.currency" label="소비 통화" testid="ledger-currency-select" />
            </NumberFieldRoot>
          </div>
          <label class="field">사용처<input v-model.trim="form.item" class="input" :maxlength="MAX_ITEM" placeholder="예: 히다 우유" data-testid="ledger-item-input"></label>
          <div v-if="form.source_note" class="field">
            <span>원본 메모</span>
            <p class="source-note">{{ form.source_note }}</p>
          </div>
          <ChoiceGroup class="categories" name="ledger-category" label="카테고리" required
            :model-value="form.category" :options="categoryOptions"
            @update:model-value="value => { if (value) form.category = value }">
            <template #icon="{ option }"><Icon :icon="option.icon" aria-hidden="true" /></template>
          </ChoiceGroup>
          <button ref="dateButton" type="button" class="btn outline date" data-testid="ledger-datetime-open" @click="openDate">
            <span><Icon :icon="dateRange" aria-hidden="true" /> 날짜 · 시간</span><strong>{{ formatDateTime(form.spent_at) }} <Icon :icon="next" aria-hidden="true" /></strong>
          </button>
          <div class="check">
            <CheckboxRoot id="ledger-preparation" class="checkbox" :model-value="Boolean(form.preparation)"
              data-testid="ledger-preparation-check" @update:model-value="form.preparation = Number($event === true)">
              <CheckboxIndicator><Icon :icon="check" aria-hidden="true" /></CheckboxIndicator>
            </CheckboxRoot>
            <label for="ledger-preparation">준비 탭에도 표시</label>
          </div>
          <p v-if="error" role="alert">{{ error }}</p>
          <div class="dialog-actions inline-actions">
            <NuxtLink :to="backTo" replace class="btn outline foot" data-testid="ledger-entry-cancel">취소</NuxtLink>
            <JdsButton type="submit" class="btn primary foot" :disabled="busy" data-testid="ledger-entry-save">저장</JdsButton>
          </div>
        </form>
      </template>
    </main>
    <!-- 좁은 화면: 저장·취소는 엄지가 닿는 아래에. 날짜 화면은 LedgerDateTime 이 제 CTA 를 낸다 -->
    <BottomCta v-if="data && !choosingDate && !(editId && !existing)">
      <NuxtLink :to="backTo" replace class="btn outline" data-testid="ledger-entry-cancel-bottom">취소</NuxtLink>
      <button type="submit" form="ledger-entry-form" class="btn primary" :disabled="busy" data-testid="ledger-entry-save-bottom">저장</button>
    </BottomCta>
  </div>
</template>

<style scoped>
/* editor 셸 규칙: 페이지는 넘치지 않고, 본문 한 칸만 굴러간다 (layouts/editor.vue) */
.entry-page { position: relative; display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: hidden; color: var(--ink); }
.entry-head {
  display: flex; align-items: center; gap: var(--radius-sm);
  min-height: var(--topbar-h); padding: 0 var(--topbar-x); border-bottom: thin solid var(--hair);
}
.entry-head h1 { margin: 0; font-size: var(--fs-xl); }
.entry-head h1:focus { outline: none; }
.entry-main {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  align-self: center; width: min(100%, 30rem);
  padding: var(--topbar-x); padding-bottom: max(var(--topbar-x), env(safe-area-inset-bottom));
  font-variant-numeric: tabular-nums;
}
form, .field { display: grid; gap: var(--radius-sm); }
form { gap: var(--topbar-gap); }
.field, legend { font-size: var(--fs-md); color: var(--mid); font-weight: 600; }
.source-note { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--mid); }
/* 금액과 통화는 같은 줄의 두 칸이다. 금액 칸은 사용처 칸과 같은 .input 이고, 통화는 같은 높이로 선다. */
.money { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--radius-sm); }
/* 고정 폭을 두지 않는다 — ch 는 글꼴마다 달라 iOS 에서 「J...」로 잘렸다. 최소 폭은 입력 높이 기준이다. */
.money :deep(.curtrigger) { min-width: calc(var(--field-h) * 2); min-height: var(--field-h); }
.categories { min-width: 0; margin: 0; padding: 0; border: 0; }
.categories :deep(legend) { margin-bottom: var(--radius-sm); color: var(--mid); font-size: var(--fs-md); font-weight: 600; }
.categories :deep(.jds-choices) { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--radius-sm); }
.categories :deep(.jds-choice) {
  position: relative; display: grid; justify-items: center; align-content: center; gap: var(--radius-sm);
  padding: var(--radius); min-height: var(--ds-icon-target); cursor: pointer;
  border: thin solid var(--ds-field-border); border-radius: var(--ds-radius-control); background: var(--field); color: var(--mid);
  font-size: var(--fs-md); font-weight: 600;
}
.categories :deep(.jds-choice:has(input:checked)) { background: var(--selected); border-color: var(--selected-border); color: var(--ink); }
.categories :deep(input[type=radio]) { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.categories :deep(.jds-choice:has(input:focus-visible)) { outline: medium solid var(--focus-border); outline-offset: .1em; }
.categories :deep(.jds-choice-icon) { display: inline-flex; font-size: var(--ds-icon-control); }
.categories :deep(.jds-choice-check) { position: absolute; top: var(--radius-sm); right: var(--radius-sm); pointer-events: none; font-size: var(--ds-icon-compact); }
@media (hover: hover) { .categories :deep(.jds-choice:hover) { border-color: var(--border-hover); } }
.date { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: var(--field-h); gap: var(--radius-sm); }
.date span, .date strong { display: inline-flex; align-items: center; gap: var(--radius-sm); }
.date svg { font-size: var(--ds-icon-inline); }
.check { display: flex; align-items: center; gap: var(--radius-sm); min-height: var(--ds-icon-target); font-size: var(--fs-md); color: var(--mid); }
.checkbox { width: var(--ds-icon-control); height: var(--ds-icon-control); border: thin solid var(--ds-field-border); border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--ink); background: var(--field); padding: 0; }
.checkbox[data-state=checked] { background: var(--checked-fill); color: var(--checked-text); border-color: var(--checked-fill); }
.checkbox svg { display: block; font-size: var(--ds-icon-inline); }
.check label { cursor: pointer; }
/* BottomCta 가 보이는 폭(≤900px)에서는 안쪽 버튼을 숨기고, 본문 아래를 CTA 높이만큼 비운다 */
@media (max-width: 900px) {
  .inline-actions { display: none; }
  .entry-main { padding-bottom: calc(var(--cta-h, 0px) + var(--topbar-gap)); }
}
@media (max-width: 44em) {
  .entry-head { min-height: var(--topbar-h-sm); padding: 0 var(--topbar-x-sm); }
  .entry-main { padding: var(--topbar-gap) var(--topbar-x-sm) calc(var(--cta-h, 0px) + var(--topbar-gap)); }
}
</style>

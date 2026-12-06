<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogClose, NumberFieldRoot, NumberFieldInput, CheckboxRoot, CheckboxIndicator } from 'reka-ui'
import { Button as JdsButton, ChoiceGroup, FilterChip } from '@junjak-personal/design-system-vue'
import { expenseCategories, type LedgerEntry } from '#shared/utils/ledger'
import { DEFAULT_CURRENCY, formatMoney, totalsOf, MAX_AMOUNT, MAX_ITEM } from '#shared/utils/extras'
import { formatDate, formatDateTime, localIso, formatRange } from '#shared/utils/format'

import { Icon, type IconifyIcon } from '@iconify/vue'
import food from '@iconify-icons/material-symbols/restaurant'
import transport from '@iconify-icons/material-symbols/directions-bus-outline'
import shopping from '@iconify-icons/material-symbols/shopping-bag-outline'
import lodging from '@iconify-icons/material-symbols/hotel-outline'
import sights from '@iconify-icons/material-symbols/museum-outline'
import other from '@iconify-icons/material-symbols/category-outline'
import unclassified from '@iconify-icons/material-symbols/label-off-outline'
import back from '@iconify-icons/material-symbols/arrow-back'
import journal from '@iconify-icons/material-symbols/menu-book-outline'
import add from '@iconify-icons/material-symbols/add'
import check from '@iconify-icons/material-symbols/check'
import dateRange from '@iconify-icons/material-symbols/date-range-outline'
import next from '@iconify-icons/material-symbols/chevron-right'

const categoryIcons = {
  식비: food, 교통: transport, 쇼핑: shopping, 숙박: lodging, 관광: sights, 기타: other, 미분류: unclassified,
} satisfies Record<LedgerEntry['category'], IconifyIcon>

const categoryOptions = expenseCategories.map(value => ({ value, label: value, icon: categoryIcons[value] }))
function filterLabel(day: string) {
  if (day === 'all') return '전체'
  if (day === 'prep') return '준비'
  const weekday = new Date(day + 'T12:00').toLocaleDateString('ko-KR', { weekday: 'short' })
  return Number(day.slice(5, 7)) + '/' + Number(day.slice(8)) + ' ' + weekday
}

definePageMeta({ layout: 'editor', key: route => route.path })
useHead({ title: '여행 가계부 — pic·blog' })
const route = useRoute()
const slug = String(route.params.slug)
const endpoint = `/api/ledgers/${encodeURIComponent(slug)}` as const
const { data, status, refresh } = await useFetch(endpoint)
const filter = ref('all')
const point = computed(() => data.value?.points.find(p => p.id === Number(route.query.point)))
const dates = computed(() => {
  if (!data.value) return []
  const {trip, entries} = data.value
  const days = new Set(entries.map(e => e.spent_at.slice(0,10)).filter(d => !trip.start_date || d >= trip.start_date))
  if (trip.start_date && trip.end_date) {
    const start = Date.parse(trip.start_date), end = Date.parse(trip.end_date)
    // 날짜가 멀리 떨어진 기존 기록은 실제 소비일 중심으로 표시한다.
    if (end-start <= 366*86400000) for (let n=start; n<=end; n+=86400000) days.add(new Date(n).toISOString().slice(0,10))
  }
  return [...days].sort()
})
const groups = computed(() => {
  const result = new Map<string, LedgerEntry[]>()
  for (const entry of data.value?.entries ?? []) {
    const day = entry.spent_at.slice(0,10)
    if (filter.value === 'prep' ? !(entry.preparation || day < (data.value?.trip.start_date ?? '')) : filter.value !== 'all' && filter.value !== day) continue
    const group = result.get(day) ?? []
    group.push(entry)
    result.set(day,group)
  }
  return [...result].map(([day,entries]) => ({day,entries}))
})
const shown = computed(() => groups.value.flatMap(g => g.entries))
function sum(entries: LedgerEntry[]) {
  return totalsOf(entries).map(t => formatMoney(t.amount,t.currency)).join(' · ') || formatMoney(0,data.value?.trip.currency ?? DEFAULT_CURRENCY)
}
function makeForm(): LedgerEntry {
  const now = localIso(Date.now()).slice(0,16)
  return { id:'',item:'',amount:0,currency:data.value?.trip.currency ?? DEFAULT_CURRENCY,category:'미분류',spent_at:now,preparation:0,point_id:null }
}
const form = ref(makeForm())
const amount = ref<number>()
const choosingDate = ref(false)
const dateButton = useTemplateRef('dateButton')
const sheetTitle = useTemplateRef('sheetTitle')
async function openDate() {
  choosingDate.value = true
  await nextTick()
  sheetTitle.value?.focus()
}
async function closeDate() {
  choosingDate.value = false
  await nextTick()
  dateButton.value?.focus()
}
const editing = ref(false)
const busy = ref(false)
const error = ref('')
const feedback = ref('')
function showEntry(entry?: LedgerEntry) {
  const draft = makeForm()
  if (!entry) {
    draft.id = crypto.randomUUID()
    const end = data.value?.trip.end_date
    const today = draft.spent_at.slice(0, 10)
    const defaultDay = filter.value === 'all' && end && today > end ? end : today
    const selectedDay = ['all', 'prep'].includes(filter.value) ? defaultDay : filter.value
    draft.spent_at = selectedDay + draft.spent_at.slice(10)
    draft.preparation = Number(filter.value === 'prep')
  }
  form.value = entry ? {...entry} : draft
  amount.value = entry?.amount
  error.value = ''
  feedback.value = ''
  choosingDate.value = false
  editing.value = true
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
    await $fetch(`${endpoint}/entries/${e.id}`, {method:'PUT',body:{...e,amount:amount.value}})
    const day = e.spent_at.slice(0,10)
    const prep = day < (data.value?.trip.start_date ?? '')
    if (filter.value !== 'all' && !(filter.value === 'prep' && (e.preparation || prep))) filter.value = prep ? 'prep' : day
    await refresh()
    editing.value = false
    feedback.value = '소비를 저장했습니다.'
  } catch { error.value = '소비를 저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.' }
  finally { busy.value = false }
}
async function link(entry: LedgerEntry) {
  if (!point.value || busy.value) return
  busy.value = true
  feedback.value = ''
  try {
    await $fetch(`${endpoint}/entries/${entry.id}`,{method:'PATCH',body:{point_id: entry.point_id === point.value.id ? null : point.value.id}})
    await refresh()
    feedback.value = '장소 연결을 저장했습니다.'
  } catch { feedback.value = '장소 연결을 저장하지 못했습니다. 다시 시도해 주세요.' }
  finally { busy.value = false }
}
</script>
<template>
  <main class="ledger" data-ledger-theme data-jds-theme="dark">
    <header class="topline">
      <NuxtLink to="/editor/ledger" class="btn outline" data-testid="ledger-trips-open"><Icon :icon="back" aria-hidden="true" /> 여행 목록</NuxtLink>
      <NuxtLink v-if="data" :to="'/editor/' + slug" class="btn outline" data-testid="ledger-journal-open"><Icon :icon="journal" aria-hidden="true" /> 여행 글 열기</NuxtLink>
    </header>
    <p v-if="status === 'pending' && !data" role="status">가계부를 불러오는 중…</p>
    <div v-else-if="status === 'error'" role="alert">가계부를 불러오지 못했습니다. <button class="btn outline" data-testid="ledger-retry-load" @click="refresh()">다시 시도</button></div>
    <template v-else-if="data">
      <header class="trip">
        <div class="identity">
          <p class="context">여행 가계부</p>
          <h1>{{ data.trip.title }}</h1>
          <p class="period">{{ formatRange(data.trip.start_date, data.trip.end_date) }}</p>
        </div>
        <div class="summary">
          <div>
            <p class="summary-label">{{ filter === 'all' ? '전체 지출' : filter === 'prep' ? '준비 지출' : '이날의 지출' }} <span>· {{ shown.length }}건</span></p>
            <strong>{{ sum(shown) }}</strong>
          </div>
          <JdsButton class="btn primary add" data-testid="ledger-entry-add" @click="showEntry()"><Icon :icon="add" aria-hidden="true" /> 소비 추가</JdsButton>
        </div>
      </header>
      <nav class="dates" aria-label="소비 날짜">
        <FilterChip v-for="d in ['all', 'prep', ...dates]" :key="d" class="day"
          :label="filterLabel(d)" :model-value="filter === d" :data-testid="'ledger-day-open-' + d"
          @update:model-value="filter = d; feedback = ''" />
      </nav>
      <p v-if="feedback" role="status">{{ feedback }}</p>
      <p v-if="point" class="notice">「{{ point.title || '장소 ' + (point.order_index + 1) }}」의 여행 글에 표시할 소비를 연결하세요.</p>
      <p v-if="!groups.length" class="empty">아직 기록한 소비가 없습니다.</p>
      <section v-for="g in groups" :key="g.day" class="day-group">
        <div class="group-heading"><h2>{{ formatDate(g.day) }}</h2><strong>{{ sum(g.entries) }}</strong></div>
        <div class="entries">
          <div v-for="e in g.entries" :key="e.id" class="row">
            <button class="entry" :data-testid="'ledger-entry-edit-' + e.id" @click="showEntry(e)">
              <span class="category-mark"><Icon :icon="categoryIcons[e.category]" aria-hidden="true" /></span>
              <span class="entry-info"><b>{{ e.item || e.category }}</b><small><time>{{ e.spent_at.slice(11) }}</time> · {{ e.category }}{{ e.point_id ? ' · 장소 연결됨' : '' }}</small></span>
              <strong>{{ formatMoney(e.amount, e.currency) }}</strong>
            </button>
            <button v-if="point && (e.point_id === null || e.point_id === point.id)" class="btn outline link-entry" :disabled="busy" :data-testid="'ledger-entry-link-' + e.id" @click="link(e)">{{ e.point_id ? '연결 해제' : '글에 연결' }}</button>
          </div>
        </div>
      </section>
    </template>

    <DialogRoot v-model:open="editing">
      <DialogPortal>
        <DialogOverlay class="dialog-overlay" />
        <DialogContent class="dialog-surface entry-sheet" data-ledger-theme data-jds-theme="dark" :aria-describedby="undefined"
          @escape-key-down="event => { if (choosingDate) { event.preventDefault(); closeDate() } }">
          <DialogTitle as-child>
            <h2 ref="sheetTitle" class="sheet-title" tabindex="-1">{{ choosingDate ? '날짜와 시간' : data?.entries.some(e => e.id === form.id) ? '소비 수정' : '소비 추가' }}</h2>
          </DialogTitle>
          <LedgerDateTime v-if="choosingDate" v-model="form.spent_at" @close="closeDate" />
          <form v-else novalidate @submit.prevent="save">
            <div class="field">
              <label for="ledger-amount">금액</label>
              <NumberFieldRoot id="ledger-amount" v-model="amount" class="money" locale="ko-KR"
                :min="0" :max="MAX_AMOUNT" :step="0.01" :format-options="{ maximumFractionDigits: 2 }" disable-wheel-change>
                <NumberFieldInput required aria-required="true" placeholder="0" data-testid="ledger-amount-input" />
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
            <div class="dialog-actions">
              <DialogClose type="button" class="btn outline foot" data-testid="ledger-entry-cancel">취소</DialogClose>
              <JdsButton type="submit" class="btn primary foot" :disabled="busy" data-testid="ledger-entry-save">저장</JdsButton>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </main>
</template>

<style scoped>
.source-note { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--mid); }
.ledger {
  align-self: center;
  width: min(100%, 58rem);
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: var(--topbar-x);
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.topline, .trip, .summary, .group-heading, .row, .entry, .date, .check { display: flex; align-items: center; }
.topline, .trip, .group-heading, .date { justify-content: space-between; }
.topline { margin-bottom: var(--topbar-gap); }
.trip {
  background: linear-gradient(110deg, var(--selected), var(--field) 62%);
  border: thin solid var(--border-control);
  border-radius: var(--ds-radius-card);
  gap: var(--topbar-x);
  padding: var(--topbar-x);
}
.identity { min-width: 0; }
.context, .period, .summary-label, .entry small, time { color: var(--mid); font-size: var(--fs-sm); }
.context { font-weight: 650; color: var(--acc); }
h1 { font-size: var(--fs-display); line-height: 1.25; letter-spacing: -.035em; margin: var(--radius-sm) 0; overflow-wrap: anywhere; }
.trip p, .group-heading h2 { margin: 0; }
.summary { gap: var(--topbar-x); flex-shrink: 0; }
.summary-label span { color: var(--acc); }
.summary strong { display: block; margin-top: var(--radius-sm); font-size: var(--fs-display); line-height: 1.15; }
.add { min-height: var(--field-h); white-space: nowrap; }
.dates {
  display: flex;
  align-items: center;
  gap: var(--radius-sm);
  overflow-x: auto;
  scrollbar-width: thin;
  padding-block: var(--topbar-gap);
  border-bottom: thin solid var(--hair);
}
.day { flex: none; padding: var(--radius-sm) var(--topbar-gap); min-height: var(--field-h-sm); background: var(--field); border: thin solid var(--border-control); border-radius: var(--radius-pill); color: var(--mid); font-weight: 600; }
.day small { font-size: var(--fs-xs); }
.day[aria-pressed=true], .categories :deep(.jds-choice:has(input:checked)) {
  background: var(--selected); border-color: var(--selected-border); color: var(--ink);
}
.day { display: inline-flex; align-items: center; gap: var(--radius-sm); }
.topline .btn svg, .add svg, .day svg, .date svg { font-size: var(--ds-icon-inline); }
.category-mark {
  flex: none; display: grid; place-items: center; width: var(--field-h-sm); height: var(--field-h-sm);
  border-radius: var(--radius); color: var(--acc); background: var(--selected);
}
.category-mark svg { font-size: var(--ds-icon-control); }
.day-group { margin-top: var(--topbar-x); }
.group-heading { gap: var(--radius); margin-bottom: var(--radius); }
.group-heading h2 { font-size: var(--fs-lg); }
.group-heading strong { color: var(--mid); font-size: var(--fs-md); }
.entries, .notice { border: thin solid var(--hair); border-radius: var(--radius-lg); }
.entries { overflow: hidden; }
.row + .row { border-top: thin solid var(--hair); }
.entry { min-width: 0; flex: 1; text-align: left; background: var(--field); color: var(--ink); gap: var(--topbar-gap); padding: var(--topbar-gap); border: 0; }
.entry:hover { background: var(--surface-hover); }
.entry:focus-visible { outline-offset: calc(-1 * var(--radius-sm)); }
.entry-info { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.entry small { display: block; margin-top: .2em; }
.entry strong { white-space: nowrap; }
.link-entry { margin-inline: var(--radius-sm); }
.notice, .empty { padding: var(--topbar-gap); }
.empty { text-align: center; color: var(--mid); }
.entry-sheet { overscroll-behavior: contain; border-radius: var(--ds-radius-dialog); position: fixed; z-index: 101; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(30rem, 95vw); }
.sheet-title { margin: 0 0 var(--topbar-x); font-size: var(--fs-2xl); }
.sheet-title:focus { outline: none; }
form, .field { display: grid; gap: var(--radius-sm); }
form { gap: var(--topbar-gap); }
.field, legend { font-size: var(--fs-md); color: var(--mid); font-weight: 600; }
.money {
  display: grid;
  grid-template-columns: minmax(0, 1fr) max-content;
  align-items: center;
  gap: var(--radius);
  padding: var(--radius) var(--topbar-gap);
  border: thin solid var(--border-control);
  border-radius: var(--radius-lg);
  background: var(--field);
}
.money:focus-within { border-color: var(--focus-border); box-shadow: var(--focus-ring); }
.money :deep([role=spinbutton]) { min-width: 0; width: 100%; padding: 0; background: transparent; color: var(--ink); border: 0; outline: 0; font: inherit; font-size: var(--fs-display); font-weight: 700;  }
.money :deep(.curtrigger) { width: 8ch; min-width: 8ch; }
.categories { min-width: 0; margin: 0; padding: 0; border: 0; }
.categories :deep(legend) { margin-bottom: var(--radius-sm); color: var(--mid); font-size: var(--fs-md); font-weight: 600; }
.categories :deep(.jds-choices) { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--radius-sm); }
.categories :deep(.jds-choice) {
  position: relative; display: grid; justify-items: center; align-content: center; gap: var(--radius-sm);
  padding: var(--radius); min-height: var(--ds-icon-target); cursor: pointer;
  border: thin solid var(--ds-field-border); border-radius: var(--ds-radius-control); background: var(--field); color: var(--mid);
  font-size: var(--fs-md); font-weight: 600;
}
.categories :deep(input[type=radio]) { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.categories :deep(.jds-choice:hover) { border-color: var(--border-hover); }
.categories :deep(.jds-choice:has(input:focus-visible)) { outline: medium solid var(--focus-border); outline-offset: .1em; }
.categories :deep(.jds-choice-icon) { display: inline-flex; font-size: var(--ds-icon-control); }
.categories :deep(.jds-choice-check) { position: absolute; top: var(--radius-sm); right: var(--radius-sm); pointer-events: none; font-size: var(--ds-icon-compact); }
.date { width: 100%; min-height: var(--field-h); gap: var(--radius-sm); }
.date span, .date strong { display: inline-flex; align-items: center; gap: var(--radius-sm); }
.check { gap: var(--radius-sm); font-size: var(--fs-md); color: var(--mid); }
.check { min-height: var(--ds-icon-target); }
.checkbox { width: var(--ds-icon-control); height: var(--ds-icon-control); border: thin solid var(--ds-field-border); border-radius: var(--radius-sm); display: grid; place-items: center; color: var(--ink); background: var(--field); padding: 0; }
.checkbox[data-state=checked] { background: var(--primary-fill); border-color: var(--selected-border); }
.checkbox svg { display: block; font-size: var(--ds-icon-inline); }
.check label { cursor: pointer; }
@media (max-width: 44em) {
  .ledger { padding: calc(var(--topbar-gap) + var(--top-inset)) var(--topbar-x-sm) var(--topbar-x); }
  .trip { align-items: stretch; flex-direction: column; gap: var(--topbar-gap); padding: var(--topbar-gap); }
  .summary { justify-content: space-between; border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
  .entry-sheet { width: 100%; top: auto; bottom: 0; transform: translateX(-50%); max-height: 94dvh; padding: var(--topbar-x-sm); padding-bottom: max(var(--topbar-gap), env(safe-area-inset-bottom)); border-radius: var(--radius-xl) var(--radius-xl) 0 0; }
  .entry { gap: var(--radius); }
  .dates .day, .topline .btn { min-height: var(--ds-icon-target); }
  .money :deep([role=spinbutton]) { font-size: var(--fs-display) !important; }
}
</style>

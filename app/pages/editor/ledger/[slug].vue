<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle, DialogClose, NumberFieldRoot, NumberFieldInput, CheckboxRoot, CheckboxIndicator } from 'reka-ui'
import { Button as JdsButton, ChoiceGroup, FilterChip } from '@junjak-personal/design-system-vue'
import type { EditorHeaderAction } from '~/components/EditorListHeader.vue'
import BottomCta from '~/components/BottomCta.vue'
import { expenseCategories, primaryFirst, type LedgerEntry } from '#shared/utils/ledger'
import { CURRENCIES, DEFAULT_CURRENCY, formatMoney, totalsOf, MAX_AMOUNT, MAX_ITEM, type CurrencyCode } from '#shared/utils/extras'
import { formatDateTime, localIso, formatRange } from '#shared/utils/format'

import { Icon, type IconifyIcon } from '@iconify/vue'
import food from '@iconify-icons/material-symbols/restaurant'
import transport from '@iconify-icons/material-symbols/directions-bus-outline'
import shopping from '@iconify-icons/material-symbols/shopping-bag-outline'
import lodging from '@iconify-icons/material-symbols/hotel-outline'
import sights from '@iconify-icons/material-symbols/museum-outline'
import other from '@iconify-icons/material-symbols/category-outline'
import unclassified from '@iconify-icons/material-symbols/label-off-outline'
import journal from '@iconify-icons/material-symbols/menu-book-outline'
import add from '@iconify-icons/material-symbols/add'
import check from '@iconify-icons/material-symbols/check'
import dateRange from '@iconify-icons/material-symbols/date-range-outline'
import next from '@iconify-icons/material-symbols/chevron-right'
import place from '@iconify-icons/material-symbols/location-on-outline'

type Category = LedgerEntry['category']
type EntryGroup = { key: string; label: string; withDate: boolean; entries: LedgerEntry[] }

const categoryIcons = {
  식비: food, 교통: transport, 쇼핑: shopping, 숙박: lodging, 관광: sights, 기타: other, 미분류: unclassified,
} satisfies Record<Category, IconifyIcon>

const categoryOptions = expenseCategories.map(value => ({ value, label: value, icon: categoryIcons[value] }))
const DAY_MS = 86400000

definePageMeta({ layout: 'editor', key: route => route.path })
useHead({ title: '여행 가계부 — pic·blog' })
const route = useRoute()
const slug = String(route.params.slug)
const endpoint = `/api/ledgers/${encodeURIComponent(slug)}` as const
const { data, status, refresh } = await useFetch(endpoint)
const chipIds = useId()
const filter = ref('all')
const currency = computed<CurrencyCode>(() => data.value?.trip.currency ?? DEFAULT_CURRENCY)
const tripStart = computed(() => data.value?.trip.start_date ?? '')
const headerActions = computed(() => {
  const actions: EditorHeaderAction[] = []
  if (data.value) actions.push({ kind: 'link', to: '/editor/' + slug, label: '여행 글 열기', icon: journal, testId: 'ledger-journal-open' })
  return actions
})
const point = computed(() => data.value?.points.find(p => p.id === Number(route.query.point)))
const dates = computed(() => {
  if (!data.value) return []
  const {trip, entries} = data.value
  const days = new Set(entries.map(dayOf).filter(d => !trip.start_date || d >= trip.start_date))
  if (trip.start_date && trip.end_date) {
    const start = Date.parse(trip.start_date), end = Date.parse(trip.end_date)
    // 날짜가 멀리 떨어진 기존 기록은 실제 소비일 중심으로 표시한다.
    if (end-start <= 366*DAY_MS) for (let n=start; n<=end; n+=DAY_MS) days.add(new Date(n).toISOString().slice(0,10))
  }
  return [...days].sort()
})
const chipTotals = computed(() => {
  const entries = data.value?.entries ?? []
  return new Map(['prep', ...dates.value].map(d => [d, chipTotal(entries.filter(e => d === 'prep' ? isPrep(e) : dayOf(e) === d))]))
})
/**
 * API가 오래된 순으로 준다. 전체 보기에서는 여행 시작 전 소비를 맨 위 「준비」 묶음 하나로 모으고,
 * 여행 중에 「준비」로 표시한 소비는 그날 묶음에 남긴다(준비 탭에도 함께 보인다).
 */
const groups = computed(() => {
  const entries = data.value?.entries ?? []
  if (filter.value === 'prep') return compact([{ key: 'prep', label: '준비', withDate: true, entries: entries.filter(isPrep) }])
  if (filter.value !== 'all') return compact([{ key: filter.value, label: dayLabel(filter.value), withDate: false, entries: entries.filter(e => dayOf(e) === filter.value) }])
  const result: EntryGroup[] = [{ key: 'prep', label: '준비', withDate: true, entries: entries.filter(beforeTrip) }]
  for (const entry of entries) {
    if (beforeTrip(entry)) continue
    const day = dayOf(entry)
    const last = result.at(-1)
    if (last?.key === day) last.entries.push(entry)
    else result.push({ key: day, label: dayLabel(day), withDate: false, entries: [entry] })
  }
  return compact(result)
})
const shown = computed(() => groups.value.flatMap(g => g.entries))
/** 통화를 섞어 더하지 않는다. 통화마다 카테고리 비율을 따로 보여 준다. */
const breakdown = computed(() => {
  const byCurrency = new Map<CurrencyCode, Map<Category, number>>()
  for (const e of shown.value) {
    const sums = byCurrency.get(e.currency) ?? new Map<Category, number>()
    sums.set(e.category, (sums.get(e.category) ?? 0) + e.amount)
    byCurrency.set(e.currency, sums)
  }
  const result = [...byCurrency].map(([code, sums]) => {
    const total = [...sums.values()].reduce((a, b) => a + b, 0)
    const rows = [...sums].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1])
      .map(([category, amount]) => ({ category, amount, share: amount / total }))
    return { currency: code, rows }
  }).filter(b => b.rows.length)
  return primaryFirst(result, currency.value)
})
function dayOf(entry: LedgerEntry) {
  return entry.spent_at.slice(0, 10)
}
function beforeTrip(entry: LedgerEntry) {
  return dayOf(entry) < tripStart.value
}
function isPrep(entry: LedgerEntry) {
  return Boolean(entry.preparation) || beforeTrip(entry)
}
function compact(list: EntryGroup[]) {
  return list.filter(g => g.entries.length)
}
/** 요약 머리의 날짜 — 「09/30 (수)」. 칩·묶음 제목(10/3 토)보다 또렷하게 적는다. */
function summaryDay(day: string) {
  const weekday = new Date(day + 'T12:00').toLocaleDateString('ko-KR', { weekday: 'short' })
  return `${day.slice(5, 7)}/${day.slice(8)} (${weekday})`
}
function shortDay(day: string) {
  const weekday = new Date(day + 'T12:00').toLocaleDateString('ko-KR', { weekday: 'short' })
  return Number(day.slice(5, 7)) + '/' + Number(day.slice(8)) + ' ' + weekday
}
function filterLabel(day: string) {
  if (day === 'all') return '전체'
  if (day === 'prep') return '준비'
  return shortDay(day)
}
/** 「3일차 · 10/5 월」. 여행 기간 밖의 날은 일차를 붙이지 않는다. */
function dayLabel(day: string) {
  const trip = data.value?.trip
  if (!trip?.start_date || day < trip.start_date || (trip.end_date && day > trip.end_date)) return shortDay(day)
  return `${Math.round((Date.parse(day) - Date.parse(trip.start_date)) / DAY_MS) + 1}일차 · ${shortDay(day)}`
}
function totals(entries: readonly LedgerEntry[]) {
  const list = primaryFirst(totalsOf(entries), currency.value).map(t => formatMoney(t.amount, t.currency))
  return list.length ? list : [formatMoney(0, currency.value)]
}
/** 칩 아래 칸은 좁다. 기본 통화 합계 하나만 적고 나머지 통화는 「+N」 배지로 알린다(목록 카드와 같은 표기). */
function chipTotal(entries: readonly LedgerEntry[]) {
  const [first, ...rest] = primaryFirst(totalsOf(entries), currency.value)
  return { text: first ? formatMoney(first.amount, first.currency) : '지출 없음', more: rest.length }
}
function currencyName(code: CurrencyCode) {
  return CURRENCIES.find(c => c.code === code)?.label ?? code
}
function percent(share: number) {
  return share > 0 && share < 0.005 ? '1% 미만' : Math.round(share * 100) + '%'
}
function makeForm(): LedgerEntry {
  const now = localIso(Date.now()).slice(0,16)
  return { id:'',item:'',amount:0,currency:currency.value,category:'미분류',spent_at:now,preparation:0,point_id:null }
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
const savedId = ref('')
/** 모바일에서는 막대 목록이 첫 화면을 다 차지해 소비 목록이 밀린다. BottomCta와 같은 폭(≤900px)에서는 접어 둔다. */
const breakdownOpen = ref(true)
const summaryLabel = computed(() => filter.value === 'all' ? '전체 지출 내역'
  : filter.value === 'prep' ? '준비 지출 내역' : `${summaryDay(filter.value)} 지출 내역`)
/**
 * 「전체」 아래의 일차별 막대. 막대는 여행 기본 통화만 센다 — 앱은 통화를 환율로 합치지 않는다.
 * 같은 날의 다른 통화는 막대에 넣지 않고 아래에 따로 적는다. 날짜 묶음·칩과 같은 기준(dayOf)이다.
 */
const daily = computed(() => {
  const entries = data.value?.entries ?? []
  const bars = dates.value.map((day) => {
    const amount = entries.filter(e => dayOf(e) === day && e.currency === currency.value).reduce((sum, e) => sum + e.amount, 0)
    return { day, label: dayLabel(day), short: shortDay(day), amount }
  })
  const max = Math.max(0, ...bars.map(b => b.amount))
  const days = new Set(dates.value)
  const others = totalsOf(entries.filter(e => days.has(dayOf(e)) && e.currency !== currency.value))
  return { bars: bars.map(b => ({ ...b, share: max ? b.amount / max : 0 })), others }
})
const chartId = useId()
const ledgerMain = ref<HTMLElement>()
/** 막대를 누르면 그날 보기로 간다. 차트는 목록 맨 아래라 화면도 위로 올린다. */
function pickDay(day: string) {
  filter.value = day
  feedback.value = ''
  ledgerMain.value?.scrollTo({ top: 0 })
}
/** 원화 환산 합계 — 사람이 직접 넣는 값. 외화 소비가 있거나 이미 넣은 값이 있을 때만 보인다. */
const converting = ref(false)
const convertInput = ref<number>()
const convertError = ref('')
const showConvert = computed(() => !!data.value && filter.value === 'all'
  && (data.value.trip.converted_krw !== null || data.value.entries.some(e => e.currency !== 'KRW')))
/** 넣은 뒤로 소비(건수·통화별 합계)가 바뀌었는지는 서버가 판정한다. */
const convertStale = computed(() => data.value?.trip.converted_stale ?? false)
onMounted(() => { breakdownOpen.value = !matchMedia('(max-width: 900px)').matches })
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
  savedId.value = ''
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
    const prep = day < tripStart.value
    if (filter.value !== 'all' && !(filter.value === 'prep' && (e.preparation || prep))) filter.value = prep ? 'prep' : day
    await refresh()
    savedId.value = e.id
    editing.value = false
    feedback.value = '소비를 저장했습니다.'
  } catch { error.value = '소비를 저장하지 못했습니다. 입력값을 확인하고 다시 시도해 주세요.' }
  finally { busy.value = false }
}
/** 오래된 순 목록에서는 방금 저장한 소비가 화면 밖에 있을 수 있다. 시트가 닫히면 그 줄로 포커스를 옮긴다. */
function focusSaved(event: Event) {
  const row = savedId.value && document.getElementById('ledger-entry-' + savedId.value)
  savedId.value = ''
  if (!row) return
  event.preventDefault()
  row.focus()
}
function startConvert() {
  convertInput.value = data.value?.trip.converted_krw ?? undefined
  convertError.value = ''
  converting.value = true
}
/** 칸을 비우고 저장하면 환산 합계를 지운다. */
async function saveConvert() {
  if (busy.value) return
  busy.value = true
  convertError.value = ''
  try {
    await $fetch(endpoint, { method: 'PATCH', body: { converted_krw: convertInput.value ?? null } })
    await refresh()
    converting.value = false
  } catch { convertError.value = '원화 환산 합계를 저장하지 못했습니다. 다시 시도해 주세요.' }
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
  <div class="ledger-page" data-ledger-theme data-jds-theme="dark">
  <EditorListHeader title="여행 가계부" home-test-id="ledger-home-open" :actions="headerActions" :back="{ to: '/editor/ledger', label: '여행 목록으로' }" />
  <main ref="ledgerMain" class="ledger">
    <p v-if="status === 'pending' && !data" role="status">가계부를 불러오는 중…</p>
    <div v-else-if="status === 'error'" role="alert">가계부를 불러오지 못했습니다. <button class="btn outline" data-testid="ledger-retry-load" @click="refresh()">다시 시도</button></div>
    <template v-else-if="data">
      <header class="trip">
        <div class="identity">
          <p class="context">여행 가계부</p>
          <h2 class="trip-title">{{ data.trip.title }}</h2>
          <p class="period">{{ formatRange(data.trip.start_date, data.trip.end_date) }}</p>
        </div>
        <div class="summary">
          <div>
            <p class="summary-label" data-testid="ledger-summary-label">{{ summaryLabel }} <span>{{ shown.length }}건</span></p>
            <strong class="totals"><span v-for="t in totals(shown)" :key="t">{{ t }}</span></strong>
          </div>
          <JdsButton class="btn primary add" data-testid="ledger-entry-add" @click="showEntry()"><Icon :icon="add" aria-hidden="true" /> 소비 추가</JdsButton>
        </div>
        <div v-if="showConvert" class="convert">
          <form v-if="converting" class="convert-form" @submit.prevent="saveConvert">
            <label for="ledger-convert">원화 환산 합계</label>
            <NumberFieldRoot id="ledger-convert" v-model="convertInput" class="convert-field" locale="ko-KR"
              :min="0" :max="MAX_AMOUNT" :step="1" disable-wheel-change>
              <NumberFieldInput class="input" placeholder="카드 명세서의 원화 금액 (비우면 지움)" data-testid="ledger-convert-input" />
            </NumberFieldRoot>
            <div class="convert-actions">
              <button type="button" class="btn outline" data-testid="ledger-convert-cancel" @click="converting = false">취소</button>
              <JdsButton type="submit" class="btn primary" :disabled="busy" data-testid="ledger-convert-save">저장</JdsButton>
            </div>
          </form>
          <template v-else>
            <p class="converted">
              <span>원화 환산</span>
              <b v-if="data.trip.converted_krw !== null" data-testid="ledger-converted">{{ formatMoney(data.trip.converted_krw, 'KRW') }}</b>
              <span v-else class="converted-empty">넣지 않음</span>
            </p>
            <button class="btn outline" data-testid="ledger-convert-edit" @click="startConvert">{{ data.trip.converted_krw === null ? '넣기' : '고치기' }}</button>
          </template>
          <p v-if="convertStale && !converting" class="convert-stale" role="status">넣은 뒤로 소비가 바뀌었습니다.<template v-if="data.trip.converted_count !== null"> 넣을 때는 {{ data.trip.converted_count }}건이었습니다.</template></p>
          <p v-if="convertError" class="convert-error" role="alert">{{ convertError }}</p>
        </div>
        <details v-if="breakdown.length" class="breakdown" :open="breakdownOpen" @toggle="breakdownOpen = ($event.target as HTMLDetailsElement).open">
          <summary data-testid="ledger-breakdown-toggle">카테고리별 지출</summary>
          <ul v-for="b in breakdown" :key="b.currency" class="shares" :aria-label="currencyName(b.currency) + ' 카테고리별 지출'">
            <li v-for="r in b.rows" :key="r.category" class="share">
              <span class="share-name"><Icon :icon="categoryIcons[r.category]" aria-hidden="true" />{{ r.category }}</span>
              <span class="share-track" aria-hidden="true"><span class="share-bar" :style="{ '--share': r.share }" /></span>
              <span class="share-value">{{ formatMoney(r.amount, b.currency) }} <small>{{ percent(r.share) }}</small></span>
            </li>
          </ul>
        </details>
      </header>
      <nav class="dates" aria-label="소비 날짜">
        <div v-for="d in ['all', 'prep', ...dates]" :key="d" class="day-chip">
          <FilterChip class="day"
            :label="filterLabel(d)" :model-value="filter === d" :data-testid="'ledger-day-open-' + d"
            :aria-describedby="d === 'all' ? undefined : chipIds + '-' + d"
            @update:model-value="filter = d; feedback = ''" />
          <small v-if="d !== 'all'" :id="chipIds + '-' + d" class="day-total">{{ chipTotals.get(d)?.text }} <MoreCount v-if="(chipTotals.get(d)?.more ?? 0) > 0" :count="chipTotals.get(d)?.more ?? 0" /></small>
        </div>
      </nav>
      <p v-if="feedback" role="status">{{ feedback }}</p>
      <p v-if="point" class="notice">「{{ point.title || '장소 ' + (point.order_index + 1) }}」의 여행 글에 표시할 소비를 연결하세요.</p>
      <p v-if="!groups.length" class="empty">아직 기록한 소비가 없습니다.</p>
      <section v-for="g in groups" :key="g.key" class="day-group">
        <div class="group-heading"><h3>{{ g.label }}</h3><strong class="totals"><span v-for="t in totals(g.entries)" :key="t">{{ t }}</span></strong></div>
        <div class="entries">
          <div v-for="e in g.entries" :key="e.id" class="row">
            <button :id="'ledger-entry-' + e.id" class="entry" :data-testid="'ledger-entry-edit-' + e.id" @click="showEntry(e)">
              <span class="category-mark"><Icon :icon="categoryIcons[e.category]" aria-hidden="true" /></span>
              <span class="entry-info"><b>{{ e.item || e.category }}</b><small><time :datetime="e.spent_at">{{ g.withDate ? formatDateTime(e.spent_at).slice(5) : e.spent_at.slice(11) }}</time> · {{ e.category }}<span v-if="e.point_id" class="linked" :data-testid="'ledger-entry-linked-' + e.id"><Icon :icon="place" aria-hidden="true" /><span class="visually-hidden">장소 연결됨</span></span></small></span>
              <strong>{{ formatMoney(e.amount, e.currency) }}</strong>
            </button>
            <button v-if="point && (e.point_id === null || e.point_id === point.id)" class="btn outline link-entry" :disabled="busy" :data-testid="'ledger-entry-link-' + e.id" @click="link(e)">{{ e.point_id ? '연결 해제' : '글에 연결' }}</button>
          </div>
        </div>
      </section>
      <!-- 「전체」에서만: 일차별 흐름. 날짜를 고른 보기에서는 막대 하나라 의미가 없다. -->
      <section v-if="filter === 'all' && daily.bars.length > 1" class="daily" :aria-labelledby="chartId" data-testid="ledger-daily-chart">
        <div class="group-heading"><h3 :id="chartId">일차별 지출</h3><strong>{{ currencyName(currency) }} 기준</strong></div>
        <ol class="bars">
          <li v-for="b in daily.bars" :key="b.day">
            <button type="button" class="bar" :aria-label="`${b.label} ${formatMoney(b.amount, currency)} — 그날 보기`" :data-testid="'ledger-daily-bar-' + b.day" @click="pickDay(b.day)">
              <span class="bar-value">{{ b.amount ? formatMoney(b.amount, currency) : '–' }}</span>
              <span class="bar-track"><span class="bar-fill" :style="{ '--share': b.share }" /></span>
              <span class="bar-day">{{ b.short }}</span>
            </button>
          </li>
        </ol>
        <p v-if="daily.others.length" class="daily-note">막대에 넣지 않은 다른 통화: {{ daily.others.map(t => formatMoney(t.amount, t.currency)).join(' · ') }}</p>
      </section>
    </template>

    <DialogRoot v-model:open="editing">
      <DialogPortal>
        <DialogOverlay class="dialog-overlay" />
        <DialogContent class="dialog-surface entry-sheet" data-ledger-theme data-jds-theme="dark" :aria-describedby="undefined"
          @escape-key-down="event => { if (choosingDate) { event.preventDefault(); closeDate() } }" @close-auto-focus="focusSaved">
          <DialogTitle as-child>
            <h2 ref="sheetTitle" class="sheet-title" tabindex="-1">{{ choosingDate ? '날짜와 시간' : data?.entries.some(e => e.id === form.id) ? '소비 수정' : '소비 추가' }}</h2>
          </DialogTitle>
          <LedgerDateTime v-if="choosingDate" v-model="form.spent_at" :trip-start="data?.trip.start_date" :trip-end="data?.trip.end_date" @close="closeDate" />
          <form v-else novalidate @submit.prevent="save">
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
            <div class="dialog-actions">
              <DialogClose type="button" class="btn outline foot" data-testid="ledger-entry-cancel">취소</DialogClose>
              <JdsButton type="submit" class="btn primary foot" :disabled="busy" data-testid="ledger-entry-save">저장</JdsButton>
            </div>
          </form>
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </main>
  <!-- 모바일: 가계부의 주 동작은 엄지가 닿는 아래에 둔다 -->
  <BottomCta v-if="data">
    <JdsButton class="btn primary" data-testid="ledger-entry-add-bottom" @click="showEntry()"><Icon :icon="add" aria-hidden="true" /> 소비 추가</JdsButton>
  </BottomCta>
  </div>
</template>

<style scoped>
.daily { margin-top: var(--topbar-x); }
.bars {
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(3.5rem, 1fr); gap: var(--radius-sm);
  margin: 0; padding: var(--topbar-gap); list-style: none; overflow-x: auto;
  background: var(--s2); border: thin solid var(--hair); border-radius: var(--radius-lg);
}
.bar {
  display: grid; grid-template-rows: auto 7.5rem auto; justify-items: center; gap: var(--radius-sm);
  inline-size: 100%; padding: var(--radius-sm) 0; border: 0; border-radius: var(--radius); background: transparent; color: var(--mid); cursor: pointer;
}
@media (hover: hover) { .bar:hover { background: var(--surface-hover); color: var(--ink); } }
.bar:focus-visible { outline: medium solid var(--focus-border); outline-offset: .1em; }
.bar-value { font-size: var(--fs-2xs); font-weight: 600; color: var(--ink); white-space: nowrap; }
/* 바닥선에서 자라는 얇은 막대 — 끝만 둥글게 */
.bar-track { display: flex; align-items: flex-end; justify-content: center; inline-size: 100%; border-bottom: thin solid var(--hair); }
.bar-fill { display: block; inline-size: min(60%, 1.75rem); block-size: calc(var(--share) * 100%); min-block-size: 1px; border-radius: var(--radius-sm) var(--radius-sm) 0 0; background: var(--acc); }
.bar-day { font-size: var(--fs-2xs); white-space: nowrap; }
.daily-note { margin: var(--radius) 0 0; font-size: var(--fs-sm); color: var(--mid); }
.source-note { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--mid); }
.ledger-page { position: relative; display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: hidden; }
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
.trip, .summary, .group-heading, .row, .entry, .date, .check { display: flex; align-items: center; }
.trip, .group-heading, .date { justify-content: space-between; }
.trip {
  flex-wrap: wrap;
  /* 앱의 카드 면(기록 관리 행)과 같은 면·테두리. 가계부만 그라데이션을 두면 다른 앱처럼 보인다. */
  background: var(--s2);
  border: thin solid var(--hair);
  border-radius: var(--radius-lg);
  gap: var(--topbar-x);
  padding: var(--topbar-x);
}
.identity { min-width: 0; }
.context, .period, .summary-label, .entry small, time { color: var(--mid); font-size: var(--fs-sm); }
.context { font-weight: 650; color: var(--acc); }
.trip-title { font-size: var(--fs-display); line-height: 1.25; letter-spacing: -.035em; margin: var(--radius-sm) 0; overflow-wrap: anywhere; }
.trip p, .group-heading h3 { margin: 0; }
.summary { gap: var(--topbar-x); flex-shrink: 0; }
.summary-label span { color: var(--acc); }
.summary strong { display: block; margin-top: var(--radius-sm); font-size: var(--fs-display); line-height: 1.15; }
/* 통화가 섞이면 「49,802엔 · / 434,900원」처럼 끊기지 않게 통화마다 한 줄씩 쌓는다. */
.totals span { display: block; }
.group-heading .totals { text-align: right; }
.convert { flex: 1 0 100%; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--radius-sm) var(--topbar-gap); border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
.converted { display: flex; align-items: baseline; gap: var(--radius); margin: 0; font-size: var(--fs-sm); color: var(--mid); }
.converted b { color: var(--ink); font-size: var(--fs-lg); }
.converted-empty { color: var(--faint); }
.convert-form { flex: 1 0 100%; display: grid; gap: var(--radius-sm); font-size: var(--fs-sm); color: var(--mid); }
.convert-actions { display: flex; justify-content: flex-end; gap: var(--radius-sm); }
.convert-stale, .convert-error { flex: 1 0 100%; margin: 0; font-size: var(--fs-sm); color: var(--mid); }
.convert-error { color: var(--danger); }
.breakdown { flex: 1 0 100%; border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
.breakdown summary { width: fit-content; cursor: pointer; color: var(--mid); font-size: var(--fs-sm); font-weight: 600; }
.shares {
  /* 통화마다 목록이 따로라 열 너비를 고정해야 막대 시작점이 맞는다. */
  display: grid; grid-template-columns: 5em minmax(0, 1fr) minmax(8.5em, max-content); align-items: center;
  gap: var(--radius-sm) var(--topbar-gap); margin: var(--radius) 0 0; padding: 0; list-style: none;
}
.shares + .shares { border-top: thin solid var(--hair-soft); padding-top: var(--radius); }
.share { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; font-size: var(--fs-sm); }
.share-name { display: inline-flex; align-items: center; gap: var(--radius-sm); color: var(--mid); }
.share-name svg { font-size: var(--ds-icon-inline); color: var(--acc); }
.share-track { display: block; block-size: var(--radius-sm); border-radius: var(--radius-pill); background: var(--hair-soft); overflow: hidden; }
.share-bar { display: block; block-size: 100%; inline-size: calc(var(--share) * 100%); border-radius: var(--radius-pill); background: var(--acc); }
.share-value { text-align: right; font-weight: 600; }
.share-value small { color: var(--mid); font-weight: 500; }
.add { min-height: var(--field-h); white-space: nowrap; }
@property --fade-start { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --fade-end { syntax: "<length>"; inherits: false; initial-value: 0px; }
.dates {
  display: flex;
  align-items: flex-start;
  gap: var(--radius-sm);
  overflow-x: auto;
  scrollbar-width: thin;
  padding-block: var(--topbar-gap);
  border-bottom: thin solid var(--hair);
  /* 칩이 더 있으면 그쪽 끝만 흐리게 한다. 끝까지 밀면 흐림이 사라진다. */
  --fade-size: 2.5rem;
  scroll-padding-inline: var(--fade-size);
  mask:
    linear-gradient(black, black) no-clip subtract,
    linear-gradient(to right, black, transparent) 0 0 / var(--fade-start) 100% no-repeat no-clip,
    linear-gradient(to right, transparent, black) 100% 0 / var(--fade-end) 100% no-repeat no-clip;
  animation: reveal-fade-start linear both, hide-fade-end linear both;
  animation-timeline: scroll(self inline);
  animation-range: 0 var(--fade-size), calc(100% - var(--fade-size)) 100%;
}
@keyframes reveal-fade-start { to { --fade-start: var(--fade-size); } }
@keyframes hide-fade-end { from { --fade-end: var(--fade-size); } }
.day-chip { flex: none; display: grid; justify-items: center; gap: var(--radius-sm); }
.day-total { color: var(--mid); font-size: var(--fs-xs); white-space: nowrap; }
.day { flex: none; padding: var(--radius-sm) var(--topbar-gap); min-height: var(--field-h-sm); background: var(--field); border: thin solid var(--border-control); border-radius: var(--radius-pill); color: var(--mid); font-weight: 600; }
.day[aria-pressed=true], .categories :deep(.jds-choice:has(input:checked)) {
  background: var(--selected); border-color: var(--selected-border); color: var(--ink);
}
.day { display: inline-flex; align-items: center; gap: var(--radius-sm); }
.add svg, .day svg, .date svg { font-size: var(--ds-icon-inline); }
.category-mark {
  flex: none; display: grid; place-items: center; width: var(--field-h-sm); height: var(--field-h-sm);
  border-radius: var(--radius); color: var(--acc); background: var(--selected);
}
.category-mark svg { font-size: var(--ds-icon-control); }
.day-group { margin-top: var(--topbar-x); }
.group-heading { align-items: flex-start; gap: var(--radius); margin-bottom: var(--radius); }
.group-heading h3 { font-size: var(--fs-lg); }
.group-heading strong { color: var(--mid); font-size: var(--fs-md); }
.entries, .notice { border: thin solid var(--hair); border-radius: var(--radius-lg); }
.entries { overflow: hidden; }
.row + .row { border-top: thin solid var(--hair); }
.entry { min-width: 0; flex: 1; text-align: left; background: var(--s2); color: var(--ink); gap: var(--topbar-gap); padding: var(--topbar-gap); border: 0; }
.entry:hover { background: var(--surface-hover); }
.entry:focus-visible { outline-offset: calc(-1 * var(--radius-sm)); }
.entry-info { min-width: 0; flex: 1; overflow-wrap: anywhere; }
.entry small { display: block; margin-top: .2em; }
.entry strong { white-space: nowrap; }
.linked { display: inline-flex; vertical-align: -.15em; margin-inline-start: var(--radius-sm); color: var(--acc); font-size: var(--ds-icon-inline); }
.visually-hidden { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.link-entry { margin-inline: var(--radius-sm); }
.notice, .empty { padding: var(--topbar-gap); }
.empty { text-align: center; color: var(--mid); }
.entry-sheet { overscroll-behavior: contain; border-radius: var(--ds-radius-dialog); position: fixed; z-index: 101; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(30rem, 95vw); }
.sheet-title { margin: 0 0 var(--topbar-x); font-size: var(--fs-2xl); }
.sheet-title:focus { outline: none; }
form, .field { display: grid; gap: var(--radius-sm); }
form { gap: var(--topbar-gap); }
.field, legend { font-size: var(--fs-md); color: var(--mid); font-weight: 600; }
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
.checkbox[data-state=checked] { background: var(--checked-fill); color: var(--checked-text); border-color: var(--checked-fill); }
.checkbox svg { display: block; font-size: var(--ds-icon-inline); }
.check label { cursor: pointer; }
@media (max-width: 44em) {
  .ledger { padding: var(--topbar-gap) var(--topbar-x-sm) var(--topbar-x); }
  .trip { align-items: stretch; flex-direction: column; gap: var(--topbar-gap); padding: var(--topbar-gap); }
  .summary { justify-content: space-between; border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
  /*
   * 좁은 화면의 시트는 높이를 고정하고 키보드 위에 선다.
   * - 높이 고정: 입력 ↔ 날짜 화면을 오갈 때 시트 윗변이 오르내리지 않게 한다(내용 높이가 달라 툭 움직였다).
   *   글자를 칠 때도 그 줄 아래 내용이 바뀌면 바닥에 붙은 시트는 윗변이 움직인다.
   * - 키보드 위: 셸(editor 레이아웃)은 --vvh 만큼 줄어드는데 body 로 나간 이 시트만 빠져 있었다.
   *   시트가 키보드 아래로 들어가면 WebKit 이 입력 칸을 보이려고 문서를 밀고, 레이아웃이 되돌린다.
   */
  .entry-sheet {
    display: flex; flex-direction: column;
    width: 100%; top: auto; transform: translateX(-50%);
    bottom: max(0px, calc(100dvh - var(--vvh, 100dvh)));
    height: calc(var(--vvh, 100dvh) - var(--topbar-h-sm)); max-height: none;
    padding: var(--topbar-x-sm); padding-bottom: max(var(--topbar-gap), env(safe-area-inset-bottom));
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  }
  /* 입력·날짜 두 화면 모두 버튼을 시트 바닥에 붙인다 */
  .entry-sheet > form, .entry-sheet > .picker { flex: 1 0 auto; display: flex; flex-direction: column; }
  .entry-sheet > form > .dialog-actions, .entry-sheet > .picker :deep(.dialog-actions) { margin-top: auto; }
  .entry { gap: var(--radius); }
  .dates .day { min-height: var(--ds-icon-target); }
}
/* BottomCta가 보이는 폭(≤900px)과 같은 기준이다. 그 아래에서는 카드 안 버튼을 숨겨 「소비 추가」가 둘로 보이지 않게 한다. */
@media (max-width: 900px) {
  .add { display: none; }
  .ledger { padding-bottom: calc(var(--cta-h, 0px) + var(--topbar-gap)); scroll-padding-bottom: var(--cta-h, 0px); }
}
</style>

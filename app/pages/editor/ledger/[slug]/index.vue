<script setup lang="ts">
import { Button as JdsButton, FilterChip } from '@junjak-personal/design-system-vue'
import type { EditorHeaderAction } from '~/components/EditorListHeader.vue'
import BottomCta from '~/components/BottomCta.vue'
import { primaryFirst, type LedgerEntry } from '#shared/utils/ledger'
import { CURRENCIES, DEFAULT_CURRENCY, formatMoney, totalsOf, type CurrencyCode } from '#shared/utils/extras'
import { formatDateTime, formatRange } from '#shared/utils/format'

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
import place from '@iconify-icons/material-symbols/location-on-outline'

type Category = LedgerEntry['category']
type EntryGroup = { key: string; label: string; withDate: boolean; entries: LedgerEntry[] }

const categoryIcons = {
  식비: food, 교통: transport, 쇼핑: shopping, 숙박: lodging, 관광: sights, 기타: other, 미분류: unclassified,
} satisfies Record<Category, IconifyIcon>

const DAY_MS = 86400000

definePageMeta({ layout: 'editor', key: route => route.path })
useHead({ title: '여행 가계부 — pic·blog' })
const route = useRoute()
const slug = String(route.params.slug)
const endpoint = `/api/ledgers/${encodeURIComponent(slug)}` as const
const { data, status, refresh } = await useFetch(endpoint)
const chipIds = useId()
/**
 * 보던 보기('all' · 'prep' · 날짜)는 주소(?day=)에 둔다. 소비 추가·수정이 따로 된 페이지라
 * 돌아왔을 때 같은 날 보기가 남아 있어야 한다. 페이지 key 가 path 라 query 만 바뀌면 다시 만들지 않는다.
 */
const filter = computed({
  get: () => typeof route.query.day === 'string' && route.query.day ? route.query.day : 'all',
  set: (day: string) => { void navigateTo({ query: { ...route.query, day: day === 'all' ? undefined : day } }, { replace: true }) },
})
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
/** 통화별 지출 — 보기 안의 통화마다 합계와 건수. 통화끼리 더하지 않는다(앱은 환율로 합치지 않는다). */
const byCurrency = computed(() => primaryFirst(totalsOf(shown.value), currency.value)
  .map(t => ({ ...t, count: shown.value.filter(e => e.currency === t.currency).length })))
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
const busy = ref(false)
const feedback = ref('')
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
/** 소비 추가·수정은 따로 된 페이지다 (entry.vue). 보던 보기를 넘겨 돌아올 자리를 알린다. */
function showEntry(entry?: LedgerEntry) {
  const query: Record<string, string> = { day: filter.value }
  if (entry) query.id = entry.id
  void navigateTo({ path: `/editor/ledger/${encodeURIComponent(slug)}/entry`, query })
}
/** 저장하고 돌아오면(?saved=) 알리고, 오래된 순 목록에서 화면 밖일 수 있는 그 줄로 포커스를 옮긴다. */
onMounted(async () => {
  const saved = typeof route.query.saved === 'string' ? route.query.saved : ''
  if (!saved) return
  feedback.value = '소비를 저장했습니다.'
  await navigateTo({ query: { ...route.query, saved: undefined } }, { replace: true })
  await nextTick()
  document.getElementById('ledger-entry-' + saved)?.focus()
})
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
      <!--
        지출 분석 — 목록 아래, 통화별 → 카테고리별 → 일자별 순. 보기(전체·준비·날짜)마다 그 보기의 소비로 센다.
        일자별은 「전체」에서만: 날짜를 고른 보기에서는 막대 하나라 의미가 없다.
      -->
      <div v-if="shown.length" class="analysis" data-testid="ledger-analysis">
        <section class="panel" :aria-labelledby="chartId + '-currency'" data-testid="ledger-by-currency">
          <div class="group-heading"><h3 :id="chartId + '-currency'">통화별 지출</h3></div>
          <ul class="card currency-rows">
            <li v-for="c in byCurrency" :key="c.currency" class="currency-row">
              <span class="currency-name">{{ currencyName(c.currency) }}</span>
              <strong>{{ formatMoney(c.amount, c.currency) }}</strong>
              <small>{{ c.count }}건</small>
            </li>
          </ul>
        </section>
        <section v-if="breakdown.length" class="panel" :aria-labelledby="chartId + '-category'" data-testid="ledger-by-category">
          <div class="group-heading"><h3 :id="chartId + '-category'">카테고리별 지출</h3></div>
          <div class="card">
            <!-- 통화가 둘 이상이면 비율도 통화마다 따로다 — 어느 통화 묶음인지 적는다 -->
            <div v-for="b in breakdown" :key="b.currency" class="share-group">
              <p v-if="breakdown.length > 1" class="share-currency" aria-hidden="true">{{ currencyName(b.currency) }}</p>
              <ul class="shares" :aria-label="currencyName(b.currency) + ' 카테고리별 지출'">
                <li v-for="r in b.rows" :key="r.category" class="share">
                  <span class="share-name"><Icon :icon="categoryIcons[r.category]" aria-hidden="true" />{{ r.category }}</span>
                  <span class="share-track" aria-hidden="true"><span class="share-bar" :style="{ '--share': r.share }" /></span>
                  <span class="share-value">{{ formatMoney(r.amount, b.currency) }} <small>{{ percent(r.share) }}</small></span>
                </li>
              </ul>
            </div>
          </div>
        </section>
        <section v-if="filter === 'all' && daily.bars.length > 1" class="panel daily" :aria-labelledby="chartId" data-testid="ledger-daily-chart">
          <div class="group-heading"><h3 :id="chartId">일자별 지출</h3><strong>{{ currencyName(currency) }} 기준</strong></div>
          <ol class="card bars">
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
      </div>
    </template>

  </main>
  <!-- 모바일: 가계부의 주 동작은 엄지가 닿는 아래에 둔다 -->
  <BottomCta v-if="data">
    <JdsButton class="btn primary" data-testid="ledger-entry-add-bottom" @click="showEntry()"><Icon :icon="add" aria-hidden="true" /> 소비 추가</JdsButton>
  </BottomCta>
  </div>
</template>

<style scoped>
.analysis { margin-top: var(--topbar-x); padding-top: var(--topbar-x); border-top: thin solid var(--hair); }
.panel + .panel { margin-top: var(--topbar-x); }
/* 분석 카드는 목록 카드·요약 카드와 같은 면이다 — 따로 놀지 않게 같은 바탕·테두리·모서리 */
.card { margin: 0; padding: var(--topbar-gap); list-style: none; background: var(--s2); border: thin solid var(--hair); border-radius: var(--radius-lg); }
.currency-rows { display: grid; gap: var(--radius); }
.currency-row { display: grid; grid-template-columns: minmax(0, 1fr) auto 3.5em; align-items: baseline; gap: var(--topbar-gap); }
.currency-row + .currency-row { border-top: thin solid var(--hair-soft); padding-top: var(--radius); }
.currency-name { color: var(--mid); font-size: var(--fs-sm); font-weight: 600; }
.currency-row strong { font-size: var(--fs-lg); }
.currency-row small { color: var(--mid); font-size: var(--fs-sm); text-align: right; }
.bars { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(3.5rem, 1fr); gap: var(--radius-sm); overflow-x: auto; }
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
.trip, .summary, .group-heading, .row, .entry { display: flex; align-items: center; }
.trip, .group-heading { justify-content: space-between; }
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
.shares {
  /* 통화마다 목록이 따로라 열 너비를 고정해야 막대 시작점이 맞는다. */
  display: grid; grid-template-columns: 5em minmax(0, 1fr) minmax(8.5em, max-content); align-items: center;
  gap: var(--radius-sm) var(--topbar-gap); margin: 0; padding: 0; list-style: none;
}
.share-group + .share-group { margin-top: var(--topbar-gap); border-top: thin solid var(--hair-soft); padding-top: var(--topbar-gap); }
.share-currency { margin: 0 0 var(--radius); color: var(--mid); font-size: var(--fs-sm); font-weight: 600; }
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
.day[aria-pressed=true] {
  background: var(--selected); border-color: var(--selected-border); color: var(--ink);
}
.day { display: inline-flex; align-items: center; gap: var(--radius-sm); }
.add svg, .day svg { font-size: var(--ds-icon-inline); }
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
@media (max-width: 44em) {
  .ledger { padding: var(--topbar-gap) var(--topbar-x-sm) var(--topbar-x); }
  .trip { align-items: stretch; flex-direction: column; gap: var(--topbar-gap); padding: var(--topbar-gap); }
  .summary { justify-content: space-between; border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
  .entry { gap: var(--radius); }
  .dates .day { min-height: var(--ds-icon-target); }
}
/* BottomCta가 보이는 폭(≤900px)과 같은 기준이다. 그 아래에서는 카드 안 버튼을 숨겨 「소비 추가」가 둘로 보이지 않게 한다. */
@media (max-width: 900px) {
  .add { display: none; }
  .ledger { padding-bottom: calc(var(--cta-h, 0px) + var(--topbar-gap)); scroll-padding-bottom: var(--cta-h, 0px); }
}
</style>

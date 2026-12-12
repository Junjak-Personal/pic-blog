<script setup lang="ts">
import { parseDate, type DateValue } from '@internationalized/date'
import {
  CalendarRoot, CalendarHeader, CalendarPrev, CalendarNext, CalendarGrid, CalendarGridHead,
  CalendarGridRow, CalendarHeadCell, CalendarGridBody, CalendarCell, CalendarCellTrigger,
} from 'reka-ui'

import { Button as JdsButton } from '@junjak-personal/design-system-vue'
import BottomCta from '~/components/BottomCta.vue'
import { Icon } from '@iconify/vue'
import previous from '@iconify-icons/material-symbols/chevron-left'
import next from '@iconify-icons/material-symbols/chevron-right'
import expand from '@iconify-icons/material-symbols/expand-more'
import clock from '@iconify-icons/material-symbols/schedule'

const value = defineModel<string>({ required: true })
const props = defineProps<{ tripStart?: string | null; tripEnd?: string | null }>()
const emit = defineEmits<{ close: [] }>()
const initial = parseDate(value.value.slice(0, 10))
const day = shallowRef<DateValue>(initial)
const displayed = shallowRef<DateValue>(initial)
const choosingMonth = ref(false)
const year = ref(initial.year)
const hour = ref(value.value.slice(11, 13))
const minute = ref(value.value.slice(14, 16))
function choices(count: number, unit: string) {
  return Array.from({ length: count }, (_, i) => {
    const value = String(i).padStart(2, '0')
    return { value, text: value + unit }
  })
}
const hours = choices(24, '시')
const minutes = choices(60, '분')
/** 여행 기간 안의 날을 옅게 칠해 「며칠째인지」를 달력에서 바로 읽게 한다. */
function inTrip(date: DateValue) {
  const day = date.toString()
  return Boolean(props.tripStart && props.tripEnd && day >= props.tripStart && day <= props.tripEnd)
}
function browseMonths() {
  year.value = displayed.value.year
  choosingMonth.value = true
}
function selectMonth(month: number) {
  displayed.value = displayed.value.set({ year: year.value, month, day: 1 })
  choosingMonth.value = false
}
function apply() {
  value.value = day.value.toString() + 'T' + hour.value + ':' + minute.value
  emit('close')
}
</script>

<template>
  <div class="picker">
    <div v-if="choosingMonth">
      <div class="cal-head">
        <button type="button" class="btn outline arrow" aria-label="이전 해" data-testid="ledger-year-prev" :disabled="year <= 1" @click="year--"><Icon :icon="previous" aria-hidden="true" /></button>
        <strong>{{ year }}년</strong>
        <button type="button" class="btn outline arrow" aria-label="다음 해" data-testid="ledger-year-next" :disabled="year >= 9999" @click="year++"><Icon :icon="next" aria-hidden="true" /></button>
      </div>
      <div class="months" aria-label="월 선택">
        <button v-for="m in 12" :key="m" type="button" class="btn outline" :aria-pressed="year === displayed.year && m === displayed.month"
          :data-testid="'ledger-month-pick-' + m" @click="selectMonth(m)">{{ m }}월</button>
      </div>
    </div>
    <CalendarRoot v-else v-slot="{ grid, weekDays }" v-model="day" v-model:placeholder="displayed" locale="ko-KR" fixed-weeks prevent-deselect>
      <CalendarHeader class="cal-head">
        <CalendarPrev class="btn outline arrow" aria-label="이전 달" data-testid="ledger-month-prev"><Icon :icon="previous" aria-hidden="true" /></CalendarPrev>
        <button class="btn outline" type="button" data-testid="ledger-month-select" aria-label="연도와 월 선택" @click="browseMonths">
          {{ displayed.year }}년 {{ displayed.month }}월 <Icon :icon="expand" aria-hidden="true" />
        </button>
        <CalendarNext class="btn outline arrow" aria-label="다음 달" data-testid="ledger-month-next"><Icon :icon="next" aria-hidden="true" /></CalendarNext>
      </CalendarHeader>
      <CalendarGrid v-for="month in grid" :key="month.value.toString()" class="cal-grid">
        <CalendarGridHead><CalendarGridRow>
          <CalendarHeadCell v-for="w in weekDays" :key="w" class="cal-hcell">{{ w }}</CalendarHeadCell>
        </CalendarGridRow></CalendarGridHead>
        <CalendarGridBody><CalendarGridRow v-for="(week, i) in month.rows" :key="i">
          <CalendarCell v-for="d in week" :key="d.toString()" :date="d" class="cal-cell">
            <CalendarCellTrigger :day="d" :month="month.value" class="cal-day" :data-in-trip="inTrip(d) || undefined" :data-testid="'ledger-day-select-' + d.toString()" />
          </CalendarCell>
        </CalendarGridRow></CalendarGridBody>
      </CalendarGrid>
    </CalendarRoot>
    <div class="time-row" role="group" aria-label="소비 시간">
      <strong><Icon :icon="clock" aria-hidden="true" /> 시간</strong>
      <ChoiceSelect v-model="hour" :options="hours" label="시 선택" testid="ledger-hour-select" />
      <span aria-hidden="true">:</span>
      <ChoiceSelect v-model="minute" :options="minutes" label="분 선택" testid="ledger-minute-select" />
    </div>
    <div class="dialog-actions inline-actions">
      <JdsButton variant="outline" class="btn outline foot" type="button" data-testid="ledger-date-cancel" @click="emit('close')">취소</JdsButton>
      <JdsButton class="btn primary foot" type="button" data-testid="ledger-date-apply" :disabled="choosingMonth" @click="apply">적용</JdsButton>
    </div>
    <!-- 좁은 화면: 다른 편집 화면처럼 엄지가 닿는 아래에 둔다 (BottomCta 는 ≤900px 에서만 보인다) -->
    <BottomCta>
      <button type="button" class="btn outline" data-testid="ledger-date-cancel-bottom" @click="emit('close')">취소</button>
      <button type="button" class="btn primary" data-testid="ledger-date-apply-bottom" :disabled="choosingMonth" @click="apply">적용</button>
    </BottomCta>
  </div>
</template>

<style scoped>
.picker { display: grid; gap: var(--topbar-gap); }
.cal-head { min-height: var(--field-h); margin-bottom: var(--topbar-gap); }
.arrow { width: var(--ds-icon-target); min-height: var(--ds-icon-target); font-size: var(--ds-icon-control); }
.cal-grid { table-layout: fixed; }
.cal-hcell { font-size: var(--fs-sm); color: var(--mid); }
.cal-day { margin-inline: auto; width: min(100%, var(--field-h)); height: var(--field-h); }
.cal-day[data-in-trip] { background: var(--surface-hover); color: var(--ink); }
.cal-day[data-selected] { border-radius: var(--radius-pill); }
.cal-day[data-selected], .months .btn[aria-pressed=true] {
  background: var(--checked-fill); color: var(--checked-text); font-weight: 700;
}
.months { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--radius); }
.months .btn { min-height: var(--field-h); }
.time-row { display: flex; align-items: center; gap: var(--radius-sm); border-top: thin solid var(--hair); padding-top: var(--topbar-gap); }
.time-row strong { display: inline-flex; gap: var(--radius-sm); align-items: center; margin-inline-end: auto; }
.time-row :deep(.choice-trigger) { min-width: 8ch; }
@media (max-width: 900px) { .inline-actions { display: none; } }
</style>

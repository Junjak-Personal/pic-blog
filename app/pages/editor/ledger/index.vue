<script setup lang="ts">
import type { EditorHeaderAction } from '~/components/EditorListHeader.vue'
import journal from '@iconify-icons/material-symbols/library-books-outline'
import add from '@iconify-icons/material-symbols/add'
import { DEFAULT_CURRENCY, formatMoney, type CurrencyCode } from '#shared/utils/extras'
import { formatRange, localIso } from '#shared/utils/format'
definePageMeta({ layout: 'editor' })
useHead({ title: '여행 가계부 — pic·blog' })
const { data: posts, status, refresh } = useFetch('/api/ledgers', { lazy: true })
const open = ref(false)
const title = ref('')
const start = ref('')
const end = ref('')
const currency = ref<CurrencyCode>(DEFAULT_CURRENCY)
const busy = ref(false)
const error = ref('')
const headerActions = [
  { kind: 'link', to: '/editor', label: '기록 관리', icon: journal, testId: 'ledger-editor-open' },
  { kind: 'button', activate: newTrip, label: '새 여행', icon: add, testId: 'ledger-trip-add', primary: true },
] satisfies EditorHeaderAction[]

function newTrip() {
  start.value = localIso(Date.now()).slice(0, 10)
  end.value = start.value
  title.value = ''
  error.value = ''
  open.value = true
}
async function createTrip() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const trip = await $fetch('/api/ledgers', { method: 'POST', body: { title: title.value, start_date: start.value, end_date: end.value || start.value, currency: currency.value } })
    await navigateTo('/editor/ledger/' + trip.slug)
  } catch { error.value = '여행을 만들지 못했습니다. 이름과 기간을 확인하고 다시 시도해 주세요.' }
  finally { busy.value = false }
}
</script>
<template>
  <div class="ledger-page">
    <EditorListHeader title="여행 가계부" home-test-id="ledger-home-open" :actions="headerActions" />
    <main class="ledger-home">
      <form v-if="open" class="trip-form" @submit.prevent="createTrip">
        <h2>새 여행</h2>
        <label>여행 이름<input v-model.trim="title" class="input" required maxlength="100" data-testid="ledger-title-input" placeholder="예: 다카야마 여행"></label>
        <div>여행 기간<PeriodPicker v-model:started-at="start" v-model:ended-at="end" /></div>
        <div>기본 통화 <CurrencySelect v-model="currency" label="기본 통화" /></div>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions"><button class="btn outline" type="button" data-testid="ledger-trip-cancel" @click="open=false">취소</button><button class="btn primary" :disabled="busy" data-testid="ledger-trip-save">여행 시작</button></div>
      </form>
      <p v-if="status==='pending'" role="status">여행을 불러오는 중…</p>
      <div v-else-if="status==='error'" role="alert">여행을 불러오지 못했습니다. <button class="btn outline" data-testid="ledger-list-retry" @click="refresh()">다시 시도</button></div>
      <p v-else-if="!posts?.length">아직 여행이 없습니다. 새 여행을 만들어 첫 소비를 기록하세요.</p>
      <!-- 두 줄 고정: 제목 | 금액 / 기간 | 건수. 통화가 몇 개든 카드 높이가 같다. -->
      <NuxtLink v-for="(p,i) in posts" :key="p.id" :to="'/editor/ledger/'+p.slug" class="trip" :data-testid="'ledger-trip-open-'+i">
        <b class="trip-title">{{ p.title }}</b>
        <span class="trip-amount" :data-testid="'ledger-trip-amount-'+i">
          <b v-if="p.converted_krw !== null">{{ formatMoney(p.converted_krw, 'KRW') }}</b>
          <template v-else-if="p.totals[0]">
            <b>{{ formatMoney(p.totals[0].amount, p.totals[0].currency) }}</b>
            <span v-if="p.totals.length > 1" class="more"><span aria-hidden="true">+{{ p.totals.length - 1 }}</span><span class="visually-hidden">외 {{ p.totals.length - 1 }}개 통화</span></span>
          </template>
        </span>
        <span class="trip-meta">{{ formatRange(p.started_at, p.ended_at) }}</span>
        <span class="trip-meta trip-count">{{ p.entry_count ? p.entry_count + '건' + (p.converted_krw !== null ? ' · 원화 환산' : '') : '소비 없음' }}</span>
      </NuxtLink>
    </main>
  </div>
</template>
<style scoped>
.ledger-page { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.ledger-home{align-self:center;width:min(100%,64rem);flex:1;min-height:0;overflow:auto;padding:var(--topbar-x);color:var(--ink)}
.actions{display:flex;align-items:center;gap:var(--radius);flex-wrap:wrap}
h2{font-size:var(--fs-2xl)}
.trip-form{background:var(--s2);border:thin solid var(--hair);border-radius:var(--radius-lg);padding:var(--topbar-gap);margin-bottom:var(--radius)}
/* 기록 관리(editor/index.vue)의 행과 같은 면·테두리·여백 — 두 화면이 한 앱으로 보이게 한다. */
.trip{
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:baseline;gap:var(--radius-sm) var(--topbar-gap);
  margin-bottom:var(--radius);padding:var(--topbar-gap);color:var(--ink);font-variant-numeric:tabular-nums;
  background:var(--s2);border:thin solid var(--hair);border-radius:var(--radius-lg);
  transition:border-color var(--duration-fast) var(--ease-out);
}
.trip:hover{border-color:var(--border-hover)}
.trip-title{font-size:var(--fs-xl);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.trip-amount{display:inline-flex;align-items:baseline;justify-self:end;gap:var(--radius-sm);white-space:nowrap}
.trip-meta{font-size:var(--fs-sm);color:var(--mid)}
.trip-count{justify-self:end;white-space:nowrap}
.more{padding:0 var(--radius-sm);border:thin solid var(--border-control);border-radius:var(--radius-pill);color:var(--mid);font-size:var(--fs-xs);font-weight:600}
.visually-hidden{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.trip-form{display:grid;gap:var(--topbar-gap)}.actions{justify-content:flex-end}label{display:grid;gap:var(--radius-sm)}
@media (max-width:900px){.ledger-home{padding:var(--topbar-gap) var(--topbar-x-sm)}}
</style>

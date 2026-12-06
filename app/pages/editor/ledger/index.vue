<script setup lang="ts">
import { DEFAULT_CURRENCY, type CurrencyCode } from '#shared/utils/extras'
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
  <main class="ledger-home">
    <header><NuxtLink to="/editor" class="btn outline" data-testid="ledger-editor-open">기록 관리</NuxtLink><h1>여행 가계부</h1><button class="btn primary" data-testid="ledger-trip-add" @click="newTrip">새 여행</button></header>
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
    <NuxtLink v-for="(p,i) in posts" :key="p.id" :to="'/editor/ledger/'+p.slug" class="trip" :data-testid="'ledger-trip-open-'+i"><b>{{p.title}}</b><span>{{formatRange(p.started_at,p.ended_at)}}</span></NuxtLink>
  </main>
</template>
<style scoped>
.ledger-home{align-self:center;width:min(100%,64rem);flex:1;min-height:0;overflow:auto;padding:var(--topbar-x);color:var(--ink)}
header,.actions,.trip{display:flex;align-items:center;gap:var(--radius);flex-wrap:wrap}
header{margin-bottom:var(--topbar-x)}h1{font-size:var(--fs-display);flex:1}h2{font-size:var(--fs-2xl)}
.trip,.trip-form{background:var(--s1);border:thin solid var(--hair);border-radius:var(--radius-lg);padding:var(--topbar-gap);margin-bottom:var(--radius)}
.trip{color:var(--ink);justify-content:space-between}.trip span{font-size:var(--fs-md);color:var(--mid)}
.trip-form{display:grid;gap:var(--topbar-gap)}.actions{justify-content:flex-end}label{display:grid;gap:var(--radius-sm)}
</style>

<script setup lang="ts">
import AppBack from '~/components/AppBack.vue'
import ErrorNote from '~/components/ErrorNote.vue'
import BottomCta from '~/components/BottomCta.vue'
import RadiusSlider from '~/components/RadiusSlider.vue'
/**
 * 새 기록 — 업로드. 아트보드 1g.
 * 1 사진 선택(여러 묶음을 이어서) → 2 포인트 경계 + 반경 → 3 업로드 → /editor/[slug]
 *
 * 예전엔 네 단계였는데 2단계가 「검사 결과」였다. 검사는 몇 초짜리 진행 막대였고 그 «결과»는
 * 정작 3단계 화면 위에 떴다 — 고르자마자 1에서 3으로 건너뛰는 것처럼 보였다. 검사는
 * 1단계 안의 한 구간으로 넣고, 단계는 사용자가 «결정»하는 지점으로만 나눈다.
 */
import { formatDate, formatGap, formatTime, localIso } from '#shared/utils/format'
import { MAX_PER_SELECTION, skipNotice, summarizeSkipped } from '~/utils/exif'

definePageMeta({ layout: 'editor' })

const router = useRouter()
const flow = useUploadFlow()

const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const activeCluster = ref<string | null>(null)

const steps = [
  { n: 1, label: '사진 선택' },
  { n: 2, label: '포인트 경계' },
  { n: 3, label: '업로드' },
] as const

const currentStep = computed(() => {
  if (flow.stage.value === 'preview') return 2
  if (flow.stage.value === 'uploading' || flow.stage.value === 'done') return 3
  return 1 // idle · loading · scanning · picked — 전부 「고르는 중」이다
})

function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`
}

/** 껍데기면 PhotoKit, 아니면 파일 입력 — flow.pick 이 가르고 진행률까지 맡는다 */
function pick() {
  void flow.pick(fileInput.value)
}

/*
 * 🔴 push 가 아니라 replace 다. 업로드가 끝나면 이 화면(/editor/new)은 «되돌아갈 곳»이
 *    아니다 — 기록은 이미 만들어졌고, 여기로 돌아오면 빈 업로드 화면이 뜬다.
 *    편집 화면에서 뒤로 가면 기록 목록으로 가야 한다.
 */
async function confirm() {
  await flow.confirm()
  if (flow.stage.value === 'done' && !flow.failed.value.length && flow.createdSlug.value) {
    await router.replace(`/editor/${flow.createdSlug.value}`)
  }
}

async function retry() {
  await flow.retryFailed()
  if (!flow.failed.value.length && flow.createdSlug.value) {
    await router.replace(`/editor/${flow.createdSlug.value}`)
  }
}

/**
 * 부분 실패의 출구는 셋이다 — 다시 하기 · 올라간 것만 살리기 · 없던 일로.
 *
 * 셋을 한 줄에 늘어놓지 않는 이유: 「재시도」는 거의 언제나 옳은 답이고 나머지 둘은
 * 「재시도가 소용없다」고 판단한 뒤에야 고르는 답이다(HEIC 처럼 이 브라우저에서 영영
 * 변환되지 않는 사진이 그렇다). 그래서 한 겹 뒤에 둔다.
 */
const settling = ref(false)

/** 「업로드 분 반영」 — 안 올라간 행만 떼고 편집으로 */
async function keepUploaded() {
  await flow.keepUploaded()
  if (flow.createdSlug.value) await router.replace(`/editor/${flow.createdSlug.value}`)
}

async function cancelUpload() {
  const ok = await askConfirm({
    title: '올린 것을 전부 취소할까요?',
    body: `방금 만든 기록이 통째로 지워집니다. 고른 사진 ${flow.scanned.value.length}장은 그대로 남아 다시 확정할 수 있습니다.`,
    confirmLabel: '전부 취소',
    cancelLabel: '그대로 두기',
    danger: true,
  })
  if (!ok) return
  await flow.cancelUpload()
  settling.value = false
}

/**
 * 지금 나가면 하던 일이 사라지는가.
 *
 * 가져오기·검사는 고른 사진이 통째로 날아가고, 업로드는 «절반만 올라간 기록»이 남는다
 * (매니페스트는 이미 서버에 갔으므로 사진 없는 포인트가 생긴다). 셋 다 묻고 나가야 한다.
 */
const busy = computed(() => ['loading', 'scanning', 'uploading'].includes(flow.stage.value))

/**
 * ← 의 행동. 단계마다 다르다.
 *  2단계  → 페이지를 떠나지 않고 1단계로 (고른 사진을 버리지 않는다)
 *  진행 중 → 묻는다
 *  그 외  → 평소대로 뒤로
 */
async function onBack() {
  if (flow.stage.value === 'preview') {
    flow.backToPick()
    return
  }
  if (busy.value) {
    const ok = await askConfirm({
      title: flow.stage.value === 'uploading' ? '올리는 중입니다' : '사진을 준비하는 중입니다',
      body: flow.stage.value === 'uploading'
        ? '지금 나가면 일부만 올라간 채로 기록이 남습니다. 사진 없는 포인트가 생길 수 있습니다.'
        : '지금 나가면 고른 사진이 모두 사라집니다.',
      confirmLabel: '나가기',
      cancelLabel: '계속하기',
      danger: true,
    })
    if (!ok) return
  }
  if (window.history.length > 1) router.back()
  else await navigateTo('/editor')
}
</script>

<template>
  <div class="page">
    <!--
      🔴 단계와 무관하게 늘 DOM 에 있어야 한다. idle 구간 안에 두면 「사진 더 선택」을
         누르는 순간(picked · preview) ref 가 null 이라 선택기가 열리지 않는다.
         add/[slug].vue 에서 실제로 그렇게 깨졌던 자리다.
    -->
    <input ref="fileInput" type="file" accept="image/*" multiple hidden>

    <!-- 단계 표시 + 확정 버튼 -->
    <header class="topbar">
      <!-- 뒤로는 왼쪽 ← 하나다. 데스크탑에만 있던 우측 「뒤로」 텍스트 버튼은 걷어냈다 —
           같은 일을 하는 길이 헤더 양 끝에 하나씩 있었다.
           2단계에서는 ← 가 페이지를 떠나는 게 아니라 1단계로 돌아간다 (고른 사진을 버리지 않는다) -->
      <AppBack
        always
        fallback="/editor"
        :label="flow.stage.value === 'preview' ? '사진 선택으로' : '기록 목록으로'"
        :intercept="onBack"
      />

      <ol class="steps">
        <li v-for="(s, i) in steps" :key="s.n" class="step">
          <span class="bullet" :class="{ on: currentStep === s.n, done: currentStep > s.n }">
            <svg v-if="currentStep > s.n" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5l10 -10" /></svg>
            <template v-else>{{ s.n }}</template>
          </span>
          <span class="step-label" :class="{ on: currentStep >= s.n, now: currentStep === s.n }">{{ s.label }}</span>
          <span v-if="i < steps.length - 1" class="step-rule" />
        </li>
      </ol>

      <div class="top-actions">
        <!-- 라벨은 «되돌아가는 곳»이다. 「사진 더 선택」이면 1단계의 같은 이름 버튼(선택기를 여는)과 헷갈린다 -->
        <button v-if="flow.stage.value === 'preview'" type="button" class="btn ghost mono wide-only" @click="flow.backToPick()">
          사진 선택으로
        </button>
        <button
          v-if="flow.stage.value === 'preview'"
          type="button"
          class="btn primary mono wide-only"
          :disabled="!flow.clusters.value.length"
          @click="confirm"
        >
          포인트 {{ flow.clusters.value.length }}개로 확정
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
        </button>
      </div>
    </header>

    <!-- 모바일 1단계: 더 고르기 / 다음. 이 화면에서 손가락이 닿는 곳은 여기뿐이다 -->
    <BottomCta
      v-if="flow.stage.value === 'picked' && flow.scanned.value.length"
      :note="`사진 ${flow.scanned.value.length}장 선택됨`"
    >
      <button type="button" class="btn ghost mono" @click="pick()">사진 더 선택</button>
      <button type="button" class="btn primary mono" @click="flow.toBoundary()">
        포인트 경계 지정
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
      </button>
    </BottomCta>

    <!-- 모바일 1단계 시작: 사진 선택도 다른 단계처럼 엄지가 닿는 아래에 둔다 -->
    <BottomCta v-else-if="flow.stage.value === 'idle'">
      <button type="button" class="btn primary mono" data-testid="new-pick-bottom" @click="pick()">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2" /><path d="M7 9l5 -5l5 5" /><path d="M12 4l0 12" /></svg>
        사진 선택
      </button>
    </BottomCta>

    <!-- 모바일: 확정은 화면 아래에서. 반경 슬라이더를 만지다 바로 누르는 흐름이다 -->
    <BottomCta
      v-else-if="flow.stage.value === 'preview'"
      :note="`사진 ${flow.scanned.value.length}장 · 반경 ${flow.radius.value}m`"
    >
      <button type="button" class="btn primary mono" :disabled="!flow.clusters.value.length" @click="confirm">
        포인트 {{ flow.clusters.value.length }}개로 확정
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
      </button>
    </BottomCta>

    <!-- 1단계 — 파일 선택 -->
    <section v-if="flow.stage.value === 'idle'" class="empty stage-entry idle">
      <span class="empty-icon">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8h.01" /><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12" /><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5" /><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3" /></svg>
      </span>
      <h3>사진을 선택하세요</h3>
      <p>사진의 위치와 촬영 시간으로 여행 경로를 만듭니다.</p>
      <button type="button" class="btn primary mono big wide-only" @click="pick()">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2" /><path d="M7 9l5 -5l5 5" /><path d="M12 4l0 12" /></svg>
        사진 선택
      </button>
      <!-- 아이폰 Safari 는 고른 뒤 OS 가 사진을 넘겨줄 때까지 진행률을 그릴 수 없다 — 미리 말해둔다 -->
      <p class="mono pick-hint">한 번에 {{ MAX_PER_SELECTION }}장까지 고를 수 있습니다. 사진이 많으면 가져오는 데 잠시 걸립니다.</p>
    </section>

    <!--
      1단계 (계속) — 두 구간 다 진행률을 그린다.
      가져오기는 껍데기가 사진첩에서 원본을 꺼내는 시간이고(500장이면 여러 초),
      검사는 그 원본의 EXIF 를 읽는 시간이다. 둘 다 조용하면 멈춘 것처럼 보인다.
    -->
    <section v-else-if="flow.stage.value === 'loading'" class="empty stage-entry">
      <h3>사진을 가져오는 중</h3>
      <p class="mono scan-count">
        {{ flow.loadProgress.value.done }} / {{ flow.loadProgress.value.total }}
      </p>
      <ProgressBar :value="flow.loadProgress.value.done" :total="flow.loadProgress.value.total" label="사진 가져오기" />
      <p class="hint mono">사진첩에서 원본을 꺼내고 있습니다</p>
    </section>

    <section v-else-if="flow.stage.value === 'scanning'" class="empty stage-entry">
      <h3>사진을 검사하는 중</h3>
      <p class="mono scan-count">
        {{ flow.scanProgress.value.done }} / {{ flow.scanProgress.value.total }}
      </p>
      <ProgressBar :value="flow.scanProgress.value.done" :total="flow.scanProgress.value.total" label="사진 검사" />
      <p class="hint mono">EXIF 를 읽고 좌표가 없는 사진을 걸러냅니다</p>
    </section>

    <!-- 고른 목록(1단계) · 포인트 경계(2단계) — 검사 결과 줄은 둘이 함께 쓴다 -->
    <template v-else-if="flow.stage.value === 'picked' || flow.stage.value === 'preview'">
      <div class="scanbar">
        <span class="ok">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5l10 -10" /></svg>
          {{ flow.scanned.value.length }}장 통과
        </span>
        <template v-if="flow.skipped.value.length">
          <span class="rule" />
          <span class="skip">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 8.5l.5 -.5" /><path d="M14.121 14.111a3 3 0 1 0 -4.242 -4.24" /><path d="M9.13 9.13a8.28 8.28 0 0 0 -1.13 1.87c1.4 2.3 3.4 4 6 4a5.6 5.6 0 0 0 2.13 -.4" /><path d="M3 3l18 18" /></svg>
            {{ flow.skipped.value.length }}장 제외 — {{ summarizeSkipped(flow.skipped.value) }}
          </span>
        </template>
        <span class="scanbar-note mono">스크린샷·메신저로 받은 사진은 좌표가 지워진 상태로 저장됩니다</span>
      </div>

      <!-- 조치가 따라붙는 제외(상한 초과 · 이미 올라간 사진)는 한 줄로 따로 말한다 -->
      <p v-if="skipNotice(flow.skipped.value)" class="mono notice">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8h.01" /><path d="M11 12h1v4h1" /></svg>
        {{ skipNotice(flow.skipped.value) }}
      </p>

      <!-- 통과한 사진이 하나도 없다 — 사유는 아래 목록이 한 장씩 말한다 -->
      <section v-if="!flow.scanned.value.length" class="empty stage-entry">
        <h3>올릴 수 있는 사진이 없습니다</h3>
        <p>스크린샷이나 메신저로 받은 사진은 좌표가 지워진 상태로 저장됩니다. 같은 사진이 두 번 들어간 경우도 한 장만 남깁니다.</p>
        <SkippedList :files="flow.skipped.value" />
        <button type="button" class="btn primary mono" @click="flow.reset(); pick()">
          원본으로 다시 선택
        </button>
      </section>

      <!--
        1단계에 «머무는» 화면. 사진첩이 한 번에 넘겨주는 양에 상한이 있어 한 기록을 채우려면
        여러 번 골라야 한다 — 고른 것을 여기 쌓아두고, 다 됐을 때 사용자가 다음으로 넘긴다.
      -->
      <section v-else-if="flow.stage.value === 'picked'" class="empty picked">
        <span class="tick">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5l10 -10" /></svg>
        </span>
        <h3>사진 {{ flow.scanned.value.length }}장 선택됨</h3>
        <p class="mono picked-range">{{ flow.provisionalTitle.value }}</p>
        <p>더 올릴 사진이 남았으면 이어서 고르세요. 다 골랐으면 다음 단계에서 포인트 경계를 정합니다.</p>
        <SkippedList v-if="flow.skipped.value.length" :files="flow.skipped.value" />
        <div class="actions wide-only">
          <button type="button" class="btn ghost mono" @click="pick()">사진 더 선택</button>
          <button type="button" class="btn primary mono" @click="flow.toBoundary()">
            포인트 경계 지정
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
          </button>
        </div>
      </section>

      <div v-else class="preview">
        <div class="map-area">
          <ClusterPreviewMap
            :clusters="flow.clusters.value"
            :shots="flow.scanned.value"
            :active="activeCluster"
            @select="activeCluster = $event"
          />

          <div class="panel">
            <RadiusSlider v-model="flow.radius.value" label="클러스터 반경" />
            <div class="metrics">
              <span class="metric">
                <span class="metric-label mono">사진</span>
                <span class="mono metric-mono">{{ flow.scanned.value.length }}장</span>
              </span>
              <svg class="arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l14 0" /><path d="M13 18l6 -6" /><path d="M13 6l6 6" /></svg>
              <span class="metric">
                <span class="metric-label mono">포인트</span>
                <span class="metric-value">
                  <b>{{ flow.clusters.value.length }}</b><span class="mono unit">개</span>
                </span>
              </span>
              <span class="metric-rule" />
              <span class="metric">
                <span class="metric-label mono">날짜·시간으로 끊김</span>
                <span class="mono gapc">{{ flow.dayCount.value + flow.gapCount.value }}곳</span>
              </span>
              <span class="footnote mono">합류할 때마다 중심이<br>다시 계산됩니다</span>
            </div>
          </div>
        </div>

        <aside class="side">
          <div class="side-head">
            <span class="mono side-title">잠정 포인트 {{ flow.clusters.value.length }}</span>
            <span class="mono side-sub">반경 {{ flow.radius.value }}m</span>
          </div>
          <ol class="scroll-y cluster-list">
            <li
              v-for="(c, i) in flow.clusters.value"
              :key="i"
              class="row"
              :class="{ on: activeCluster === `c${i}` }"
              @click="activeCluster = `c${i}`"
            >
              <span class="num mono">
                {{ String(i + 1).padStart(2, '0') }}
                <span
                  v-if="c.gap || c.dayBreak"
                  class="gap-badge"
                  :title="c.dayBreak ? '날짜가 바뀌어 끊김' : '시간 공백으로 끊김'"
                >
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 7v5l3 2" /><circle cx="12" cy="12" r="9" /></svg>
                </span>
              </span>
              <span class="row-main">
                <span class="row-name">{{ formatTime(localIso(c.tStart)) }} · 퍼짐 {{ c.spread }}m</span>
                <!-- 끊긴 «이유»를 그대로 적는다: 시간이면 공백, 날짜면 그 날짜 자체가 이유다 -->
                <span class="mono row-sub" :class="{ gap: c.gap || c.dayBreak }">
                  {{ c.gap ? formatGap(c.gapMinutes) : formatDate(localIso(c.tStart)) }}
                </span>
              </span>
              <span class="mono row-count">{{ c.shots.length }}장</span>
            </li>
          </ol>
          <div class="side-foot mono">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 8h.01" /><path d="M11 12h1v4h1" /></svg>
            포인트 이름은 다음 단계에서 씁니다
          </div>
        </aside>

        <aside class="table-card">
          <div class="table-head">
            <span class="mono t-title">반경별 결과</span>
            <span class="mono t-sub">사진 {{ flow.scanned.value.length }}장 · 기존 포인트 0개</span>
          </div>
          <div class="table-rows">
            <button
              v-for="r in flow.radiusTable.value"
              :key="r.radius"
              type="button"
              class="t-row"
              :class="{ on: r.radius === flow.radius.value }"
              @click="flow.radius.value = r.radius"
            >
              <span class="mono t-label">{{ r.radius }}m</span>
              <span class="t-bar">
                <span
                  class="t-fill"
                  :style="{ width: `${(r.count / Math.max(1, flow.radiusTable.value[0]!.count)) * 100}%` }"
                />
              </span>
              <span class="mono t-count">{{ r.count }}개</span>
            </button>
          </div>
          <ul class="rules">
            <li>이 슬라이더가 포인트 병합·분할 UI 를 전부 대체합니다</li>
            <li>사진이 합류할 때마다 클러스터 중심이 평균 좌표로 다시 계산됩니다</li>
            <li>촬영 날짜가 바뀌면 같은 자리라도 끊습니다 — 포인트는 하루에 속합니다</li>
            <li>같은 날 안에서 90분 이상 비면 거리와 무관하게 끊습니다 — 지도에서 점선과 시계 표식으로 보입니다</li>
          </ul>
          <p class="rules-foot mono">
            묶는 규칙: 촬영 시각 순으로 훑으며 진행 중인 포인트의 중심에서 반경을 벗어나거나
            날짜가 바뀌면 새 포인트를 연다. 확정하면 업로드가 시작되고, 이후 중심 좌표는 고정됩니다.
          </p>
        </aside>
      </div>
    </template>

    <!--
      3단계 — 업로드 진행률 · 부분 실패 (아트보드 1c)

      🔴 실패 목록도 조치 버튼도 «끝난 뒤»(done)에만 낸다. 예전에는 첫 실패가 나는 순간
         올리는 중에도 버튼이 떴는데, 그걸 누르면 아직 안 올라간 사진의 원본을 놓아버려
         («건너뛰고 저장»이 그랬다) 남은 사진이 전부 변환 실패로 떨어졌다 — 포인트는
         있는데 이미지가 전부 깨진 기록이 그렇게 만들어졌다. 진행 중에는 숫자로만 알린다.
    -->
    <section v-else class="empty stage-entry">
      <h3 v-if="flow.stage.value === 'uploading'">업로드 중</h3>
      <h3 v-else-if="flow.failed.value.length">사진 {{ flow.failed.value.length }}장이 올라가지 않았습니다</h3>
      <h3 v-else>저장했습니다</h3>

      <ProgressBar :value="flow.uploadPercent.value" label="사진 업로드" />
      <!-- 퍼센트만으로는 「얼마나 남았는지」가 안 잡힌다 — 장수를 앞에 둔다 -->
      <p class="mono progress-line">
        업로드 {{ flow.uploaded.value }} / {{ flow.totalPhotos.value }}장 ({{ flow.uploadPercent.value }}%)
        <template v-if="flow.failed.value.length">· 실패 {{ flow.failed.value.length }}장</template>
      </p>

      <ErrorNote class="error" :message="flow.errorMessage.value" @close="flow.errorMessage.value = null" />

      <template v-if="flow.stage.value === 'done' && flow.failed.value.length">
        <ul class="failed">
          <li v-for="f in flow.failed.value" :key="f.key">
            <span class="mono f-name">{{ f.name }}</span>
            <span class="mono f-why">{{ f.reason }} · {{ formatBytes(f.bytes) }}</span>
          </li>
        </ul>

        <div v-if="!settling" class="actions">
          <button type="button" class="btn primary mono" @click="retry">
            {{ flow.failed.value.length }}장 재시도
          </button>
          <button type="button" class="btn ghost mono" @click="settling = true">편집으로</button>
        </div>
        <template v-else>
          <p class="mono settle-ask">
            올라가지 않은 {{ flow.failed.value.length }}장을 어떻게 할까요?
          </p>
          <div class="actions">
            <button type="button" class="btn danger mono" @click="cancelUpload">전부 취소</button>
            <span class="settle-gap" />
            <button type="button" class="btn ghost mono" @click="settling = false">돌아가기</button>
            <!-- 올라간 것이 0장이면 반영할 것이 없다 — 사진 없는 기록만 남는다 -->
            <button
              v-if="flow.uploaded.value"
              type="button"
              class="btn primary mono"
              @click="keepUploaded"
            >
              올라간 {{ flow.uploaded.value }}장만 반영
            </button>
          </div>
        </template>
      </template>
    </section>
  </div>
</template>


<style scoped>
/* position: relative — 하단 CTA 가 이 칸의 바닥에 붙는다 (BottomCta 의 🔴) */
.page { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }

/* 상단 단계바 */
.topbar {
  height: var(--topbar-h);
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 0 var(--topbar-x);
  border-bottom: 1px solid var(--hair);
  /*
   * standalone 은 레이아웃 뷰포트가 상태바 밑까지 올라간다. 상단바가 직접
   * 안전영역만큼 자라면서 자기 불투명 배경으로 그 구간을 덮어야 한다 —
   * 투명한 채로 두면 시스템이 그 위에 합성해 헤더가 흐려 보인다.
   * 이 선언들은 블록 끝에 있어야 위의 padding/background 단축 선언을 이긴다.
   * 브라우저에서는 인셋이 0 이라 원래 모습 그대로다.
   */
  padding-top: var(--top-inset);
  height: calc(var(--topbar-h) + var(--top-inset));
  background: var(--s0);
}
/* ← 는 왼쪽 끝, 단계바는 오른쪽으로 민다. 확정 버튼이 있는 단계에서는 그 왼쪽에 선다 */
.steps { display: flex; align-items: center; gap: 0; margin: 0 0 0 auto; padding: 0; list-style: none; }
.step { display: flex; align-items: center; gap: 8px; }
.bullet {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  flex: none;
  border-radius: 50%;
  background: rgb(var(--acc-rgb) / 0.12);
  border: 1px solid rgb(var(--mid-rgb) / 0.2);
  font-family: var(--font-mono);
  font-size: var(--fs-2xs);
  font-weight: 600;
  color: var(--faint);
}
.bullet.done { background: var(--acc); border-color: var(--acc); color: var(--s0); }
.bullet.on { background: var(--ink); border-color: var(--ink); color: var(--s0); }
.step-label { font-size: var(--fs-md); color: var(--faint); white-space: nowrap; }
.step-label.on { color: var(--ink); }
.step-rule { width: 22px; height: 1px; background: rgb(var(--mid-rgb) / 0.18); margin: 0 12px; }

.top-actions { display: flex; align-items: center; gap: 14px; flex: none; }

/* 버튼은 base.css 의 .btn 한 벌을 쓴다 */

/* 검사 결과 바 */
.scanbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 13px 24px;
  border-bottom: 1px solid var(--hair);
  background: rgb(var(--acc-rgb) / 0.04);
  font-size: var(--fs-md);
}
.scanbar .ok { display: flex; align-items: center; gap: 8px; color: var(--ink); }
.scanbar .ok svg { color: var(--acc); }
.scanbar .skip { display: flex; align-items: center; gap: 8px; color: var(--mid); }
.rule { width: 1px; height: 18px; background: var(--hair); }
.scanbar-note { margin-left: auto; font-size: var(--fs-2xs); color: var(--faint); }

/* 미리보기 3분할 */
.preview { flex: 1; display: grid; grid-template-columns: 1fr 348px 340px; min-height: 0; }
.map-area { position: relative; min-width: 0; }

.panel {
  position: absolute;
  left: 20px;
  bottom: 20px;
  width: 452px;
  max-width: calc(100% - 40px);
  background: rgb(var(--sheet-rgb) / 0.94);
  backdrop-filter: blur(14px);
  border: 1px solid rgb(var(--acc-rgb) / 0.28);
  border-radius: var(--radius-lg);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.metrics {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-top: 12px;
  border-top: 1px solid rgb(var(--mid-rgb) / 0.1);
}
.metric { display: flex; flex-direction: column; gap: 4px; }
.metric-label { font-size: var(--fs-micro); letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); }
.metric-mono { font-size: var(--fs-md); color: var(--mid); }
.metric-value { display: flex; align-items: baseline; gap: 5px; }
.metric-value b {
  font-family: var(--font-display);
  font-size: var(--fs-2xl);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1;
  color: var(--ink);
}
.unit { font-size: var(--fs-2xs); color: var(--deep); }
.gapc { font-size: var(--fs-md); color: var(--acc); }
.arrow { color: var(--faint); flex: none; }
.metric-rule { width: 1px; height: 34px; background: rgb(var(--mid-rgb) / 0.12); }
.footnote { margin-left: auto; font-size: var(--fs-micro); line-height: 1.6; color: var(--faint); text-align: right; }

/* 잠정 포인트 목록 */
.side {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: rgb(var(--s1-rgb) / 0.92);
  border-left: 1px solid var(--hair);
}
.side-head {
  flex: none;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  padding: 15px 18px 13px;
  border-bottom: 1px solid var(--hair);
}
.side-title { font-size: var(--fs-2xs); letter-spacing: 0.14em; text-transform: uppercase; color: var(--mid); }
.side-sub { font-size: var(--fs-2xs); color: var(--faint); }

/* .point-list 와 같은 이유 — overflow 가 없으면 포인트가 많을 때 패널 밖으로 흘러넘친다 */
.cluster-list { flex: 1; min-height: 0; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
.row {
  display: grid;
  grid-template-columns: 28px 1fr auto;
  gap: 11px;
  align-items: center;
  padding: 11px 14px 11px 18px;
  border-bottom: 1px solid var(--hair-soft);
  cursor: pointer;
}
.row:hover { background: rgb(var(--ink-rgb) / 0.06); }
.row.on { background: var(--selected); }
.num {
  position: relative;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font-size: var(--fs-2xs);
  font-weight: 600;
  background: rgb(var(--field-rgb) / 0.94);
  color: var(--mid);
  border: 1px solid rgb(var(--acc-rgb) / 0.6);
}
.row.on .num { background: var(--ink); color: var(--s0); border-color: var(--ink); }
.gap-badge {
  position: absolute;
  right: -6px;
  top: -5px;
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--s0);
  border: 1px solid var(--acc);
  color: var(--acc);
}
.row-main { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.row-name { font-size: var(--fs-lg); line-height: 1.2; color: var(--mid); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row.on .row-name { color: var(--ink); }
.row-sub { font-size: var(--fs-micro); color: var(--faint); white-space: nowrap; }
.row-sub.gap { color: var(--acc); }
.row-count { font-size: var(--fs-2xs); color: var(--faint); white-space: nowrap; }

.side-foot {
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 12px 18px;
  border-top: 1px solid var(--hair);
  font-size: var(--fs-micro);
  line-height: 1.6;
  color: var(--faint);
}
.side-foot svg { flex: none; }

/* 반경별 결과 */
.table-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 22px;
  border-left: 1px solid var(--hair);
  overflow-y: auto;
  scrollbar-width: none;
}
.table-head { display: flex; flex-direction: column; gap: 6px; }
.t-title { font-size: var(--fs-2xs); letter-spacing: 0.14em; text-transform: uppercase; color: var(--deep); }
.t-sub { font-size: var(--fs-micro); color: var(--faint); }

.table-rows { display: flex; flex-direction: column; gap: 7px; }
.t-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 13px;
  border-radius: var(--radius);
  border: 1px solid transparent;
  cursor: pointer;
  text-align: left;
}
.t-row:hover { background: rgb(var(--ink-rgb) / 0.04); }
.t-row.on { background: rgb(var(--acc-rgb) / 0.1); border-color: rgb(var(--acc-rgb) / 0.4); }
.t-label { width: 42px; font-size: var(--fs-sm); color: var(--faint); }
.t-row.on .t-label, .t-row.on .t-count { color: var(--ink); }
/* 「무엇을 해야 하는지」를 말하는 줄이라 눈에 띄어야 한다 */
.pick-hint { max-width: 420px; font-size: var(--fs-2xs); line-height: 1.7; color: var(--faint); }

.t-bar { flex: 1; height: 6px; border-radius: var(--radius-sm); background: rgb(var(--mid-rgb) / 0.1); overflow: hidden; }
.t-fill { display: block; height: 100%; border-radius: var(--radius-sm); background: var(--acc); }
.t-count { width: 44px; text-align: right; font-size: var(--fs-xs); color: var(--faint); }

.rules {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 14px 0 0;
  border-top: 1px solid rgb(var(--mid-rgb) / 0.1);
  list-style: none;
}
.rules li { font-size: var(--fs-md); line-height: 1.6; color: var(--mid); padding-left: 16px; position: relative; }
.rules li::before { content: '·'; position: absolute; left: 4px; color: var(--acc); }
.rules-foot {
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid rgb(var(--mid-rgb) / 0.1);
  font-size: var(--fs-micro);
  line-height: 1.7;
  color: var(--faint);
}

/* 빈 상태 · 진행 상태 공통 */
.empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 40px;
  text-align: center;
  /* 셸이 overflow: hidden 이라 문서 스크롤이 없다 — 짧은 화면(가로 모드 등)에서
     내용이 넘치면 여기서 굴러야 잘리지 않는다 */
  overflow-y: auto;
  /* 한글이 단어 중간(「사진/을」)에서 끊기지 않게 한다 */
  word-break: keep-all;
  text-wrap: pretty;
}
.empty-icon {
  display: grid;
  place-items: center;
  width: 60px;
  height: var(--topbar-h);
  border-radius: var(--radius-xl);
  background: rgb(var(--acc-rgb) / 0.1);
  border: 1px solid var(--hair);
  color: var(--deep);
}
.empty h3 { font-size: var(--fs-display); letter-spacing: -0.02em; color: var(--ink); }
.empty p { max-width: 460px; font-size: var(--fs-lg); line-height: 1.7; color: var(--mid); opacity: 0.85; }
.hint { font-size: var(--fs-2xs); color: var(--faint); }
.scan-count { font-size: var(--fs-xl); color: var(--deep); }

/* 1단계에 머무는 화면 — 「됐다」는 신호와 두 갈래(더 고르기 / 다음) */
.tick {
  display: grid;
  place-items: center;
  width: 60px;
  height: var(--topbar-h);
  border-radius: 50%;
  background: rgb(var(--acc-rgb) / 0.12);
  border: 1px solid rgb(var(--acc-rgb) / 0.4);
  color: var(--acc);
}
.picked-range { font-size: var(--fs-sm); color: var(--faint); }

.progress-line { font-size: var(--fs-xs); color: var(--deep); }

.failed {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: min(460px, 100%);
  margin: 0;
  padding: 0;
  list-style: none;
}
.failed li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 12px;
  background: var(--s2);
  border: 1px solid var(--hair);
  border-radius: var(--radius);
}
.f-name { font-size: var(--fs-2xs); color: var(--mid); }
.f-why { font-size: var(--fs-2xs); color: var(--faint); }
.error { font-size: var(--fs-xs); color: var(--danger); }
.actions { display: flex; align-items: center; gap: 9px; }
/* 되돌릴 수 없는 「전부 취소」는 나머지와 붙여두지 않는다 — 손가락이 미끄러질 자리다 */
.settle-gap { flex: 1; min-width: 24px; }
.settle-ask { margin: 2px 0 0; color: var(--mid); }

@media (max-width: 1240px) {
  .preview { grid-template-columns: 1fr 320px; }
  .table-card { display: none; }
}
/* 모바일 — 4단계 스텝바와 3분할 격자가 390px 에 들어갈 리 없다. 둘 다 푼다. */
@media (max-width: 900px) {
  .topbar { height: auto; min-height: calc(var(--topbar-h-sm) + var(--top-inset)); flex-wrap: wrap; gap: 10px; padding: calc(10px + var(--top-inset)) var(--topbar-x-sm) 10px; }
  /* 스텝바: 지금 단계 라벨만 남기고 나머지는 동그라미만. 완료 단계 라벨까지
     남기면(.on 은 완료도 포함한다) 390px 에서 4번째 동그라미가 화면 밖으로 밀린다 */
  .step-label:not(.now) { display: none; }
  .step-rule { width: 12px; margin: 0 6px; }
  /* 우측 묶음이 비는 폭이라 단계바를 오른쪽 끝으로 밀 이유가 없다 — ← 바로 옆에 둔다 */
  .topbar { justify-content: flex-start; }
  .steps { margin-left: 0; }
  .wide-only { display: none; }
  /* 1단계 시작은 하단 CTA 가 있다 — 가운데 내용이 그 뒤에 가리지 않게 한다 */
  .empty.idle { padding-bottom: calc(var(--cta-h, 0px) + var(--topbar-gap)); }
  /* 확정은 하단 CTA, 뒤로는 좌측 ← 로 갔다 — 우측 묶음은 모바일에서 빈다 */
  .top-actions { display: none; }
  /* 하단 CTA 에 가리지 않게 목록 끝을 비운다 */
  .side { padding-bottom: calc(var(--cta-h) + env(safe-area-inset-bottom)); }
  .picked { padding-bottom: calc(40px + var(--cta-h) + env(safe-area-inset-bottom)); }

  .scanbar { flex-wrap: wrap; gap: 10px 14px; padding: 11px 16px; font-size: var(--fs-sm); }
  .scanbar-note { display: none; }

  /* 격자를 풀고 이 칸 하나가 굴러가게 둔다. 지도는 명시적 높이가 필요하다 — 1fr 은 0 으로 눌린다 */
  .preview { display: block; min-height: 0; flex: 1; overflow-y: auto; overscroll-behavior: contain; }
  /* 45dvh 면 반경 패널이 지도를 거의 다 덮는다 — 패널 위로 지도가 남게 잡는다 */
  .map-area { height: 56dvh; }
  .side { border-left: 0; border-top: 1px solid var(--hair); max-height: 45dvh; }

  /* 반경 패널: 452px 고정폭 + 안 접히는 metrics 행 때문에 화면 밖으로 밀렸다 */
  .panel {
    width: auto;
    left: 12px;
    right: 12px;
    bottom: 12px;
    max-width: none;
    padding: 12px 14px;
    gap: 10px;
  }
  .metrics { flex-wrap: wrap; gap: 10px 12px; padding-top: 10px; }
  .metric-rule { display: none; }
  .footnote { margin-left: 0; text-align: left; flex-basis: 100%; }
}
</style>

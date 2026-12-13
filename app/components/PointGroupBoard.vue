<script setup lang="ts">
/**
 * 편집 2단계 「포인트 편집」 — 이 기록의 사진 전부를 포인트별 그룹으로 늘어놓는다.
 *
 * 여기서 하는 것: 사진을 다른 포인트로 옮기기 · 포인트 안 순서 바꾸기 ·
 * 사진을 끌어내 새 포인트로 분리하기 · 사진 삭제 · 기록 커버 지정.
 *
 * 🔴 여기서 고르는 「커버」는 «기록» 커버다 (목록 카드에 뜨는 한 장).
 *    포인트마다의 대표 썸네일(지도 마커에 뜨는 것)은 3단계가 따로 고른다 — 다른 값이다.
 * 포인트 이름·태그·본문은 3단계 몫이라 여기서는 이름을 읽기만 한다.
 *
 * 포인트를 지우는 «버튼»은 없다. 마지막 사진이 빠져나가면 포인트도 같이 사라지므로
 * 삭제 경로가 이미 하나 있고, 버튼을 따로 두면 같은 일을 하는 길이 둘이 된다.
 * 대신 사라지는 순간을 반드시 확인받는다 (부모의 confirmVanish).
 *
 * 상태는 이 컴포넌트가 갖지 않는다 — 부모의 초안이 SSOT 이고 여기서는 «무엇을 어디로»만
 * 올려보낸다. 보드가 자기 배열을 따로 들면 저장 직전에 둘이 갈린다.
 *
 * 「빈 포인트」는 존재할 수 없다. 새 포인트는 사진을 끌어내야만 생기고, 마지막 한 장이
 * 빠져나간 그룹은 그 자리에서 사라진다 — 지도에 좌표만 남은 유령을 만들지 않기 위해서다.
 */
import BoardMap, { type BoardMapPoint } from '~/components/BoardMap.vue'
import PhotoTile from '~/components/PhotoTile.vue'
import { DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRoot, DropdownMenuTrigger } from 'reka-ui'
import type { Photo } from '#shared/types/db'
import { centroid } from '#shared/utils/cluster'
import { distanceM, sameSpot } from '#shared/utils/geo'
import { pointThumb } from '~/utils/img'
import { useTileDrag, type DragFrom, type DragOver } from '~/composables/useTileDrag'
import { usePickMode } from '~/composables/usePickMode'

export interface BoardGroup {
  /** 초안 id. 음수면 아직 서버에 없는 새 포인트다. */
  id: number
  title: string
  photos: Photo[]
  /** 지금 지도에 찍히는 자리. 새 포인트에서 null이면 대표 사진 위치를 사용한다. */
  anchor: { lat: number; lng: number } | null
  /** 이 포인트의 대표 사진. null 이면 첫 사진 (지도 마커와 같은 규칙). */
  coverPhotoId: number | null
}

const props = defineProps<{
  groups: BoardGroup[]
  /** 지금 기록 커버인 사진 id */
  coverId: number | null
  /** 포인트별 사진 추가를 막는 이유. null 이면 열려 있다. */
  addBlocked?: string | null
}>()

const emit = defineEmits<{
  /** 사진 한 장이 어디에서 어디로 — 새 포인트면 over.groupId 가 null 이다 */
  drop: [from: DragFrom, over: DragOver]
  removePhoto: [id: number]
  pickCover: [id: number]
  /** 이 포인트를 어느 자리에 찍을지 */
  setAnchor: [groupId: number, kind: 'centroid' | 'cover']
  /** 사진을 크게 본다 — 그 포인트 안에서만 좌우로 넘긴다 */
  openPhoto: [groupId: number, index: number]
  /** 이 포인트에 사진을 붙인다 — 좌표와 상관없이 이 포인트로 들어간다 */
  addToPoint: [groupId: number]
  /** 이 포인트의 사진을 촬영 시각 순으로 다시 늘어놓는다 */
  sortPhotos: [groupId: number]
  add: []
}>()

const drag = useTileDrag((from, over) => emit('drop', from, over))

/**
 * 커버 고르는 중.
 *
 * 모드를 두는 이유: 칸을 그냥 누르는 것은 평소에 아무 일도 안 해야 한다. 상시로
 * 「클릭 = 커버」면 드래그하려다 손이 미끄러진 순간 커버가 바뀌고, 그걸 되돌릴
 * 방법도 눈에 안 보인다. 「지정」을 누른 동안만 칸이 고를 수 있는 것이 된다.
 */
const picking = usePickMode()

function onTileClick(groupId: number, index: number, photoId: number) {
  if (picking.value) {
    picking.value = false
    emit('pickCover', photoId)
    return
  }
  // 🔴 방금 끈 제스처의 뒤따르는 click 은 「보기」가 아니다 (useTileDrag 의 dragged)
  if (drag.dragged.value) {
    drag.dragged.value = false
    return
  }
  emit('openPhoto', groupId, index)
}

const totalPhotos = computed(() => props.groups.reduce((n, g) => n + g.photos.length, 0))

/** 지도에 찍을 것 — 초안의 «지금» 자리다 (저장 전 변경도 그대로 보인다) */
const mapPoints = computed<BoardMapPoint[]>(() =>
  props.groups.flatMap((g, i) => {
    const spot = anchorOf(g)
    return spot ? [{ id: g.id, num: i + 1, name: g.title, lat: spot.lat, lng: spot.lng }] : []
  }),
)

/**
 * 지금 고른 포인트. 목록과 지도가 이 값 하나를 함께 본다 — 어느 쪽에서 골라도
 * 다른 쪽이 따라가야 「같은 것을 가리키고 있다」가 성립한다.
 */
const activeId = ref<number | null>(null)

/**
 * 헤더를 누르면 그 포인트를 고른다 — 목록이 표시되고 지도가 그리로 옮겨간다.
 * 🔴 헤더 안의 버튼(자리 메뉴 · 사진 추가)까지 삼키면 안 된다. 그쪽이 먼저다.
 */
function pickGroup(e: MouseEvent, id: number) {
  if ((e.target as HTMLElement).closest('button, [role="menuitem"]')) return
  activeId.value = id
}

/** 마커를 누르면 그 그룹으로 굴러간다 — 36개짜리 목록에서 눈으로 찾는 건 일이다 */
function scrollToGroup(id: number) {
  activeId.value = id
  const el = document.querySelector<HTMLElement>(`[data-group="${id}"]`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  el?.classList.add('flash')
  setTimeout(() => el?.classList.remove('flash'), 900)
}

/** 끌고 있는 칸인지 — 원본은 흐려두고 고스트가 손끝을 따라간다 */
function isSource(photoId: number) {
  return drag.dragging.value && drag.from.value?.photoId === photoId
}

/** 끼어들 자리 표식. 출발점 바로 앞뒤는 그리지 않는다 — 제자리 놓기는 아무 일도 아니다. */
function isCaret(groupId: number, index: number) {
  const o = drag.over.value
  if (!drag.dragging.value || !o || o.groupId !== groupId || o.index !== index) return false
  const f = drag.from.value
  if (!f || f.groupId !== groupId) return true
  const at = props.groups.find((g) => g.id === groupId)?.photos.findIndex((p) => p.id === f.photoId) ?? -1
  return index !== at && index !== at + 1
}

/* ── 포인트 자리 ───────────────────────────────────────────────────────────
 * 기본은 대표 사진 위치다. 사진이 여러 장이면 명시적으로 사진 평균을 고를 수 있다.
 */
type Spot = { lat: number; lng: number }

/**
 * 그룹 → 대표 사진 (지도 마커에 뜨는 한 장).
 *
 * 규칙은 pointThumb 하나뿐이다 — 「지정이 없거나 그 사진이 지워졌으면 첫 사진」. 여기서
 * 손으로 다시 적으면 배지가 가리키는 사진과 마커에 실제로 뜨는 사진이 갈린다.
 * 한 번에 만들어 두는 이유: 안 그러면 사진 한 장 그릴 때마다 그 그룹을 처음부터 훑어서
 * 그룹 크기에 대해 O(n²) 이 된다 (사진 200장짜리 포인트 하나면 렌더마다 2만 번 비교).
 */
const repPhotos = computed(
  () => new Map(props.groups.map((g) => [g.id, pointThumb({ cover_photo_id: g.coverPhotoId, photos: g.photos })])),
)

function centroidOf(g: BoardGroup): Spot | null {
  return g.photos.length ? centroid(g.photos) : null
}

function coverOf(g: BoardGroup): Spot | null {
  const p = repPhotos.value.get(g.id)
  return p ? { lat: p.lat, lng: p.lng } : null
}

/** 지금 찍히는 자리. 저장 전 새 포인트는 앵커가 없으므로 저장될 값(대표 사진 위치)을 보여준다. */
function anchorOf(g: BoardGroup): Spot | null {
  return g.anchor ?? coverOf(g)
}

function isAt(g: BoardGroup, target: Spot | null) {
  const now = anchorOf(g)
  return !!target && !!now && sameSpot(now, target)
}

/** 누르면 몇 m 움직이는지 — 이미 그 자리면 null 이라 아무것도 안 적는다 */
function moveLabel(g: BoardGroup, target: Spot | null) {
  const now = anchorOf(g)
  if (!target || !now || sameSpot(now, target)) return null
  const d = distanceM([now.lat, now.lng], [target.lat, target.lng])
  return `${d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'} 이동`
}

/**
 * 지금 어느 규칙으로 찍혀 있는가 — 꼬리표 · 메뉴의 「활성」 · aria-label 이 모두 이것 하나를 읽는다.
 *
 * 🔴 사다리를 한 번만 적는다. 두 후보가 같은 지점일 수 있어서(사진 한 장짜리 포인트,
 *    또는 평균이 우연히 대표 사진 위에 떨어진 경우) 우선순위가 필요한데, 세 군데에 각각
 *    적으면 하나만 고쳐진 날 꼬리표와 「활성」과 aria-label 이 서로 다른 말을 한다.
 *    대표 사진이 먼저다. 사진이 한 장이거나 두 후보가 같아도 기본 선택을 표시한다.
 */
type AnchorMode = 'centroid' | 'cover' | 'origin'
const anchorModes = computed(
  () => new Map<number, AnchorMode>(props.groups.map((g) => [
    g.id,
    isAt(g, coverOf(g)) ? 'cover' : isAt(g, centroidOf(g)) ? 'centroid' : 'origin',
  ])),
)
function modeOf(g: BoardGroup): AnchorMode {
  return anchorModes.value.get(g.id) ?? 'origin'
}
/** 헤더 꼬리표 — 아이콘만으로는 무엇으로 잡혀 있는지 알 수 없다 */
const MODE_TAG: Record<AnchorMode, string> = { centroid: '사진 평균', cover: '대표 사진', origin: '처음 자리' }
/** 소리로 읽히는 말 — 꼬리표보다 길어도 된다 */
const MODE_NOW: Record<AnchorMode, string> = { centroid: '사진 평균 자리', cover: '대표 사진 자리', origin: '처음 잡힌 자리' }

/**
 * 이 포인트에 사진을 «지금» 붙일 수 있는가 — 못 붙이면 그 이유를 돌려준다.
 *
 * 🔴 못 붙이는 칸을 «감추지» 않는다. 새 포인트에서만 칸이 통째로 사라지면 「왜 여기만
 *    없지」가 되고, 다른 곳처럼 흐린 칸이 있었다면 눌러 보기라도 했을 것이다.
 * 🔴 이유는 칸 «안»에 글자로 적는다. title 툴팁은 disabled 버튼에서 아예 안 뜨고
 *    (브라우저가 hover 이벤트를 안 보낸다) 터치에는 애초에 툴팁이 없다.
 *    실제로 「저장 중입니다」가 그렇게 아무 데도 안 보이고 있었다.
 */
function addBlockedFor(g: BoardGroup) {
  // 서버에 아직 없는 포인트다 — 사진을 붙일 대상 id 자체가 없다
  if (g.id < 0) return '저장 후 추가'
  return props.addBlocked
}

/*
 * 이 포인트의 사진이 이미 시각 순인가.
 *
 * 「정렬」이 늘 눌리면 눌러도 아무 일 없는 경우가 생기고, 그건 고장으로 읽힌다.
 * 시각이 없는 사진(EXIF 가 비어 못 읽은 것)은 뒤로 몰기로 했으므로, 그런 사진이
 * 앞에 끼어 있으면 아직 정렬 전이다.
 */
function inTimeOrder(g: BoardGroup) {
  let last: string | null = null
  let sawNull = false
  for (const p of g.photos) {
    if (p.shot_at === null) {
      sawNull = true
      continue
    }
    if (sawNull) return false
    if (last !== null && p.shot_at < last) return false
    last = p.shot_at
  }
  return true
}

/** 이 포인트의 대표 사진인가 — 3단계 배지와 같은 규칙(pointThumb) */
function isPointCover(g: BoardGroup, photoId: number) {
  return repPhotos.value.get(g.id)?.id === photoId
}

/**
 * 키보드 경로 — 드래그가 유일한 방법이면 키보드 사용자는 사진을 옮길 수 없다.
 *   ←/→        그룹 안에서 순서
 *   Alt+↑/↓    앞/뒤 포인트로 이동. 마지막 그룹에서 Alt+↓ 는 새 포인트로 분리한다.
 */
function onKey(e: KeyboardEvent, groupIndex: number, photoIndex: number) {
  const g = props.groups[groupIndex]
  const photo = g?.photos[photoIndex]
  if (!g || !photo) return
  const from: DragFrom = { groupId: g.id, photoId: photo.id }

  if (!e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const to = e.key === 'ArrowLeft' ? photoIndex - 1 : photoIndex + 2
    if (to < 0 || to > g.photos.length) return
    e.preventDefault()
    emit('drop', from, { groupId: g.id, index: to })
    return
  }

  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault()
    if (e.key === 'ArrowUp') {
      const prev = props.groups[groupIndex - 1]
      if (prev) emit('drop', from, { groupId: prev.id, index: prev.photos.length })
      return
    }
    const next = props.groups[groupIndex + 1]
    // 마지막 그룹 다음 = 새 포인트. 혼자 남은 사진을 분리하는 건 아무 일도 아니라 막는다.
    if (next) emit('drop', from, { groupId: next.id, index: 0 })
    else if (g.photos.length > 1) emit('drop', from, { groupId: null, index: 0 })
  }
}
</script>

<template>
  <div class="board-wrap">
    <div class="board-head">
      <span class="mono label">
        <span v-if="picking" class="pick-prompt">커버 사진 선택</span>
        <span :class="{ counts: picking }">포인트 {{ groups.length }} · 사진 {{ totalPhotos }}장</span>
      </span>
      <span class="mono hint">
        <template v-if="picking">커버로 쓸 사진을 고르세요 · Esc 로 취소</template>
        <template v-else>눌러서 크게 보기 · 끌어서 다른 포인트로 (터치는 꾹 눌러서)</template>
      </span>
      <div class="acts">
        <button
          type="button"
          class="addbtn mono"
          data-testid="board-cover-pick"
          :class="{ armed: picking }"
          :aria-pressed="picking"
          @click="picking = !picking"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8h.01" /><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12" /><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5" /><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3" /></svg>
          {{ picking ? '선택 취소' : '커버 지정' }}
        </button>
        <button type="button" class="addbtn mono" data-testid="board-photo-add" @click="emit('add')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l0 14" /><path d="M5 12l14 0" /></svg>
          사진 추가
        </button>
      </div>
    </div>

    <!-- 지금 포인트들이 어디에 찍히는지 — 자리를 바꾸면 그 자리에서 마커가 움직인다 -->
    <BoardMap v-if="mapPoints.length" :points="mapPoints" :focus-id="activeId" @select="scrollToGroup" />

    <!-- touchmove 는 여기서 받는다 — 드래그 중일 때만 브라우저 스크롤을 막는다 -->
    <div class="scroll-y board" :class="{ picking }" @touchmove="drag.onTouchMove">
      <section
        v-for="(g, gi) in groups"
        :key="g.id"
        class="group"
        :class="{ target: drag.over.value?.groupId === g.id, fresh: g.id < 0, active: activeId === g.id }"
        :data-group="g.id"
        :data-count="g.photos.length"
        :data-testid="`board-group-${gi}`"
      >
        <header class="ghead" @click="pickGroup($event, g.id)">
          <!-- 번호는 «누를 수 있는» 것이다 — 지도를 이 포인트로 옮긴다.
               헤더 아무 곳이나 눌러도 같지만, 키보드로 닿으려면 진짜 버튼이 하나 있어야 한다. -->
          <button
            type="button"
            class="mono gnum"
            :aria-label="`${g.title} — 지도에서 보기`"
            :data-testid="`board-gnum-${gi}`"
            @click="activeId = g.id"
          >{{ String(gi + 1).padStart(2, '0') }}</button>
          <span class="gname">{{ g.title }}</span>
          <span v-if="g.id < 0" class="mono badge-new">새 포인트</span>
          <span class="mono gmeta">{{ g.photos.length }}장</span>
          <!-- 아이콘 왼쪽에 지금 자리를 적는다 — 아이콘만으로는 무엇으로 잡혔는지 모른다 -->
          <span class="mono gspot">{{ MODE_TAG[modeOf(g)] }}</span>

          <!--
            포인트를 어느 자리에 찍을지. 여기 있던 촬영 시각은 뺐다 — 그룹의 시각은
            «첫 타일의 시각»과 같은 값이라 칸마다 이미 적혀 있다.

            목록 스타일(.ovf-*)은 menu.css 에 있다. 포털이 내용을 body 로 옮기므로
            scoped 가 닿지 않는다 — OverflowMenu 와 같은 이유로 같은 것을 쓴다.
          -->
          <DropdownMenuRoot>
            <DropdownMenuTrigger
              class="spotbtn"
              :disabled="g.photos.length <= 1"
              :title="g.photos.length <= 1 ? '사진이 한 장이라 대표 사진 위치를 사용합니다' : undefined"
              :aria-label="g.photos.length <= 1 ? `${g.title} 포인트 자리 — 사진 한 장, 대표 사진 위치 사용` : `${g.title} 포인트 자리 — 지금 ${MODE_NOW[modeOf(g)]}`"
              :data-testid="`board-spot-${gi}`"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0" /><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0" /></svg>
            </DropdownMenuTrigger>
            <DropdownMenuPortal>
              <DropdownMenuContent class="ovf-content popover-surface" align="end" :side-offset="6" :collision-padding="12">
                <!-- 아이콘만으로는 이 메뉴가 무엇을 정하는지 알 수 없다 — 제목이 그 몫을 한다 -->
                <DropdownMenuLabel class="ovf-label">포인트 위치 지정</DropdownMenuLabel>
                <DropdownMenuItem
                  class="ovf-item"
                  :class="{ current: modeOf(g) === 'cover' }"
                  :data-testid="`board-spot-cover-${gi}`"
                  @select="emit('setAnchor', g.id, 'cover')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 8h.01" /><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12" /><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5" /><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3" /></svg>
                  대표 사진 자리로
                  <span v-if="modeOf(g) === 'cover'" class="ovf-state">활성</span>
                  <span v-else-if="moveLabel(g, coverOf(g))" class="ovf-state">{{ moveLabel(g, coverOf(g)) }}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  class="ovf-item"
                  :class="{ current: modeOf(g) === 'centroid' }"
                  :data-testid="`board-spot-avg-${gi}`"
                  @select="emit('setAnchor', g.id, 'centroid')"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" /><path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /></svg>
                  사진 평균 자리로
                  <span v-if="modeOf(g) === 'centroid'" class="ovf-state">활성</span>
                  <span v-else-if="moveLabel(g, centroidOf(g))" class="ovf-state">{{ moveLabel(g, centroidOf(g)) }}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenuPortal>
          </DropdownMenuRoot>
        </header>

        <div class="tiles">
          <template v-for="(ph, i) in g.photos" :key="ph.id">
            <span v-if="isCaret(g.id, i)" class="caret" />
            <div
              class="tile phototile"
              :class="{ src: isSource(ph.id) }"
              :data-tile="i"
              @pointerdown="drag.onPointerDown($event, { groupId: g.id, photoId: ph.id })"
              @pointermove="drag.onPointerMove"
              @pointerup="drag.onPointerUp"
              @pointercancel="drag.cancel"
              @click="onTileClick(g.id, i, ph.id)"
            >
              <PhotoTile :photo="ph" :num="i + 1" :rep="isPointCover(g, ph.id)" :cover="ph.id === coverId" :selected="picking && ph.id === coverId">
                <template #corner>
                  <button
                    type="button"
                    class="kill"
                    :aria-label="`${i + 1}번 사진 삭제`"
                    @click.stop="emit('removePhoto', ph.id)"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6l-12 12" /><path d="M6 6l12 12" /></svg>
                  </button>
                </template>
                <template #bar>
                  <!--
                    data-handle — 여기서 시작한 포인터는 롱프레스를 기다리지 않는다.
                    「끌라고 있는 손잡이」를 잡고도 1초를 기다려야 하면 고장난 것으로 읽힌다.
                  -->
                  <button
                    type="button"
                    class="handle"
                    data-handle
                    :aria-label="`${i + 1}번 사진 — 끌어서 옮기기, 좌우 방향키로 순서, Alt+위아래로 다른 포인트`"
                    @keydown="onKey($event, gi, i)"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M4 15a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M11 9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M11 15a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M18 9a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M18 15a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /></svg>
                  </button>
                </template>
              </PhotoTile>
            </div>
          </template>
          <span v-if="isCaret(g.id, g.photos.length)" class="caret" />

          <!--
            사진 칸과 «같은 크기»의 추가 칸. 그룹 맨 뒤에 둔다 — 하단에 버튼 하나로 두면
            어느 포인트에 들어가는지가 안 보인다. 여기 있으면 자리가 곧 대상이다.
            못 붙이는 동안에도 «자리는 지킨다» — 이유는 addBlockedFor 가 칸 안에 적는다.
          -->
          <button
            type="button"
            class="addtile"
            :disabled="!!addBlockedFor(g)"
            :aria-label="addBlockedFor(g)
              ? `${g.title}에 사진 추가 — ${g.id < 0 ? '새 포인트는 저장한 뒤에 붙일 수 있습니다' : addBlockedFor(g)}`
              : `${g.title}에 사진 추가`"
            :data-testid="`board-add-${gi}`"
            @click="emit('addToPoint', g.id)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l0 14" /><path d="M5 12l14 0" /></svg>
            <span class="mono addlabel">{{ addBlockedFor(g) ?? '사진 추가' }}</span>
          </button>

          <!--
            촬영 시각 순으로 다시 늘어놓기. 자리를 헤더가 아니라 «사진 옆»에 둔 이유:
            헤더는 좁은 화면에서 이미 [번호][이름][장수][꼬리표][아이콘]로 꽉 차 하나를
            더 넣으면 이름부터 줄어든다. 정렬은 사진을 만지는 동작이라 사진이 있는 자리가 맞다.
            이미 시간 순이면 칸 자체를 내지 않는다 — 할 일이 없는 버튼은 자리만 차지한다.
          -->
          <button
            v-if="g.photos.length > 1 && !inTimeOrder(g)"
            type="button"
            class="addtile sorttile"
            :aria-label="`${g.title}의 사진을 시간 순으로 정렬`"
            :data-testid="`board-sort-${gi}`"
            @click="emit('sortPhotos', g.id)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" /><path d="M12 7v5l3 3" /></svg>
            <span class="mono addlabel">시간 순 정렬</span>
          </button>
        </div>
      </section>

      <!--
        새 포인트로 분리. 드래그 중에만 뜬다 — 늘 떠 있으면 목록 끝에 「누를 수 없는 상자」가
        하나 붙어 있는 꼴이고, 실제로 이 영역은 떨구는 것 말고는 할 일이 없다.

        🔴 fixed 여야 한다. 처음엔 sticky(bottom:0)로 뒀는데 sticky 는 «지나가는 요소를
           붙잡아 두는» 것이지 화면 밖에 있는 요소를 끌어올리지 못한다 — 보드가 2400px 이면
           이 영역은 화면 아래 1800px 지점에 그대로 있어서 떨굴 방법이 없었다.
      -->
      <div
        v-show="drag.dragging.value"
        data-newzone
        class="newzone"
        :class="{ target: drag.over.value?.groupId === null }"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11a3 3 0 1 0 6 0a3 3 0 0 0 -6 0" /><path d="M17.657 16.657l-4.243 4.243a2 2 0 0 1 -2.827 0l-4.244 -4.243a8 8 0 1 1 11.314 0" /></svg>
        <!-- 좁은 화면에서는 영역 자체가 작아진다 (아래 스타일) — 문구도 같이 줄인다 -->
        <span class="mono zone-long">여기 떨구면 새 포인트로 분리됩니다</span>
        <span class="mono zone-short">새 포인트</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.board-wrap { flex: 1; display: flex; flex-direction: column; gap: 10px; min-height: 0; }

/* 모바일에서는 .hint 가 접히므로 flex:1 로 미는 것만으로는 버튼이 오른쪽에 안 붙는다 */
.board-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex: none; }
.label { font-size: var(--fs-micro); letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); }
.pick-prompt { display: none; }
.hint { flex: 1; font-size: var(--fs-2xs); color: var(--deep); }
.addbtn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid rgb(var(--mid-rgb) / 0.2);
  border-radius: var(--radius);
  font-size: var(--fs-xs);
  color: var(--mid);
  cursor: pointer;
}
.addbtn:hover { background: rgb(var(--acc-rgb) / 0.1); }
/* 고르는 중 — 다음에 누를 것이 「이 버튼」이 아니라 「사진」이라는 걸 색으로 말한다 */
.addbtn.armed { background: var(--acc); border-color: var(--acc); color: var(--s0); }
/* 두 버튼은 한 덩어리다 — space-between 에 낱개로 두면 둘 사이가 벌어져 남남처럼 보인다 */
.acts { display: flex; align-items: center; gap: 8px; flex: none; }

.board { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding-bottom: 8px; }

.group {
  flex: none;
  border: 1px solid var(--hair);
  border-radius: var(--radius-lg);
  background: rgb(var(--acc-rgb) / 0.03);
  transition: border-color var(--duration-fast) var(--ease-out), background-color var(--duration-fast) var(--ease-out);
  /*
   * 가상 스크롤 — 화면 밖 그룹은 브라우저가 통째로 건너뛴다 (레이아웃도 페인트도).
   *
   * 사진 한 장이 칸 하나라 500장이면 칸이 500개고, 그 전부를 매번 다시 재는 순간
   * 스크롤이 끊긴다. JS 로 잘라 붙이는 가상 목록 대신 이걸 쓴 이유는 셋이다:
   *   · 칸이 DOM 에서 사라지지 않아 드래그의 elementFromPoint 조준이 그대로 산다
   *   · flex-wrap 로 줄이 접히는 높이를 미리 계산할 필요가 없다
   *   · 지원하지 않는 브라우저에서는 두 줄이 무시될 뿐, 화면은 지금과 똑같다
   *
   * contain-intrinsic-size 의 auto 는 「한 번이라도 그려봤으면 그때 높이를 기억한다」다 —
   * 두 번째부터는 자리표시 높이가 실제와 같아 스크롤바가 튀지 않는다. 240px 은
   * 두 줄짜리 그룹의 대략적인 높이(머리 44 + 타일 두 줄)로, 처음 훑을 때만 쓰인다.
   */
  content-visibility: auto;
  contain-intrinsic-size: auto 240px;
}
/*
 * 지금 고른 포인트. 지도의 밝은 마커와 «한 쌍»이라, 둘 중 어디를 봐도 같은 것을
 * 가리키고 있다는 게 읽혀야 한다.
 * 🔴 왼쪽 굵은 띠(inset box-shadow)로 돌아가지 말 것. .target 과 색이 겹치는 건
 *    순서로 풀린다 — 아래 셋(flash/target/fresh)보다 «먼저» 적으면 잠깐 스치는
 *    표시가 겹치는 순간에 이긴다. 둥근 카드에 악센트 레일은 AI 가 그린 티가 난다.
 */
.group.active { border-color: var(--acc); }
.group.active .gnum { background: var(--acc); color: var(--s0); border-color: var(--acc); }

/* 지도 마커로 찾아온 그룹 — 잠깐 빛나고 사라진다 */
.group.flash { border-color: var(--acc); background: rgb(var(--acc-rgb) / 0.1); }

/* 손끝이 올라온 그룹 — 어디에 떨어질지 그룹 단위로 먼저 보여준다 */
.group.target { border-color: rgb(var(--acc-rgb) / 0.6); background: rgb(var(--acc-rgb) / 0.09); }
.group.fresh { border-style: dashed; border-color: rgb(var(--route-soft-rgb) / 0.5); }
.gnum:hover { border-color: var(--acc); color: var(--ink); }
.gnum:focus-visible { box-shadow: var(--focus-ring); }

.ghead {
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 10px 0 12px;
  border-bottom: 1px solid var(--hair-soft);
}
.gnum {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  flex: none;
  /* 버튼이 되었다 — UA 기본값을 지운다 */
  padding: 0;
  cursor: pointer;
  border-radius: 50%;
  font-size: var(--fs-2xs);
  font-weight: 600;
  background: rgb(var(--marker-rgb) / 0.94);
  color: var(--mid);
  border: 1px solid rgb(var(--acc-rgb) / 0.55);
}
.gname {
  flex: 1;
  min-width: 0;
  font-size: var(--fs-md);
  color: var(--mid);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.badge-new { flex: none; padding: 2px 6px; border-radius: var(--radius-sm); font-size: var(--fs-micro); background: rgb(var(--route-soft-rgb) / 0.16); color: var(--route); }
.gmeta { flex: none; font-size: var(--fs-2xs); color: var(--faint); }
.gspot { flex: none; font-size: var(--fs-2xs); color: var(--deep); }

/* 포인트 자리 — 헤더 높이(44px) 안에 들어가는 아이콘 버튼 */
.spotbtn {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: none;
  border: 0;
  border-radius: var(--radius);
  background: none;
  color: var(--deep);
  cursor: pointer;
}
.spotbtn:hover:not(:disabled) { background: rgb(var(--acc-rgb) / 0.14); color: var(--ink); }
.spotbtn:disabled { opacity: 0.4; cursor: default; }
.spotbtn[data-state='open'] { background: rgb(var(--acc-rgb) / 0.14); color: var(--ink); }

@media (max-width: 900px) {
  .spotbtn { width: 40px; height: 40px; }
}

/* grid 가 아니라 flex-wrap 이다 — 끼어들 자리 표식(.caret)이 칸 사이에 실제로 끼어야 한다 */
.tiles { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 12px 12px; align-items: flex-start; }

/* 사진 칸과 같은 크기·같은 자리 — 다른 규격이면 격자가 흐트러진다.
   높이를 손으로 적지 않는다: 사진 높이를 바꾸면 여기가 조용히 어긋나던 자리다. */
.addtile {
  flex: none;
  width: var(--tile-w);
  height: calc(var(--tile-img-h) + var(--tile-bar-h));
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px dashed rgb(var(--acc-rgb) / 0.34);
  border-radius: var(--radius-sm);
  background: none;
  color: var(--deep);
  font-size: var(--fs-micro);
  cursor: pointer;
}
.addtile:hover:not(:disabled) { border-color: var(--acc); color: var(--ink); background: rgb(var(--acc-rgb) / 0.08); }
/* 점선은 「여기에 새로 들어온다」는 뜻이다 — 정렬은 있는 것을 다시 늘어놓을 뿐이라 실선 */
.sorttile { border-style: solid; border-color: rgb(var(--mid-rgb) / 0.2); }
/* 0.4 는 이유를 읽을 수 없을 만큼 흐리다 — 누를 수 없다는 것만 말하고 글자는 남긴다 */
.addtile:disabled { border-style: dotted; color: var(--faint); cursor: default; }
/* 이유가 「사진 추가」보다 길다 — 두 줄까지 접히게 두고 가운데로 맞춘다 */
.addlabel { padding: 0 6px; text-align: center; line-height: 1.45; }

.caret {
  flex: none;
  width: 3px;
  align-self: stretch;
  min-height: var(--tile-img-h);
  border-radius: 3px;
  background: var(--acc);
}

/* 상자의 겉모습(position·overflow·모서리·바탕)은 .phototile 이 준다 — PhotoTile.vue */
.tile {
  flex: none;
  width: var(--tile-w);
  /*
   * 세로 스크롤은 브라우저에 맡긴다 — 사진이 화면 대부분이라 여기서 none 을 걸면
   * 목록을 굴릴 수 없다. 드래그가 실제로 시작된 뒤에만 touchmove 를 막는다.
   */
  touch-action: pan-y;
  -webkit-user-select: none;
  user-select: none;
  /* 🔴 이게 없으면 iOS 에서 사진을 꾹 누르는 순간 「사진 저장 / 복사」 시트가 떠서
     롱프레스 드래그가 아예 시작되지 못한다 — 실기기에서 드래그가 안 되던 원인이다. */
  -webkit-touch-callout: none;
  cursor: grab;
}
.tile.src { opacity: 0.35; }

/* 커버 고르는 중: 칸이 고를 수 있는 것이 된다 */
.board.picking .tile { cursor: pointer; }
.board.picking .tile:hover { box-shadow: inset 0 0 0 2px var(--acc); }
/* 지금 커버는 이미 고른 것이라 다시 고를 일이 없다 — 표식만 유지한다 */
.board.picking .tile .kill,
.board.picking .tile .handle { opacity: 0.25; pointer-events: none; }

/* 사진·번호·배지·시각 줄은 PhotoTile 이 그린다 — 여기 있는 것은 감싸는 상자와 슬롯뿐이다 */
.kill {
  position: absolute;
  top: 3px;
  right: 3px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-sm);
  background: rgb(var(--s0-rgb) / 0.72);
  color: var(--mid);
  cursor: pointer;
}
/* 흰 글자를 밝은 빨강에 얹으면 대비 2.2:1 이다 — 면을 어둡게 한다 (tokens.css) */
.kill:hover { background: var(--danger-fill); color: var(--ink); }

.handle {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: var(--radius-sm);
  color: var(--deep);
  cursor: grab;
  /* 손잡이 위에서는 브라우저 스크롤을 아예 넘겨받는다 — 여기서 시작하면 곧바로 드래그다 */
  touch-action: none;
  -webkit-touch-callout: none;
}
.handle:hover { color: var(--mid); background: rgb(var(--acc-rgb) / 0.14); }

.newzone {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  width: min(520px, calc(100% - 48px));
  z-index: 150;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 66px;
  border: 1px dashed rgb(var(--acc-rgb) / 0.42);
  border-radius: var(--radius-lg);
  background: rgb(var(--s1-rgb) / 0.92);
  backdrop-filter: blur(6px);
  color: var(--faint);
  font-size: var(--fs-xs);
}
.newzone.target { border-color: var(--acc); border-style: solid; color: var(--ink); background: rgb(var(--acc-rgb) / 0.14); }
.zone-short { display: none; }

@media (max-width: 900px) {
  .hint, .counts { display: none; }
  .pick-prompt { display: inline; color: var(--ink); }
  .board-head { gap: var(--radius-sm); }
  .label { font-size: var(--fs-xs); letter-spacing: normal; }
  .acts { gap: var(--radius-sm); }
  .addbtn { padding-inline: var(--radius); min-height: var(--field-h-sm); }
  .addbtn.armed { background: var(--selected); color: var(--ink); border-color: var(--selected-border); }
  .addbtn.armed svg { display: none; }
  /* 3열 — 여백을 빼고 나눈다 */
  .tile { width: calc((100% - 16px) / 3); }
  .addtile { width: calc((100% - 16px) / 3); }
  .kill { width: 26px; height: 26px; }
  /* 손가락이 자주 빗나가는 자리라 보이지 않는 여유를 준다 (칸이 좁아 44px 정사각은 못 넣는다) */
  .kill::after { content: ''; position: absolute; top: -4px; right: -4px; width: 38px; height: 38px; }
  /*
   * 하단 CTA(저장) 위에 앉힌다 — 겹치면 떨구려다 저장을 누른다.
   *
   * 🔴 폭을 화면 전체로 두면 안 된다. 이 영역은 fixed 라 «위에» 떠 있고, 화면을 가로로
   *    가로막으면 그 아래 줄의 포인트로 옮기려는 손이 여기 먼저 걸린다 — 실제로 다른
   *    포인트로 옮기는 게 불편하다는 지적을 받은 자리다. 오른손 엄지가 닿는 오른쪽 아래
   *    정사각형으로 줄여 목록 대부분을 비워 둔다.
   */
  .newzone {
    left: auto;
    right: 12px;
    transform: none;
    flex-direction: column;
    gap: 5px;
    width: 96px;
    height: 96px;
    bottom: calc(var(--cta-h) + 8px + env(safe-area-inset-bottom));
  }
  .zone-long { display: none; }
  .zone-short { display: inline; font-size: var(--fs-2xs); }
}
</style>

<script setup lang="ts">
/**
 * 안쪽 화면(‹ + 제목만 있는 화면)의 상단바.
 *
 * 화면마다 머리를 따로 적었더니 높이가 56·60·68px 로 갈렸다. 높이·좌우 여백·제목 크기는
 * 여기 하나가 정한다 — 값은 tokens.css 의 --topbar-h / --topbar-h-sm, --topbar-x / --topbar-x-sm 이다.
 * 바탕과 아랫선은 base.css 의 .topbar 가 준다. 제목(h1)은 slot 으로 받는다.
 */
defineProps<{
  back?: { to: string; label: string; testId?: string }
}>()
</script>

<template>
  <header class="topbar page-topbar">
    <AppBack v-if="back" always :fallback="back.to" :label="back.label" :data-testid="back.testId" />
    <slot />
  </header>
</template>

<style scoped>
.page-topbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: var(--topbar-gap);
  height: calc(var(--topbar-h) + var(--top-inset));
  padding: var(--top-inset) var(--topbar-x) 0;
}
.page-topbar :slotted(h1) {
  min-width: 0;
  margin: 0;
  font-size: var(--title-size);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.page-topbar :slotted(h1:focus) { outline: none; }

@media (max-width: 900px) {
  .page-topbar {
    height: calc(var(--topbar-h-sm) + var(--top-inset));
    padding-inline: var(--topbar-x-sm);
  }
  .page-topbar :slotted(h1) { font-size: var(--title-size-sm); }
}
</style>

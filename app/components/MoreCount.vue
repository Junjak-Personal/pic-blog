<script setup lang="ts">
/**
 * 「+N」 배지 — 기본 통화 합계 한 줄 옆에 다른 통화가 몇 개 더 있는지 알린다.
 * 여행 목록 카드와 일차 칩이 같이 쓴다. 화면 읽기에는 「외 N개 통화」로 읽힌다.
 */
defineProps<{ count: number }>()
</script>

<template>
  <span class="more"><span aria-hidden="true">+{{ count }}</span><span class="visually-hidden">외 {{ count }}개 통화</span></span>
</template>

<style scoped>
.more {
  display: inline-block;
  padding: 0 var(--radius-sm);
  border: thin solid var(--border-control);
  border-radius: var(--radius-pill);
  color: var(--mid);
  font-size: var(--fs-2xs);
  font-weight: 600;
  line-height: 1.5;
}
.visually-hidden { position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
</style>

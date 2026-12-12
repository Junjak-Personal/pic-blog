<script lang="ts">
import type { IconifyIcon } from '@iconify/vue'

export type EditorHeaderAction = {
  label: string
  icon: IconifyIcon
  testId: string
  primary?: boolean
} & ({ kind: 'link'; to: string } | { kind: 'button'; activate: () => void })
</script>

<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { AppHeader, Button as JdsButton, Tooltip } from '@junjak-personal/design-system-vue'

defineProps<{
  title: string
  homeTestId: string
  actions: readonly EditorHeaderAction[]
  /** 안쪽 화면(가계부 → 여행)은 로고 대신 «위»로 가는 ‹ 를 둔다. 없으면 홈 로고다. */
  back?: { to: string; label: string }
}>()
</script>

<template>
  <AppHeader class="list-header" :title="title" data-ledger-theme data-jds-theme="dark">
    <template #leading>
      <AppBack v-if="back" always :fallback="back.to" :label="back.label" />
      <Tooltip v-else content="pic·blog 홈" side="bottom" align="start">
        <NuxtLink to="/" class="home" aria-label="pic·blog 홈" :data-testid="homeTestId">
          <BrandMark />
        </NuxtLink>
      </Tooltip>
    </template>
    <template #actions>
      <div class="actions">
        <Tooltip v-for="action in actions" :key="action.testId" :content="action.label" side="bottom">
          <JdsButton
            :as-child="action.kind === 'link'"
            variant="ghost"
            size="icon-touch"
            class="icon-action"
            :class="{ primary: action.primary }"
            :aria-label="action.label"
            :data-testid="action.testId"
            @click="action.kind === 'button' && action.activate()"
          >
            <NuxtLink v-if="action.kind === 'link'" :to="action.to">
              <Icon :icon="action.icon" aria-hidden="true" ssr />
            </NuxtLink>
            <Icon v-else :icon="action.icon" aria-hidden="true" ssr />
          </JdsButton>
        </Tooltip>
      </div>
    </template>
  </AppHeader>
</template>

<style scoped>
.list-header {
  position: relative;
  z-index: 1;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: calc(var(--topbar-h) + var(--top-inset));
  padding: var(--top-inset) var(--topbar-x) 0;
  background: var(--s0);
  border-bottom: thin solid var(--hair);
}
.list-header :deep(h1) {
  position: absolute;
  clip-path: inset(50%);
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  white-space: nowrap;
}
.actions { display: flex; align-items: center; gap: var(--radius-sm); }
.home, .icon-action {
  display: inline-grid;
  place-items: center;
  width: var(--ds-icon-target);
  height: var(--ds-icon-target);
  padding: 0;
  border-radius: var(--radius);
}
.home { color: var(--ink); }
.home:hover { background: var(--surface-hover); }
/* 페이지 머리의 동작은 상자 없이 아이콘만 둔다. 누를 수 있다는 표시는 hover·누름 면이 한다. */
.icon-action {
  border: 0;
  background: transparent;
  color: var(--mid);
  font-size: var(--ds-icon-control);
  transition: background-color var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
/* 터치에서는 탭한 뒤 :hover 가 풀리지 않아 면이 남는다 — 마우스가 있을 때만 칠한다. */
@media (hover: hover) { .icon-action:hover { background: var(--surface-hover); color: var(--ink); } }
.icon-action:active { background: var(--selected); }
.icon-action.primary { color: var(--ink); }
.list-header :deep([data-slot="tooltip-content"]) {
  width: max-content;
  padding: var(--radius-sm) var(--radius);
  border: thin solid var(--border-control);
  border-radius: var(--radius-sm);
  background: var(--s2);
  color: var(--ink);
  box-shadow: var(--shadow-soft);
  font-size: var(--fs-sm);
}
.list-header :deep([data-slot="tooltip-content"] svg) { fill: var(--s2); }

@media (max-width: 900px) {
  .list-header {
    min-height: calc(var(--topbar-h-sm) + var(--top-inset));
    padding-inline: var(--topbar-x-sm);
  }
}
</style>

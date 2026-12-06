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
}>()
</script>

<template>
  <AppHeader class="list-header" :title="title" data-ledger-theme data-jds-theme="dark">
    <template #leading>
      <Tooltip content="pic·blog 홈" side="bottom" align="start">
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
            :variant="action.primary ? 'solid' : 'ghost'"
            size="icon-touch"
            class="btn icon-action"
            :class="action.primary ? 'primary' : 'ghost'"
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
.icon-action { font-size: var(--ds-icon-control); }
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

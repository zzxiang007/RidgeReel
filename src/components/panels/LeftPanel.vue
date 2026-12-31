<script setup lang="ts">
import { type Component } from 'vue'
import { useProjectStore } from '@/stores/project'
import type { PanelTab } from '@/domain'
import MediaPanel from './MediaPanel.vue'
import TemplatePanel from './TemplatePanel.vue'
import AudioPanel from './AudioPanel.vue'
import TextPanel from './TextPanel.vue'
import StickerPanel from './StickerPanel.vue'
import TransitionPanel from './TransitionPanel.vue'
import FilterPanel from './FilterPanel.vue'

const store = useProjectStore()

const tabs: { id: PanelTab; label: string }[] = [
  { id: 'media', label: '素材' },
  { id: 'template', label: '模板' },
  { id: 'audio', label: '音频' },
  { id: 'text', label: '文本' },
  { id: 'sticker', label: '贴纸' },
  { id: 'transition', label: '转场' },
  { id: 'filter', label: '滤镜' }
]

const panels: Record<PanelTab, Component> = {
  media: MediaPanel,
  template: TemplatePanel,
  audio: AudioPanel,
  text: TextPanel,
  sticker: StickerPanel,
  transition: TransitionPanel,
  filter: FilterPanel
}
</script>

<template>
  <section class="left-panel" aria-label="素材库">
    <nav class="lib-tabs" role="tablist">
      <button
        v-for="t in tabs"
        :key="t.id"
        class="lib-tab"
        :class="{ on: store.activeTab === t.id }"
        role="tab"
        :aria-selected="store.activeTab === t.id"
        @click="store.setTab(t.id)"
      >
        {{ t.label }}
      </button>
    </nav>
    <div class="lib-body">
      <component :is="panels[store.activeTab]" />
    </div>
  </section>
</template>

<style scoped>
.left-panel {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  overflow: hidden;
}
.lib-tabs {
  flex: none;
  height: 32px;
  margin: 6px 10px;
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 2px;
  background: var(--seg-track);
  border-radius: 8px;
}
.lib-tab {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 2px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 450;
  color: var(--text-2);
  white-space: nowrap;
  transition:
    color 0.12s ease,
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}
.lib-tab:hover {
  color: var(--text-1);
}
.lib-tab.on {
  background: var(--seg-thumb);
  color: var(--text-1);
  font-weight: 600;
  box-shadow: var(--seg-shadow);
}
.lib-body {
  flex: 1;
  min-height: 0;
  display: flex;
}
</style>

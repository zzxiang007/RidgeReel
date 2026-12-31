<script setup lang="ts">
import { computed } from 'vue'
import { Blend, Square, Zap } from 'lucide-vue-next'
import { TRANSITIONS } from '@/domain'
import { useProjectStore } from '@/stores/project'
import RangeSlider from '@/components/RangeSlider.vue'

const store = useProjectStore()
const icons = [Blend, Square, Zap]

const activeId = computed(() => store.selectedClip?.transition ?? '')
const activeDur = computed(() => store.selectedClip?.transitionDur ?? 0.4)
const canTune = computed(() => Boolean(store.selectedClip?.transition))

function setDur(v: number): void {
  store.setTransitionDur(v)
}
</script>

<template>
  <div class="panel">
    <div class="panel-body pb-top">
      <div class="tr-grid">
        <button
          v-for="(t, i) in TRANSITIONS"
          :key="t.id"
          class="tr-tile"
          :class="{ on: activeId === t.id }"
          :title="`添加到主轨片段入场：${t.name}`"
          @click="store.applyTransition(t.id)"
        >
          <span class="tr-icon"><component :is="icons[i]" :size="22" :stroke-width="1.7" /></span>
          <span>{{ t.name }}</span>
        </button>
      </div>
      <div class="tr-dur">
        <div class="tr-dur-head">
          <span>转场时长</span>
          <span class="num">{{ activeDur.toFixed(1) }}s</span>
        </div>
        <RangeSlider
          :model-value="activeDur"
          :min="0.2"
          :max="1"
          :step="0.1"
          :disabled="!canTune"
          @update:model-value="setDur"
        />
      </div>
      <p class="tr-hint">
        {{ canTune ? `已为「${store.selectedClip?.name}」设置入场转场，可拖动上方滑块调整时长` : '点击转场会添加到当前选中片段（或播放头附近主轨片段）的入场处' }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.tr-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.tr-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 6px 0 8px;
  border-radius: 9px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--text-2);
  font-size: 11.5px;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}
.tr-tile:hover {
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-input);
  color: var(--text-1);
}
.tr-tile:active {
  background: var(--accent-10);
  color: var(--accent);
}
.tr-tile.on {
  background: var(--accent-10);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--accent-50);
}
.tr-icon {
  width: 100%;
  aspect-ratio: 16 / 10;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: #1a1a1c;
  color: var(--text-2);
}
.tr-tile.on .tr-icon {
  color: #8ec5ff;
}
.tr-dur {
  margin-top: 14px;
  padding: 9px 10px 5px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.tr-dur-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-2);
  margin-bottom: 2px;
}
.tr-dur-head .num {
  color: var(--text-1);
}
.tr-hint {
  margin-top: 10px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}
</style>

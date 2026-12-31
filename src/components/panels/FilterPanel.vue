<script setup lang="ts">
import { FILTERS } from '@/domain'
import { clipImage } from '@/ui/media'
import { useProjectStore } from '@/stores/project'
import ClipThumb from '@/components/ClipThumb.vue'

const store = useProjectStore()
</script>

<template>
  <div class="panel">
    <div class="panel-body pb-top">
      <div class="fl-grid">
        <button
          v-for="f in FILTERS"
          :key="f.id"
          class="fl-card"
          :class="{ active: store.selectedClip?.filter === f.id }"
          :title="`套用滤镜：${f.name}`"
          @click="store.applyFilter(f.id)"
        >
          <span class="fl-thumb" :style="{ filter: f.css }">
            <ClipThumb :src="clipImage(store.selectedClip)" />
          </span>
          <span class="fl-name">{{ f.name }}</span>
        </button>
      </div>
      <p class="fl-hint">点选套用到选中片段，亮度和色温可在右侧检查器微调</p>
    </div>
  </div>
</template>

<style scoped>
.fl-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.fl-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  text-align: left;
  border-radius: 8px;
}
.fl-thumb {
  display: block;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  background: var(--clip-video-bg);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  transition: box-shadow 0.14s ease;
}
.fl-card:hover .fl-thumb {
  box-shadow: 0 0 0 2px var(--accent-30);
}
.fl-card.active .fl-thumb {
  box-shadow: 0 0 0 2px var(--accent);
}
.fl-name {
  font-size: 12px;
  color: var(--text-2);
  transition: color 0.15s;
}
.fl-card:hover .fl-name,
.fl-card.active .fl-name {
  color: var(--text-1);
}
.fl-hint {
  margin-top: 12px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}
</style>

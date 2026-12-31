<script setup lang="ts">
import { STICKER_GROUPS } from '@/domain'
import { stickerIcon } from '@/ui/stickerIcons'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()
</script>

<template>
  <div class="panel">
    <div class="panel-body pb-top">
      <template v-for="g in STICKER_GROUPS" :key="g.name">
        <h3 class="section-title">{{ g.name }}</h3>
        <div class="st-grid">
          <button
            v-for="s in g.items"
            :key="s.name"
            class="st-tile"
            :class="{ rec: store.currentTemplate?.stickers.includes(s.name) }"
            :title="`添加贴纸：${s.name}`"
            @click="store.addSticker(s)"
          >
            <span v-if="store.currentTemplate?.stickers.includes(s.name)" class="rec-dot" />
            <component :is="stickerIcon(s.icon)" :size="20" :stroke-width="1.7" />
            <span>{{ s.name }}</span>
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.st-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 6px;
}
.st-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 54px;
  border-radius: 8px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--text-2);
  font-size: 10.5px;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}
.st-tile:hover {
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-input);
  color: var(--text-1);
}
.st-tile:active {
  background: var(--accent-10);
  color: var(--accent);
}
.rec-dot {
  position: absolute;
  top: 5px;
  right: 5px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--accent);
}
</style>

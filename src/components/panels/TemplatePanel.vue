<script setup lang="ts">
import { TEMPLATES, filterName } from '@/domain'
import { useProjectStore } from '@/stores/project'
import ClipThumb from '@/components/ClipThumb.vue'

const store = useProjectStore()

function pick(id: string) {
  if (store.templateId === id) return
  store.applyTemplate(id)
}
</script>

<template>
  <div class="panel">
    <div class="tpl-top">
      <span class="current">
        当前模板：<b>{{ store.currentTemplate?.name ?? '未套用' }}</b>
      </span>
      <button v-if="store.currentTemplate" class="link-btn" @click="store.resetTemplateStyle()">恢复默认</button>
    </div>

    <div class="panel-body tpl-body">
      <div class="tpl-grid">
        <div
          v-for="t in TEMPLATES"
          :key="t.id"
          class="tpl-card"
          :class="{ active: store.templateId === t.id }"
          role="button"
          tabindex="0"
          :title="`套用「${t.name}」：滤镜、转场、配乐、音效与贴纸`"
          @click="pick(t.id)"
          @keydown.enter.prevent="pick(t.id)"
          @keydown.space.prevent="pick(t.id)"
        >
          <div class="tpl-thumb">
            <ClipThumb :scene="t.scene" portrait />
          </div>
          <div class="tpl-meta">
            <div class="tpl-title-row">
              <span class="tpl-name">{{ t.name }}</span>
              <span v-if="store.templateId === t.id" class="tpl-badge">使用中</span>
              <span v-else class="tpl-go">套用</span>
            </div>
            <span class="tpl-fit">{{ t.fit }}</span>
            <span class="tpl-spec">{{ filterName(t.filter) || '原片' }} · {{ t.transition }} · {{ t.music }}</span>
            <span class="tpl-spec">视频 {{ t.videoDur }}s · 照片 {{ t.photoDur }}s</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tpl-top {
  flex: none;
  height: 38px;
  padding: 0 14px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.current {
  font-size: 12px;
  color: var(--text-2);
}
.current b {
  font-weight: 600;
  color: var(--text-1);
}
.tpl-body {
  padding-top: 2px;
}
.tpl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(232px, 1fr));
  gap: 10px;
}
.tpl-card {
  display: flex;
  gap: 10px;
  padding: 8px;
  border-radius: 10px;
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--border-panel);
  cursor: pointer;
  text-align: left;
  transition:
    box-shadow 0.15s,
    background 0.15s;
}
.tpl-card:hover {
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.14);
}
.tpl-card.active {
  background: var(--accent-06);
  box-shadow: inset 0 0 0 1.5px var(--accent);
}
.tpl-card:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.tpl-thumb {
  width: 60px;
  height: 96px;
  border-radius: 6px;
  overflow: hidden;
  flex: none;
  background: var(--clip-video-bg);
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
}
.tpl-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 2px 0;
}
.tpl-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 2px;
}
.tpl-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tpl-fit {
  font-size: 11.5px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tpl-spec {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.35;
}
.tpl-badge {
  flex: none;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent);
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--accent-16);
}
.tpl-go {
  flex: none;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent);
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--accent-10);
  opacity: 0.85;
  transition:
    background 0.15s,
    color 0.15s;
}
.tpl-card:hover .tpl-go {
  background: var(--accent);
  color: #fff;
  opacity: 1;
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { Captions, Plus } from 'lucide-vue-next'
import { TEXT_TEMPLATES, formatTimecode } from '@/domain'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()

const textClips = computed(() =>
  store.clips
    .filter((c) => c.kind === 'text')
    .slice()
    .sort((a, b) => a.start - b.start)
)

function pickText(id: string, start: number) {
  store.selectClip(id)
  store.seek(start + 0.05)
}
</script>

<template>
  <div class="panel">
    <div class="panel-body pb-top">
      <button class="btn-primary add-text" @click="store.addText('片名')">
        <Plus :size="14" :stroke-width="2" />
        新建文本（T）
      </button>

      <template v-if="textClips.length">
        <h3 class="section-title">本项目文字 <i class="sec-count">{{ textClips.length }}</i></h3>
        <ul class="txt-list">
          <li v-for="c in textClips" :key="c.id">
            <button
              class="txt-row"
              :class="{ on: store.selectedId === c.id }"
              :title="`定位到 ${formatTimecode(c.start)}`"
              @click="pickText(c.id, c.start)"
            >
              <span class="txt-tag num">{{ c.track }}</span>
              <span class="txt-body">{{ c.text || c.name }}</span>
              <span class="txt-time num">{{ formatTimecode(c.start) }}</span>
            </button>
          </li>
        </ul>
      </template>

      <h3 class="section-title">文字模板</h3>
      <div class="tt-grid">
        <button
          v-for="tpl in TEXT_TEMPLATES"
          :key="tpl"
          class="tt-card"
          :title="`添加「${tpl}」文字`"
          @click="store.addText(tpl)"
        >
          <span class="tt-sample" :class="`s-${tpl}`">{{
            tpl === '片名' ? '山名 · 日期' : tpl === '字幕' ? '妹妹自己走完了全程' : tpl === '手写' ? '今天也很棒' : tpl === '徒步数据条' ? '412m · 3.2km' : '下次见'
          }}</span>
          <span class="tt-name">{{ tpl }}</span>
        </button>
      </div>

      <h3 class="section-title">快速字幕</h3>
      <div class="sub-card">
        <div class="sub-info">
          <Captions :size="18" :stroke-width="1.7" />
          <span>按主轨片段名生成，生成后可逐条改字</span>
        </div>
        <button class="btn-secondary sub-btn" @click="store.generateSubtitles()">生成字幕</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.add-text {
  width: 100%;
  height: 32px;
  margin-top: 2px;
}
.tt-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(142px, 1fr));
  gap: 8px;
}
.tt-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 8px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  text-align: left;
  transition:
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}
.tt-card:hover {
  background: var(--surface);
  box-shadow:
    inset 0 0 0 1px var(--line-input),
    0 2px 8px rgba(0, 0, 0, 0.05);
}
.tt-sample {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 40px;
  border-radius: 5px;
  background: #1a1a1c;
  color: #fff;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  padding: 0 4px;
}
.tt-sample.s-片名 {
  font-family: "Songti SC", "SimSun", serif;
  font-size: 14px;
  font-weight: 600;
}
.tt-sample.s-字幕 {
  font-size: 10.5px;
  text-shadow:
    0 1px 0 #000,
    0 -1px 0 #000,
    1px 0 0 #000,
    -1px 0 0 #000;
}
.tt-sample.s-手写 {
  font-family: "Kaiti SC", "KaiTi", "STKaiti", serif;
  font-size: 14px;
}
.tt-sample.s-徒步数据条 {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}
.tt-sample.s-片尾 {
  font-family: "Songti SC", "SimSun", serif;
  font-size: 13px;
}
.tt-name {
  font-size: 11.5px;
  color: var(--text-2);
}
.sec-count {
  font-style: normal;
  font-weight: 500;
  color: var(--text-3);
  margin-left: 2px;
}
.sub-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.sub-info {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-2);
  font-size: 12.5px;
}
.sub-btn {
  width: 100%;
}
.txt-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.txt-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 8px;
  border-radius: 7px;
  text-align: left;
  transition: background 0.12s;
}
.txt-row:hover {
  background: var(--hover);
}
.txt-row.on {
  background: var(--accent-10);
}
.txt-tag {
  flex: none;
  min-width: 22px;
  height: 18px;
  padding: 0 4px;
  border-radius: 4px;
  background: var(--clip-text-bg);
  color: var(--clip-text-fg);
  font-size: 9.5px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.txt-body {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.txt-row.on .txt-body {
  color: var(--accent);
  font-weight: 500;
}
.txt-time {
  flex: none;
  font-size: 10.5px;
  color: var(--text-3);
}
.txt-empty {
  padding: 4px 2px 2px;
  font-size: 11.5px;
  color: var(--text-3);
}
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Image as ImageIcon, Mountain, Plus, Search, Video } from 'lucide-vue-next'
import type { MediaAsset } from '@/domain'
import { assetImage } from '@/ui/media'
import { useProjectStore } from '@/stores/project'
import ClipThumb from '@/components/ClipThumb.vue'
import MediaPickerModal from '@/components/MediaPickerModal.vue'

const store = useProjectStore()
const query = ref('')
const kind = ref<'all' | 'video' | 'photo'>('all')
const dragId = ref<string | null>(null)

const counts = computed(() => ({
  all: store.mediaAssets.length,
  video: store.mediaAssets.filter((a) => a.kind === 'video').length,
  photo: store.mediaAssets.filter((a) => a.kind === 'photo').length
}))

const list = computed(() => {
  const q = query.value.trim()
  return store.mediaAssets.filter(
    (a) => (kind.value === 'all' || a.kind === kind.value) && (!q || a.name.includes(q))
  )
})

function onImport() {
  store.openImportPicker()
}

function add(asset: MediaAsset) {
  store.appendAsset(asset)
}

function onDragStart(e: DragEvent, asset: MediaAsset) {
  dragId.value = asset.id
  if (!e.dataTransfer) return
  e.dataTransfer.effectAllowed = 'copy'
  e.dataTransfer.setData('application/x-ridge-asset', asset.id)
  e.dataTransfer.setData('text/plain', asset.name)
}

function onDragEnd() {
  dragId.value = null
}
</script>

<template>
  <div class="panel">
    <template v-if="!store.isEmpty">
      <div class="media-top">
        <label class="search">
          <Search :size="14" :stroke-width="1.8" />
          <input v-model="query" type="text" placeholder="搜索素材" spellcheck="false" />
        </label>
        <button class="btn-secondary import-btn" @click="onImport">导入</button>
      </div>

      <div class="chips">
        <button class="chip" :class="{ on: kind === 'all' }" @click="kind = 'all'">
          全部 <i class="num">{{ counts.all }}</i>
        </button>
        <button class="chip" :class="{ on: kind === 'video' }" @click="kind = 'video'">
          视频 <i class="num">{{ counts.video }}</i>
        </button>
        <button class="chip" :class="{ on: kind === 'photo' }" @click="kind = 'photo'">
          照片 <i class="num">{{ counts.photo }}</i>
        </button>
      </div>

      <div class="panel-body">
        <div v-if="list.length" class="media-grid">
          <div
            v-for="a in list"
            :key="a.id"
            class="media-card"
            :class="{ dragging: dragId === a.id }"
            :title="`${a.name} · ${a.duration.toFixed(1)}s\n拖动到时间线图层，或双击加入主轨`"
            draggable="true"
            @dragstart="onDragStart($event, a)"
            @dragend="onDragEnd"
            @dblclick="add(a)"
          >
            <div class="thumb">
              <ClipThumb :src="assetImage(a)" />
              <span class="kind-badge">
                <component :is="a.kind === 'photo' ? ImageIcon : Video" :size="10" :stroke-width="2.2" />
              </span>
              <span class="dur num">{{ a.duration.toFixed(1) }}s</span>
              <button class="add-btn" :title="`加入主轨：${a.name}`" @click.stop="add(a)">
                <Plus :size="14" :stroke-width="2.2" />
              </button>
            </div>
            <div class="meta">
              <span class="name">{{ a.name }}</span>
            </div>
          </div>
        </div>
        <p v-else class="no-result">没有匹配「{{ query }}」的素材</p>
      </div>
      <div class="media-foot">拖动素材到时间线图层，或双击加入主轨</div>
    </template>

    <div v-else class="panel-body empty-body">
      <div class="empty">
        <Mountain :size="30" :stroke-width="1.5" />
        <p>导入本地视频、照片，或载入内置素材</p>
        <div class="empty-actions">
          <button class="btn-primary" @click="onImport">导入本地文件</button>
          <button class="btn-secondary" @click="store.importDemo()">载入内置素材</button>
        </div>
      </div>
    </div>

    <MediaPickerModal v-if="store.importPickerOpen" />
  </div>
</template>

<style scoped>
.media-top {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px 8px;
}
.search {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 9px;
  border-radius: 6px;
  background: var(--soft);
  color: var(--text-3);
  border: 1px solid transparent;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}
.search:focus-within {
  border-color: var(--accent);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--accent-10);
}
.search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 12.5px;
  color: var(--text-1);
}
.search input::placeholder {
  color: var(--text-3);
}
.import-btn {
  flex: none;
  height: 30px;
  padding: 0 11px;
  font-size: 12px;
}
.chips {
  flex: none;
  display: flex;
  gap: 4px;
  padding: 0 14px 10px;
}
.chip {
  height: 24px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 11.5px;
  font-weight: 450;
  color: var(--text-2);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.chip i {
  font-style: normal;
  font-size: 10.5px;
  color: var(--text-3);
}
.chip:hover {
  background: var(--soft);
  color: var(--text-1);
}
.chip.on {
  background: var(--accent-10);
  color: var(--accent);
  font-weight: 600;
}
.chip.on i {
  color: var(--accent);
}
.media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(116px, 1fr));
  gap: 12px 10px;
}
.media-card {
  border-radius: 8px;
  overflow: hidden;
  background: var(--bg-panel);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  cursor: grab;
  user-select: none;
  transition:
    box-shadow 0.16s var(--ease),
    opacity 0.12s;
}
.media-card:hover {
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.05),
    0 6px 16px rgba(0, 0, 0, 0.08),
    inset 0 0 0 1px rgba(0, 0, 0, 0.1);
}
.media-card:active {
  cursor: grabbing;
}
.media-card.dragging {
  opacity: 0.45;
}
.thumb {
  position: relative;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  background: var(--clip-video-bg);
}
.thumb .clip-thumb {
  transition: transform 0.28s var(--ease);
}
.media-card:hover .thumb .clip-thumb {
  transform: scale(1.04);
}
.kind-badge {
  position: absolute;
  left: 5px;
  top: 5px;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.48);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.dur {
  position: absolute;
  right: 5px;
  bottom: 5px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 9.5px;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
}
.add-btn {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 26px;
  height: 26px;
  margin: -13px 0 0 -13px;
  border-radius: 50%;
  background: var(--accent);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  transform: scale(0.9);
  transition:
    opacity 0.15s ease,
    transform 0.15s var(--ease),
    background-color 0.12s;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.28);
}
.media-card:hover .add-btn,
.media-card:focus-within .add-btn {
  opacity: 1;
  transform: scale(1);
}
.add-btn:hover {
  background: var(--accent-hover);
}
.add-btn:active {
  background: var(--accent-pressed);
  transform: scale(0.92);
}
.meta {
  padding: 6px 8px 7px;
}
.name {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.media-foot {
  flex: none;
  padding: 8px 14px;
  border-top: 1px solid var(--line-soft);
  background: #fbfbfc;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.no-result {
  padding: 32px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
}
.empty-body {
  padding-top: 12px;
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 220px;
  padding: 0 20px;
  border: 1px dashed rgba(0, 0, 0, 0.14);
  border-radius: 10px;
  color: var(--text-3);
  text-align: center;
  background: var(--surface-2);
}
.empty p {
  color: var(--text-2);
  font-size: 12.5px;
}
.empty-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.empty-actions .btn-primary,
.empty-actions .btn-secondary {
  height: 28px;
  font-size: 12px;
}
</style>

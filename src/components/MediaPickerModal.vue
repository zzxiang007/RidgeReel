<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, type Component } from 'vue'
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronRight,
  Download,
  FileImage,
  FileText,
  FileVideo,
  Film,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Image as ImageIcon,
  LoaderCircle,
  Monitor,
  RefreshCw,
  X
} from 'lucide-vue-next'
import { useProjectStore } from '@/stores/project'
import {
  formatBytes,
  listMediaDir,
  listMediaDrives,
  type MediaDirEntry,
  type MediaDirInfo,
  type MediaPlace
} from '@/ui/fsNav'

const store = useProjectStore()

let lastDir = ''

const cur = ref<MediaDirInfo | null>(null)
const drives = ref<MediaPlace[]>([])
const loading = ref(true)
const error = ref('')
const importing = ref(false)
const selected = ref<string[]>([])
const anchor = ref(-1)
const listEl = ref<HTMLElement | null>(null)
const dialogEl = ref<HTMLElement | null>(null)
let seq = 0

const crumbs = computed<{ name: string; path: string }[]>(() => {
  const p = cur.value?.path ?? ''
  if (!p) return []
  if (p.startsWith('\\\\')) return [{ name: p, path: p }]
  const out: { name: string; path: string }[] = []
  const drive = p.match(/^([A-Za-z]:)[\\/]?/)
  let curPath = ''
  let rest = ''
  if (drive) {
    curPath = `${drive[1]}\\`
    out.push({ name: drive[1], path: curPath })
    rest = p.slice(drive[0].length)
  } else {
    curPath = '/'
    out.push({ name: '/', path: '/' })
    rest = p.replace(/^\/+/, '')
  }
  const sep = drive ? '\\' : '/'
  for (const seg of rest.split(/[\\/]+/).filter(Boolean)) {
    curPath = curPath.endsWith(sep) ? curPath + seg : curPath + sep + seg
    out.push({ name: seg, path: curPath })
  }
  return out
})

const fileEntries = computed(() => (cur.value?.entries ?? []).filter((e) => !e.isDir))
const selectedCount = computed(() => selected.value.length)
const places = computed<MediaPlace[]>(() => cur.value?.places ?? [])

const placeIcons: Record<string, Component> = {
  主目录: Home,
  桌面: Monitor,
  下载: Download,
  图片: ImageIcon,
  视频: Film,
  文档: FileText
}

function placeIcon(name: string): Component {
  return placeIcons[name] ?? Folder
}

function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error:\s*/, '')
}

async function go(path: string): Promise<void> {
  const my = ++seq
  loading.value = true
  error.value = ''
  selected.value = []
  anchor.value = -1
  try {
    const res = await listMediaDir(path)
    if (my !== seq) return
    cur.value = res
    lastDir = res.path
    loading.value = false
    void nextTick(() => listEl.value?.scrollTo({ top: 0 }))
  } catch (e) {
    if (my !== seq) return
    loading.value = false
    error.value = errText(e)
  }
}

function up(): void {
  if (cur.value?.parent && !loading.value) void go(cur.value.parent)
}

function refresh(): void {
  if (loading.value) return
  void go(cur.value?.path ?? lastDir)
}

function close(): void {
  if (importing.value) return
  store.closeImportPicker()
}

function isSelected(path: string): boolean {
  return selected.value.includes(path)
}

function fileIndex(path: string): number {
  return fileEntries.value.findIndex((f) => f.path === path)
}

function clickFile(e: MouseEvent, entry: MediaDirEntry): void {
  if (importing.value) return
  const idx = fileIndex(entry.path)
  if (e.shiftKey && anchor.value >= 0) {
    const a = Math.min(anchor.value, idx)
    const b = Math.max(anchor.value, idx)
    selected.value = fileEntries.value.slice(a, b + 1).map((f) => f.path)
    return
  }
  if (e.ctrlKey || e.metaKey) {
    if (isSelected(entry.path)) selected.value = selected.value.filter((p) => p !== entry.path)
    else selected.value = [...selected.value, entry.path]
    anchor.value = idx
    return
  }
  selected.value = [entry.path]
  anchor.value = idx
}

async function confirm(paths?: string[]): Promise<void> {
  const list = paths ?? selected.value
  if (!list.length || importing.value) return
  importing.value = true
  try {
    await store.importPaths(list)
    store.closeImportPicker()
  } finally {
    importing.value = false
  }
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    close()
  } else if (e.key === 'Enter') {
    if (document.activeElement instanceof HTMLButtonElement) return
    e.preventDefault()
    if (selectedCount.value && !loading.value && !error.value) void confirm()
  } else if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) {
    if (error.value) return
    e.preventDefault()
    up()
  }
}

function formatDate(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  void nextTick(() => dialogEl.value?.focus())
  void listMediaDrives()
    .then((d) => {
      drives.value = d
    })
    .catch(() => {})
  void go(lastDir)
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKey, true))
</script>

<template>
  <Teleport to="body">
    <div class="picker-mask" @pointerdown.self="close">
      <section
        ref="dialogEl"
        class="picker"
        role="dialog"
        aria-modal="true"
        aria-label="导入本地素材"
        tabindex="-1"
      >
        <header class="pk-head">
          <span class="pk-icon"><FolderOpen :size="16" :stroke-width="1.8" /></span>
          <div class="pk-title">
            <h3>导入本地素材</h3>
            <p>本机视频与照片 · 可多选</p>
          </div>
          <button class="icon-btn pk-close" title="关闭 (Esc)" :disabled="importing" @click="close">
            <X :size="16" :stroke-width="1.9" />
          </button>
        </header>

        <div class="pk-body">
          <aside class="pk-side">
            <button
              v-for="p in places"
              :key="p.path"
              class="pk-place"
              :class="{ on: cur?.path === p.path }"
              :title="p.path"
              @click="go(p.path)"
            >
              <component :is="placeIcon(p.name)" :size="15" :stroke-width="1.7" />
              <span>{{ p.name }}</span>
            </button>
            <div v-if="drives.length" class="pk-side-title">磁盘</div>
            <button
              v-for="d in drives"
              :key="d.path"
              class="pk-place"
              :class="{ on: cur?.path === d.path }"
              :title="d.path"
              @click="go(d.path)"
            >
              <HardDrive :size="15" :stroke-width="1.7" />
              <span>{{ d.name }}</span>
            </button>
          </aside>

          <div class="pk-main">
            <div class="pk-bar">
              <button class="icon-btn pk-nav" :disabled="!cur?.parent || loading || importing" title="上一级 (Alt+↑)" @click="up">
                <ArrowUp :size="16" :stroke-width="1.8" />
              </button>
              <div class="pk-crumbs">
                <template v-for="(c, i) in crumbs" :key="c.path">
                  <button class="pk-crumb" :class="{ cur: i === crumbs.length - 1 }" :title="c.path" @click="go(c.path)">
                    {{ c.name }}
                  </button>
                  <ChevronRight v-if="i < crumbs.length - 1" :size="12" :stroke-width="1.8" class="pk-sep" />
                </template>
              </div>
              <button class="icon-btn pk-nav" :disabled="loading || importing" title="刷新" @click="refresh">
                <RefreshCw :size="14" :stroke-width="1.8" />
              </button>
            </div>

            <div ref="listEl" class="pk-list">
              <div v-if="loading" class="pk-state">
                <LoaderCircle :size="18" :stroke-width="1.8" class="spin" />
                <span>正在读取文件夹…</span>
              </div>
              <div v-else-if="error" class="pk-state err">
                <AlertCircle :size="20" :stroke-width="1.8" />
                <span>{{ error }}</span>
                <button class="btn-secondary pk-retry" @click="refresh">重试</button>
              </div>
              <div v-else-if="!cur?.entries.length" class="pk-state">
                <Folder :size="22" :stroke-width="1.5" />
                <span>这个文件夹里没有子文件夹或可导入的视频、照片</span>
              </div>
              <template v-else>
                <button
                  v-for="e in cur?.entries.filter((x) => x.isDir)"
                  :key="e.path"
                  class="pk-row dir"
                  :title="e.path"
                  @click="go(e.path)"
                >
                  <Folder :size="17" :stroke-width="1.7" class="ic folder" />
                  <span class="pk-name">{{ e.name }}</span>
                  <ChevronRight :size="13" :stroke-width="1.7" class="pk-arrow" />
                </button>
                <div
                  v-for="e in fileEntries"
                  :key="e.path"
                  class="pk-row file"
                  :class="{ sel: isSelected(e.path) }"
                  :title="e.path"
                  role="option"
                  :aria-selected="isSelected(e.path)"
                  tabindex="-1"
                  @click="clickFile($event, e)"
                  @dblclick="confirm([e.path])"
                >
                  <span class="pk-check" :class="{ on: isSelected(e.path) }">
                    <Check v-if="isSelected(e.path)" :size="11" :stroke-width="3" />
                  </span>
                  <component
                    :is="e.kind === 'video' ? FileVideo : FileImage"
                    :size="17"
                    :stroke-width="1.7"
                    class="ic"
                    :class="e.kind === 'video' ? 'video' : 'photo'"
                  />
                  <span class="pk-name">{{ e.name }}</span>
                  <span class="pk-tag" :class="e.kind">{{ e.kind === 'video' ? '视频' : '照片' }}</span>
                  <span class="pk-size num">{{ formatBytes(e.size) }}</span>
                  <span class="pk-date num">{{ formatDate(e.modified) }}</span>
                </div>
              </template>
            </div>

            <footer class="pk-foot">
              <span class="pk-cur" :title="cur?.path">{{ cur?.path ?? '' }}</span>
              <span v-if="selectedCount" class="pk-count">已选 {{ selectedCount }} 项</span>
              <button class="btn-secondary pk-btn" :disabled="importing" @click="close">取消</button>
              <button
                class="btn-primary pk-btn"
                :disabled="!selectedCount || loading || !!error || importing"
                @click="confirm()"
              >
                <LoaderCircle v-if="importing" :size="13" :stroke-width="2" class="spin" />
                {{ importing ? '正在导入…' : selectedCount ? `导入 ${selectedCount} 个素材` : '导入素材' }}
              </button>
            </footer>
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.picker-mask {
  position: fixed;
  inset: 0;
  z-index: 110;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.28);
}
.picker {
  width: min(720px, calc(100vw - 48px));
  height: min(540px, calc(100vh - 72px));
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-dialog);
  overflow: hidden;
  outline: none;
  animation: dialogIn 0.16s var(--ease);
}
.pk-head {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border-soft);
}
.pk-icon {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: var(--accent-16);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.pk-title {
  flex: 1;
  min-width: 0;
}
.pk-title h3 {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-1);
  line-height: 1.25;
}
.pk-title p {
  margin-top: 1px;
  font-size: 11px;
  color: var(--text-3);
}
.pk-close {
  margin-right: -4px;
}
.pk-body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.pk-side {
  width: 152px;
  flex: none;
  padding: 8px 6px;
  background: var(--bg-window);
  border-right: 1px solid var(--line-soft);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pk-side-title {
  padding: 10px 8px 4px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: var(--text-3);
}
.pk-place {
  height: 30px;
  padding: 0 8px;
  border-radius: 7px;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--text-1);
  text-align: left;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}
.pk-place svg {
  color: var(--text-2);
  flex: none;
}
.pk-place span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.pk-place:hover {
  background: var(--hover);
}
.pk-place.on {
  background: var(--accent-16);
  color: var(--accent);
  font-weight: 600;
}
.pk-place.on svg {
  color: var(--accent);
}
.pk-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.pk-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  height: 42px;
  padding: 0 10px 0 8px;
  border-bottom: 1px solid var(--border-soft);
}
.pk-nav {
  flex: none;
  width: 28px;
  height: 28px;
}
.pk-crumbs {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 1px;
  overflow-x: auto;
  scrollbar-width: none;
  padding: 0 2px;
}
.pk-crumbs::-webkit-scrollbar {
  display: none;
}
.pk-crumb {
  flex: none;
  height: 24px;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
}
.pk-crumb:hover {
  background: var(--hover);
  color: var(--text-1);
}
.pk-crumb.cur {
  color: var(--text-1);
  font-weight: 600;
}
.pk-sep {
  color: var(--text-3);
  flex: none;
  opacity: 0.7;
}
.pk-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px;
}
.pk-row {
  width: 100%;
  height: 34px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 8px;
  border-radius: 7px;
  text-align: left;
  transition: background 0.1s ease;
}
.pk-row:hover {
  background: var(--hover);
}
.pk-row.dir {
  cursor: pointer;
}
.pk-row.file {
  cursor: default;
}
.pk-row.file.sel {
  background: var(--accent-10);
}
.pk-row.file.sel:hover {
  background: var(--accent-16);
}
.icon-btn.pk-nav:disabled {
  opacity: 0.35;
}
.pk-check {
  width: 16px;
  height: 16px;
  flex: none;
  border-radius: 4px;
  border: 1.5px solid rgba(0, 0, 0, 0.2);
  background: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  transition: background 0.1s ease, border-color 0.1s ease;
}
.pk-check.on {
  background: var(--accent);
  border-color: var(--accent);
}
.ic {
  flex: none;
}
.ic.folder {
  color: #d9911a;
}
.ic.video {
  color: var(--accent);
}
.ic.photo {
  color: #1f8a45;
}
.pk-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pk-arrow {
  flex: none;
  color: var(--text-3);
  opacity: 0.55;
}
.pk-tag {
  flex: none;
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  line-height: 1.5;
}
.pk-tag.video {
  color: var(--accent);
  background: var(--accent-10);
}
.pk-tag.photo {
  color: #1b6a37;
  background: rgba(31, 138, 69, 0.12);
}
.pk-size,
.pk-date {
  flex: none;
  font-size: 11px;
  color: var(--text-3);
  width: 70px;
  text-align: right;
}
.pk-date {
  width: 92px;
}
.pk-state {
  min-height: 220px;
  padding: 32px 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  font-size: 12.5px;
  color: var(--text-3);
}
.pk-state.err {
  color: #c0392b;
  word-break: break-word;
  user-select: text;
}
.pk-retry {
  height: 26px;
  font-size: 12px;
}
.pk-foot {
  flex: none;
  min-height: 52px;
  padding: 0 12px 0 14px;
  border-top: 1px solid var(--border-soft);
  display: flex;
  align-items: center;
  gap: 8px;
  background: #fff;
}
.pk-cur {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pk-count {
  flex: none;
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 600;
}
.pk-btn {
  flex: none;
  height: 30px;
  border-radius: 7px;
  font-size: 12.5px;
}
.pk-btn.btn-primary {
  min-width: 104px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .picker {
    animation: none;
  }
  .spin {
    animation: none;
  }
  .pk-row,
  .pk-place,
  .pk-crumb,
  .pk-check {
    transition: none;
  }
}
</style>

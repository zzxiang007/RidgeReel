<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Check, Copy, Keyboard, Minus, Mountain, Redo2, Square, Undo2, X } from 'lucide-vue-next'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()
const editing = ref(false)
const draft = ref('')
const inputEl = ref<HTMLInputElement | null>(null)

const isMax = ref(false)
let unlistenResize: (() => void) | null = null
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

async function syncMax(): Promise<void> {
  if (!inTauri) return
  try {
    isMax.value = await getCurrentWindow().isMaximized()
  } catch {
    /* 非 Tauri 环境忽略 */
  }
}

async function minimize(): Promise<void> {
  if (!inTauri) return
  try {
    await getCurrentWindow().minimize()
  } catch {
    /* ignore */
  }
}

async function toggleMaximize(): Promise<void> {
  if (!inTauri) return
  try {
    await getCurrentWindow().toggleMaximize()
    await syncMax()
  } catch {
    /* ignore */
  }
}

async function closeWindow(): Promise<void> {
  if (!inTauri) return
  try {
    await getCurrentWindow().close()
  } catch {
    /* ignore */
  }
}

onMounted(async () => {
  if (!inTauri) return
  await syncMax()
  try {
    unlistenResize = await getCurrentWindow().onResized(() => {
      void syncMax()
    })
  } catch {
    /* ignore */
  }
})

onBeforeUnmount(() => {
  unlistenResize?.()
})

async function startEdit() {
  draft.value = store.projectName
  editing.value = true
  await nextTick()
  inputEl.value?.focus()
  inputEl.value?.select()
}

function commitName() {
  if (!editing.value) return
  editing.value = false
  store.renameProject(draft.value)
}
</script>

<template>
  <header class="topbar" data-tauri-drag-region>
    <span class="tb-brand" aria-hidden="true" data-tauri-drag-region><Mountain :size="14" :stroke-width="2" /></span>
    <button class="tb-new" @click="store.requestNew()">新建</button>
    <span class="tb-sep" />
    <span class="tb-crumb" data-tauri-drag-region>工程</span>
    <input
      v-if="editing"
      ref="inputEl"
      v-model="draft"
      class="tb-name-input"
      spellcheck="false"
      @blur="commitName"
      @keydown.enter="commitName"
      @keydown.esc="editing = false"
    />
    <button v-else class="tb-name" title="点击重命名工程" @click="startEdit">{{ store.projectName }}</button>

    <div class="tb-history">
      <button class="icon-btn tb-icon" :disabled="!store.canUndo" title="撤销 (Ctrl+Z)" @click="store.undo()">
        <Undo2 :size="16" :stroke-width="1.7" />
      </button>
      <button class="icon-btn tb-icon" :disabled="!store.canRedo" title="重做 (Ctrl+Shift+Z)" @click="store.redo()">
        <Redo2 :size="16" :stroke-width="1.7" />
      </button>
    </div>

    <span class="tb-spacer" data-tauri-drag-region />

    <span class="tb-saved" title="工程改动自动保存到本机" data-tauri-drag-region>
      <Check :size="12" :stroke-width="2" />
      已自动保存
    </span>
    <button class="icon-btn tb-icon" title="快捷键 (?)" @click="store.openShortcuts()">
      <Keyboard :size="16" :stroke-width="1.7" />
    </button>
    <button class="btn-primary tb-export" :disabled="store.isEmpty" @click="store.openExport()">导出</button>

    <div class="win-controls">
      <button class="win-btn" title="最小化" aria-label="最小化" @click="minimize">
        <Minus :size="15" :stroke-width="1.6" />
      </button>
      <button
        class="win-btn"
        :title="isMax ? '还原' : '最大化'"
        :aria-label="isMax ? '还原' : '最大化'"
        @click="toggleMaximize"
      >
        <Copy v-if="isMax" :size="13" :stroke-width="1.7" style="transform: scaleX(-1)" />
        <Square v-else :size="12" :stroke-width="1.6" />
      </button>
      <button class="win-btn win-close" title="关闭" aria-label="关闭" @click="closeWindow">
        <X :size="15" :stroke-width="1.6" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  height: 48px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 0 14px;
  background: var(--bg-window);
  box-shadow: inset 0 -1px 0 var(--line);
  position: relative;
  z-index: 20;
}
.tb-brand {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--text-1);
  color: #f5f5f7;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.tb-new {
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-2);
  transition:
    color 0.12s ease,
    background-color 0.12s ease;
}
.tb-new:hover {
  color: var(--text-1);
  background: var(--soft);
}
.tb-new:active {
  background: var(--soft-2);
}
.tb-sep {
  width: 1px;
  height: 15px;
  background: rgba(0, 0, 0, 0.1);
  flex: none;
}
.tb-crumb {
  font-size: 12px;
  color: var(--text-3);
  flex: none;
}
.tb-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.2px;
  color: var(--text-1);
  padding: 4px 7px;
  border-radius: 6px;
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: background-color 0.12s ease;
}
.tb-name:hover {
  background: var(--soft);
}
.tb-name:active {
  background: var(--soft-2);
}
.tb-name-input {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.2px;
  color: var(--text-1);
  background: var(--surface);
  border: 1px solid var(--accent);
  box-shadow: 0 0 0 3px var(--accent-10);
  border-radius: 6px;
  padding: 4px 8px;
  width: 240px;
  outline: none;
}
.tb-history {
  display: flex;
  align-items: center;
  gap: 1px;
  margin-left: 4px;
  padding-left: 6px;
  border-left: 1px solid rgba(0, 0, 0, 0.08);
}
.tb-icon {
  width: 28px;
  height: 28px;
}
.tb-spacer {
  flex: 1;
  align-self: stretch;
}
.tb-saved {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.tb-saved svg {
  color: var(--green);
}
.tb-export {
  min-width: 64px;
  height: 28px;
  padding: 0 16px;
  font-size: 12.5px;
  margin-left: 2px;
}
.win-controls {
  display: flex;
  align-self: stretch;
  margin-left: 4px;
}
.win-btn {
  width: 46px;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  transition:
    background-color 0.1s ease,
    color 0.1s ease;
}
.win-btn:hover {
  background: rgba(0, 0, 0, 0.065);
  color: var(--text-1);
}
.win-btn:active {
  background: rgba(0, 0, 0, 0.11);
}
.win-close:hover {
  background: #d70015;
  color: #fff;
}
.win-close:active {
  background: #b30012;
  color: #fff;
}
</style>

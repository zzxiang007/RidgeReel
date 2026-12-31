<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { FPS } from '@/domain'
import { useProjectStore } from '@/stores/project'
import { usePaneResize } from '@/ui/usePaneResize'
import TopBar from '@/components/TopBar.vue'
import LeftPanel from '@/components/panels/LeftPanel.vue'
import PreviewStage from '@/components/PreviewStage.vue'
import InspectorPanel from '@/components/InspectorPanel.vue'
import TimelinePanel from '@/components/TimelinePanel.vue'
import ExportModal from '@/components/ExportModal.vue'
import ConfirmModal from '@/components/ConfirmModal.vue'
import ShortcutsModal from '@/components/ShortcutsModal.vue'
import ToastHost from '@/components/ToastHost.vue'

const store = useProjectStore()

const leftPaneEl = ref<HTMLElement | null>(null)
const rightPaneEl = ref<HTMLElement | null>(null)
const timelineDockEl = ref<HTMLElement | null>(null)

const CENTER_MIN = 360
const LEFT_MIN = 320
const RIGHT_MIN = 320

function clamp(v: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, v)))
}

const {
  style: rightStyle,
  resizing: rightResizing,
  widthPx: rightWidthPx,
  onPointerDown: onRightPointerDown,
  onKeyDown: onRightKeyDown,
  reset: resetRight
} = usePaneResize(rightPaneEl, {
  axis: 'x',
  invert: true,
  min: RIGHT_MIN,
  max: 620,
  storageKey: 'ridge-reel.layout.right.v1',
  reserve: () => LEFT_MIN + CENTER_MIN,
  defaultPx: (w) => clamp(w * 0.275, 380, 520)
})

const {
  style: leftStyle,
  resizing: leftResizing,
  onPointerDown: onLeftPointerDown,
  onKeyDown: onLeftKeyDown,
  reset: resetLeft
} = usePaneResize(leftPaneEl, {
  axis: 'x',
  min: LEFT_MIN,
  max: 760,
  storageKey: 'ridge-reel.layout.left.v1',
  reserve: () => rightWidthPx.value + CENTER_MIN,
  defaultPx: (w) => clamp(w * 0.36, 480, 680)
})

const {
  style: timelineStyle,
  resizing: timelineResizing,
  onPointerDown: onTimelinePointerDown,
  onKeyDown: onTimelineKeyDown,
  reset: resetTimeline
} = usePaneResize(timelineDockEl, {
  axis: 'y',
  invert: true,
  min: 200,
  max: 620,
  storageKey: 'ridge-reel.layout.timeline.v1',
  reserve: () => 48 + 280,
  defaultPx: () => Math.min(40 + 26 + store.tracks.length * 44 + 8, 468)
})

let raf = 0
let last = 0

function frame(now: number) {
  if (store.playing) {
    const dt = Math.min(0.1, (now - last) / 1000)
    store.tick(dt)
  }
  last = now
  raf = requestAnimationFrame(frame)
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  if (!t) return false
  const tag = t.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable
}

function zoomTimeline(dir: number): void {
  store.pps = Math.min(120, Math.max(4, Math.round(store.pps * (dir > 0 ? 1.25 : 0.8) * 10) / 10))
}

function fitTimeline(): void {
  if (store.duration <= 0) return
  const sc = document.querySelector<HTMLElement>('.tl-scroll')
  const width = sc?.clientWidth ?? window.innerWidth - 170
  store.pps = Math.min(120, Math.max(4, (width - 16) / store.duration))
}

function onKeydown(e: KeyboardEvent) {
  const k = e.key.toLowerCase()
  if (e.key === 'Escape') {
    if (store.importPickerOpen) store.closeImportPicker()
    else if (store.exportOpen) store.closeExport()
    else if (store.newOpen) store.cancelNew()
    else if (store.shortcutsOpen) store.closeShortcuts()
    else if (store.previewFull) store.togglePreviewFull()
    else if (store.selectedId || store.selectedIds.length) store.clearSelection()
    return
  }
  if (isTyping(e)) return
  if (store.importPickerOpen || store.exportOpen || store.newOpen || store.shortcutsOpen) return

  const mod = e.ctrlKey || e.metaKey
  if (e.key === 'F1' || (e.key === '?' && !mod)) {
    e.preventDefault()
    store.openShortcuts()
    return
  }

  if (mod) {
    e.preventDefault()
    switch (k) {
      case 'z':
        if (e.shiftKey) store.redo()
        else store.undo()
        break
      case 'y':
        store.redo()
        break
      case 'd':
        store.duplicateSelected()
        break
      case 'b':
        store.splitAtPlayhead()
        break
      case 'a':
        store.selectAll()
        break
      case 'c':
        store.copySelected()
        break
      case 'x':
        store.cutSelected()
        break
      case 'v':
        store.pasteAtPlayhead()
        break
      case 'e':
        if (!store.isEmpty) store.openExport()
        break
      case 'n':
        store.requestNew()
        break
      case 's':
        store.showToast('工程已自动保存到本机')
        break
      default:
        break
    }
    return
  }

  if (e.altKey) {
    if (k === 'r') {
      e.preventDefault()
      void store.toggleRecording()
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      store.moveSelectedByFrame(-1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      store.moveSelectedByFrame(1)
    }
    return
  }

  if (e.key === ' ') {
    e.preventDefault()
    store.togglePlay()
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault()
    if (e.shiftKey) store.rippleDeleteSelected()
    else store.deleteSelected()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    store.seek(store.currentTime - (e.shiftKey ? 1 : 1 / FPS))
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    store.seek(store.currentTime + (e.shiftKey ? 1 : 1 / FPS))
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    store.prevEditPoint()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    store.nextEditPoint()
  } else if (e.key === 'Home') {
    e.preventDefault()
    store.seek(0)
  } else if (e.key === 'End') {
    e.preventDefault()
    store.seek(store.duration)
  } else if (k === 's') {
    e.preventDefault()
    store.splitAtPlayhead()
  } else if (k === 't') {
    e.preventDefault()
    store.addText('片名')
  } else if (k === 'n') {
    e.preventDefault()
    store.snap = !store.snap
    store.showToast(store.snap ? '吸附：开' : '吸附：关')
  } else if (k === 'f') {
    e.preventDefault()
    store.togglePreviewFull()
  } else if (k === 'j') {
    e.preventDefault()
    store.playBackward()
  } else if (k === 'k') {
    e.preventDefault()
    store.pause()
  } else if (k === 'l') {
    e.preventDefault()
    store.playForward()
  } else if (e.key === '[') {
    e.preventDefault()
    store.trimAtPlayhead('start')
  } else if (e.key === ']') {
    e.preventDefault()
    store.trimAtPlayhead('end')
  } else if (e.key === '=' || e.key === '+') {
    e.preventDefault()
    zoomTimeline(1)
  } else if (e.key === '-' || e.key === '_') {
    e.preventDefault()
    zoomTimeline(-1)
  } else if (e.key === '\\') {
    e.preventDefault()
    fitTimeline()
  }
}

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  raf = requestAnimationFrame(frame)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  cancelAnimationFrame(raf)
  if (store.recording) store.stopRecording()
})
</script>

<template>
  <div class="app">
    <TopBar />
    <main class="workspace">
      <div ref="leftPaneEl" class="pane pane-left" :style="leftStyle">
        <LeftPanel />
        <div
          class="pane-resizer resizer-right"
          :class="{ dragging: leftResizing }"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整素材库宽度"
          tabindex="0"
          title="拖动调整素材库宽度，双击复位"
          @pointerdown="onLeftPointerDown"
          @keydown="onLeftKeyDown"
          @dblclick.prevent="resetLeft"
        />
      </div>
      <div class="pane pane-center">
        <PreviewStage />
      </div>
      <div ref="rightPaneEl" class="pane pane-right" :style="rightStyle">
        <div
          class="pane-resizer resizer-left"
          :class="{ dragging: rightResizing }"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整检查器宽度"
          tabindex="0"
          title="拖动调整检查器宽度，双击复位"
          @pointerdown="onRightPointerDown"
          @keydown="onRightKeyDown"
          @dblclick.prevent="resetRight"
        />
        <InspectorPanel />
      </div>
    </main>
    <div ref="timelineDockEl" class="timeline-dock" :style="timelineStyle">
      <div
        class="pane-resizer resizer-top"
        :class="{ dragging: timelineResizing }"
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整时间线高度"
        tabindex="0"
        title="拖动调整时间线高度，双击复位"
        @pointerdown="onTimelinePointerDown"
        @keydown="onTimelineKeyDown"
        @dblclick.prevent="resetTimeline"
      />
      <TimelinePanel />
    </div>
    <ExportModal />
    <ConfirmModal />
    <ShortcutsModal />
    <ToastHost />
  </div>
</template>

<style scoped>
.app {
  height: 100vh;
  min-width: 1200px;
  min-height: 760px;
  display: flex;
  flex-direction: column;
  background: var(--bg-window);
  overflow: hidden;
}
.workspace {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
  background: var(--bg-panel);
  overflow: hidden;
}
.pane {
  position: relative;
  min-height: 0;
  background: var(--bg-panel);
}
.pane-left {
  flex: none;
  border-right: 1px solid var(--line);
}
.pane-left :deep(.left-panel) {
  border-right: none;
}
.pane-center {
  flex: 1 1 0;
  min-width: 360px;
  display: flex;
}
.pane-right {
  flex: none;
  border-left: 1px solid var(--line);
  display: flex;
}
.pane-right :deep(.insp) {
  border-left: none;
}
.timeline-dock {
  position: relative;
  flex: none;
  border-top: 1px solid var(--line);
  background: var(--bg-panel);
  overflow: visible;
}
.timeline-dock :deep(.timeline) {
  border-top: none;
}
</style>

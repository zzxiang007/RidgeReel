<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { CheckCircle2, Film, FolderOpen, LoaderCircle, TriangleAlert, X } from 'lucide-vue-next'
import { useProjectStore } from '@/stores/project'
import { exportProject, type ExportTitleClass } from '@/export/exporter'

const store = useProjectStore()

type Phase = 'idle' | 'preparing' | 'encoding' | 'saving' | 'done' | 'error'

const phase = ref<Phase>('idle')
const progress = ref(0)
const errorMsg = ref('')
const savedPath = ref('')

const outDir = '视频\\山野Vlog'
const defaultPath = computed(() => `${outDir}\\${store.projectName}.mp4`)
const displayPath = computed(() => (phase.value === 'done' && savedPath.value ? savedPath.value : defaultPath.value))

const specs = [
  { k: '画面', v: '1080×1920 · 30fps' },
  { k: '编码', v: 'H.264 · 10 Mbps' },
  { k: '声音', v: 'AAC 192k · 48kHz 立体声' },
  { k: '格式', v: 'MP4 · 9:16' }
]

const busy = computed(() => phase.value === 'preparing' || phase.value === 'encoding' || phase.value === 'saving')
const percent = computed(() => (phase.value === 'saving' || phase.value === 'done' ? 100 : Math.max(0, Math.min(100, Math.round(progress.value)))))

const statusText = computed(() => {
  if (phase.value === 'preparing') return '正在准备素材与编码器…'
  if (phase.value === 'encoding') return `正在合成画面与音频 · ${percent.value}%`
  if (phase.value === 'saving') return '正在写入视频文件…'
  if (phase.value === 'done') return '导出完成'
  if (phase.value === 'error') return '导出失败'
  return ''
})

watch(
  () => store.exportOpen,
  (open) => {
    if (open && !store.exportBusy) {
      phase.value = 'idle'
      progress.value = 0
      errorMsg.value = ''
      savedPath.value = ''
    }
  }
)

async function startExport(): Promise<void> {
  if (busy.value) return
  if (store.isEmpty) {
    store.showToast('时间线为空，先导入素材再导出')
    return
  }
  phase.value = 'preparing'
  progress.value = 0
  errorMsg.value = ''
  savedPath.value = ''
  store.exportBusy = true
  try {
    // 让界面先渲染“准备中”再进入同步性较强的编码准备
    await new Promise((r) => setTimeout(r, 30))
    const result = await exportProject({
      clips: JSON.parse(JSON.stringify(store.clips)),
      duration: store.duration,
      bgMode: store.bgMode,
      fit: store.fit,
      titleClass: (store.currentTemplate?.titleClass ?? 'left') as ExportTitleClass,
      trackHidden: { ...store.trackHidden },
      trackMuted: { ...store.trackMuted },
      trackOrder: store.tracks.map((t) => t.id),
      onProgress: (p) => {
        phase.value = 'encoding'
        progress.value = p
      }
    })
    phase.value = 'saving'
    progress.value = 100
    if (!('__TAURI_INTERNALS__' in window)) {
      throw new Error('导出写盘仅在桌面客户端中可用')
    }
    const path = await invoke<string>('save_export', result.bytes, {
      headers: { 'x-filename': encodeURIComponent(store.projectName) }
    })
    savedPath.value = path
    phase.value = 'done'
    store.showToast('导出完成，已保存 MP4')
  } catch (err) {
    console.error('[export]', err)
    errorMsg.value = err instanceof Error ? err.message : String(err)
    phase.value = 'error'
  } finally {
    store.exportBusy = false
  }
}

async function reveal(): Promise<void> {
  if (!savedPath.value) return
  try {
    await invoke('reveal_export', { path: savedPath.value })
  } catch (err) {
    store.showToast(err instanceof Error ? err.message : '无法打开资源管理器')
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="store.exportOpen" class="modal-mask" @pointerdown.self="store.closeExport()">
      <div class="modal export-modal" role="dialog" aria-modal="true" aria-label="导出">
        <header class="modal-head">
          <span class="modal-icon"><Film :size="16" :stroke-width="1.8" /></span>
          <h3>导出</h3>
          <button class="icon-btn modal-close" title="关闭 (Esc)" :disabled="busy" @click="store.closeExport()">
            <X :size="16" :stroke-width="1.9" />
          </button>
        </header>

        <div class="path-box">
          <FolderOpen :size="16" :stroke-width="1.7" />
          <div class="path-text">
            <span class="path-main">{{ displayPath }}</span>
            <span class="path-sub">自动创建目录 · 同名文件直接覆盖 · 完成后在此显示实际路径</span>
          </div>
        </div>

        <dl class="spec-grid">
          <div v-for="s in specs" :key="s.k" class="spec">
            <dt>{{ s.k }}</dt>
            <dd class="num">{{ s.v }}</dd>
          </div>
        </dl>

        <div v-if="phase !== 'idle'" class="progress-block" :class="phase">
          <div class="progress-head">
            <span class="progress-status">
              <LoaderCircle v-if="busy" :size="14" :stroke-width="2" class="spin" />
              <CheckCircle2 v-else-if="phase === 'done'" :size="14" :stroke-width="2" />
              <TriangleAlert v-else :size="14" :stroke-width="2" />
              {{ statusText }}
            </span>
            <span v-if="phase === 'encoding' || phase === 'saving' || phase === 'done'" class="progress-num num">{{ percent }}%</span>
          </div>
          <div class="progress-track" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" :class="{ error: phase === 'error' }" :style="{ width: `${phase === 'error' ? 100 : percent}%` }" />
          </div>
          <p v-if="phase === 'error'" class="error-text">{{ errorMsg || '导出过程出现异常，请重试' }}</p>
        </div>

        <p v-if="phase === 'idle'" class="export-note">
          按时间线逐帧合成主轨画面、调色、转场、动画、文字、贴纸与音频混音，输出 1080×1920 竖版 MP4。参数已按山野 Vlog 场景固定，导出期间请勿关闭窗口。
        </p>
        <p v-else-if="phase === 'done'" class="export-note">已写入 {{ savedPath }}。可以直接发布到抖音、小红书与微视。</p>

        <footer class="modal-foot">
          <template v-if="phase === 'idle' || phase === 'error'">
            <button class="btn-secondary" @click="store.closeExport()">取消</button>
            <button class="btn-primary" @click="startExport">{{ phase === 'error' ? '重试' : '开始导出' }}</button>
          </template>
          <template v-else-if="busy">
            <button class="btn-secondary" disabled>取消</button>
            <button class="btn-primary" disabled>正在导出…</button>
          </template>
          <template v-else>
            <button class="btn-secondary" @click="reveal">打开所在文件夹</button>
            <button class="btn-primary" @click="store.closeExport()">完成</button>
          </template>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.28);
}
.export-modal {
  width: 400px;
  padding: 16px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-dialog);
  animation: dialogIn 0.16s var(--ease);
}
.modal-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
.modal-icon {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--accent-16);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.modal-head h3 {
  flex: 1;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-1);
}
.modal-close {
  margin-right: -4px;
}
.path-box {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  color: var(--text-2);
}
.path-box > svg {
  flex-shrink: 0;
}
.path-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.path-main {
  font-size: 12.5px;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.path-sub {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.spec-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin: 12px 0 0;
}
.spec {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.spec dt {
  font-size: 10.5px;
  color: var(--text-3);
  margin-bottom: 2px;
}
.spec dd {
  margin: 0;
  font-size: 12px;
  color: var(--text-1);
  white-space: nowrap;
}
.progress-block {
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.progress-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.progress-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-1);
}
.progress-block.done .progress-status {
  color: var(--accent-strong, var(--accent));
}
.progress-block.error .progress-status {
  color: var(--danger);
}
.progress-num {
  font-size: 12px;
  color: var(--text-2);
}
.progress-track {
  height: 6px;
  border-radius: 99px;
  background: var(--line);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  border-radius: 99px;
  background: var(--accent);
  transition: width 0.18s ease;
}
.progress-fill.error {
  background: #d9534f;
  transition: none;
}
.error-text {
  margin-top: 8px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--danger);
  word-break: break-word;
}
.spin {
  animation: spin 0.9s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.export-note {
  margin-top: 12px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-3);
  word-break: break-all;
}
.modal-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
.modal-foot .btn-primary,
.modal-foot .btn-secondary {
  min-width: 72px;
}
.modal-foot .btn-primary:disabled,
.modal-foot .btn-secondary:disabled,
.modal-close:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
  .progress-fill {
    transition: none;
  }
}
</style>

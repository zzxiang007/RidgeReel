<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Maximize2,
  Minimize2,
  Mountain,
  Pause,
  Play,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-vue-next'
import {
  FPS,
  clipAnimAt,
  clipCssFilter,
  clipTransformAt,
  fontCss,
  roundFrame,
  sourceTimeAt,
  type Clip
} from '@/domain'
import { clipAudio } from '@/ui/audio'
import { clipImage, clipVideo } from '@/ui/media'
import { stickerIcon } from '@/ui/stickerIcons'
import { useProjectStore } from '@/stores/project'
import ClipThumb from '@/components/ClipThumb.vue'
import RangeSlider from '@/components/RangeSlider.vue'

const store = useProjectStore()

const now = computed(() => store.currentTime)
const trackRank = computed(() => new Map(store.tracks.map((t, i) => [t.id, i])))
const rankOf = (id: string) => trackRank.value.get(id) ?? 99
const mainSorted = computed(() =>
  store.clips
    .filter((c) => c.track === 'V1' && (c.kind === 'video' || c.kind === 'photo'))
    .sort((a, b) => a.start - b.start)
)
const mainClip = computed<Clip | null>(
  () =>
    store.clips.find(
      (c) =>
        c.track === 'V1' &&
        (c.kind === 'video' || c.kind === 'photo') &&
        now.value >= c.start &&
        now.value < c.start + c.duration
    ) ?? null
)
const prevMainClip = computed<Clip | null>(() => {
  const cur = mainClip.value
  if (!cur) return null
  const list = mainSorted.value
  const idx = list.findIndex((c) => c.id === cur.id)
  return idx > 0 ? list[idx - 1] : null
})
const activeTexts = computed(() =>
  store.clips
    .filter(
      (c) =>
        c.kind === 'text' &&
        !store.trackHidden[c.track] &&
        now.value >= c.start &&
        now.value < c.start + c.duration
    )
    .sort((a, b) => rankOf(b.track) - rankOf(a.track) || a.start - b.start)
)
const titleTexts = computed(() => activeTexts.value.filter((t) => t.template === '片名'))
const otherTexts = computed(() => activeTexts.value.filter((t) => t.template !== '片名'))
const activeStickers = computed(() =>
  store.clips
    .filter(
      (c) =>
        c.kind === 'sticker' &&
        !store.trackHidden[c.track] &&
        now.value >= c.start &&
        now.value < c.start + c.duration
    )
    .sort((a, b) => rankOf(b.track) - rankOf(a.track) || a.start - b.start)
)
const activeOverlays = computed(() =>
  store.clips
    .filter(
      (c) =>
        (c.kind === 'video' || c.kind === 'photo') &&
        c.track !== 'V1' &&
        !store.trackHidden[c.track] &&
        now.value >= c.start &&
        now.value < c.start + c.duration
    )
    .sort((a, b) => rankOf(b.track) - rankOf(a.track) || a.start - b.start)
)
/** 画中画与贴纸同属叠加层：下轨先画、上轨在上，与导出器一致 */
const overlayZ = computed(() => {
  const items = [
    ...activeOverlays.value.map((c) => ({ id: c.id, track: c.track, start: c.start })),
    ...activeStickers.value.map((c) => ({ id: c.id, track: c.track, start: c.start }))
  ].sort((a, b) => rankOf(b.track) - rankOf(a.track) || a.start - b.start)
  return new Map(items.map((it, i) => [it.id, 10 + i]))
})
const audibleClips = computed(() =>
  store.clips.filter((c) => (c.kind === 'audio' || c.kind === 'sfx') && clipAudio(c))
)

const titleClass = computed(() => `tt-${store.currentTemplate?.titleClass ?? 'left'}`)
const mainImage = computed(() => (store.trackHidden.V1 ? '' : clipImage(mainClip.value)))
const mainVideo = computed(() => (store.trackHidden.V1 ? null : clipVideo(mainClip.value)))
const clipLocal = computed(() => {
  const c = mainClip.value
  return c ? Math.max(0, Math.min(now.value - c.start, c.duration)) : 0
})

/* ---------- 画面变换 / 调色 / 动画 ---------- */
const sceneStyle = computed(() => {
  const c = mainClip.value
  if (!c) return {}
  const tr = clipTransformAt(c, clipLocal.value)
  const an = clipAnimAt(c, clipLocal.value)
  const sx = (c.flipH ? -1 : 1) * (tr.scale / 100) * an.scale
  const sy = (c.flipV ? -1 : 1) * (tr.scale / 100) * an.scale
  return {
    filter: clipCssFilter(c),
    opacity: Math.max(0, Math.min(1, (tr.opacity / 100) * an.opacity)),
    transform: `translate(${tr.x + an.dx}%, ${tr.y + an.dy}%) rotate(${tr.rotate}deg) scale(${sx}, ${sy})`
  }
})

interface TransitionState {
  type: 'image' | 'black' | 'flash'
  opacity: number
  src?: string
  filter?: string
}

const transitionState = computed<TransitionState | null>(() => {
  const c = mainClip.value
  if (!c || !c.transition) return null
  const dur = Math.min(1, Math.max(0.1, c.transitionDur ?? 0.4))
  const local = clipLocal.value
  if (local >= dur) return null
  const p = Math.max(0, Math.min(1, local / dur))
  if (c.transition === 'dissolve') {
    const prev = prevMainClip.value
    if (!prev) return { type: 'black', opacity: 1 - p }
    return { type: 'image', opacity: 1 - p, src: clipImage(prev), filter: clipCssFilter(prev) }
  }
  return { type: c.transition === 'flash' ? 'flash' : 'black', opacity: 1 - p }
})

function textTransformStyle(c: Clip) {
  const local = Math.max(0, Math.min(now.value - c.start, c.duration))
  const tr = clipTransformAt(c, local)
  const an = clipAnimAt(c, local)
  const opacity = Math.max(0, Math.min(1, (tr.opacity / 100) * an.opacity))
  const tx = tr.x + an.dx
  const ty = tr.y + an.dy
  const sc = (tr.scale / 100) * an.scale
  const isLeftTitle = c.template === '片名' && titleClass.value === 'tt-left'
  const base = isLeftTitle ? '' : 'translateX(-50%) '
  // 1cqw = 1% 画布宽；画布 9:16，所以 y% 换算为 1.7778cqw
  return {
    opacity,
    transform: `${base}translate(${tx.toFixed(2)}cqw, ${(ty * 1.7778).toFixed(2)}cqw) rotate(${tr.rotate}deg) scale(${sc})`
  }
}

function textInnerStyle(c: Clip) {
  const style: Record<string, string> = {}
  if (c.font) style.fontFamily = fontCss(c.font) ?? ''
  if (c.fontSizePx) style.fontSize = `${((c.fontSizePx / 1080) * 100).toFixed(2)}cqw`
  if (c.align) style.textAlign = c.align
  return style
}

function textStrokeClass(c: Clip) {
  return { 'force-nostroke': c.stroke === false, 'force-stroke': c.stroke === true }
}

const stickerSlots = [
  { top: '17%', left: '68%' },
  { top: '62%', left: '15%' },
  { top: '28%', left: '12%' },
  { top: '70%', left: '68%' }
]

function stickerStyle(s: Clip, i: number) {
  const local = Math.max(0, Math.min(now.value - s.start, s.duration))
  const tr = clipTransformAt(s, local)
  const an = clipAnimAt(s, local)
  return {
    top: stickerSlots[i % stickerSlots.length].top,
    left: stickerSlots[i % stickerSlots.length].left,
    opacity: Math.max(0, Math.min(1, (tr.opacity / 100) * an.opacity)),
    transform: `translate(${tr.x + an.dx}%, ${tr.y + an.dy}%) rotate(${tr.rotate}deg) scale(${(tr.scale / 100) * an.scale})`
  }
}

/* ---------- 主轨视频播放 ---------- */
const videoEl = ref<HTMLVideoElement | null>(null)
const videoMuted = computed(() => store.previewMuted || store.previewVolume <= 0)

function applyVideoAudio(v: HTMLVideoElement): void {
  const c = mainClip.value
  v.muted = videoMuted.value || Boolean(c?.muted) || store.trackMuted.V1
  const base = Math.max(0, (c?.volume ?? 100) / 100)
  v.volume = Math.max(0, Math.min(1, base * (store.previewVolume / 100)))
  v.playbackRate = Math.max(0.25, Math.min(4, c?.speed ?? 1))
}

function syncVideo(): void {
  const v = videoEl.value
  const c = mainClip.value
  if (!v || !c) return
  applyVideoAudio(v)
  const speed = c.speed ?? 1
  const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
  let target = sourceTimeAt(c, clipLocal.value)
  if (dur > 0) target = Math.min(target, Math.max(0, dur - 0.02))
  if (store.playing && store.playDir > 0) {
    if (Math.abs(v.currentTime - target) > 0.4 * Math.max(1, speed)) {
      try {
        v.currentTime = target
      } catch {
        /* 元数据未就绪 */
      }
    }
    if (v.paused) void v.play().catch(() => {})
  } else {
    if (!v.paused) v.pause()
    if (Math.abs(v.currentTime - target) > 0.04) {
      try {
        v.currentTime = target
      } catch {
        /* 元数据未就绪 */
      }
    }
  }
}

function onVideoMeta(): void {
  syncVideo()
}

watch(() => store.currentTime, syncVideo)
watch(() => store.playing, syncVideo)
watch(() => mainClip.value?.id, () => nextTick(syncVideo), { flush: 'post' })
watch(
  [
    videoMuted,
    () => store.previewVolume,
    () => mainClip.value?.speed,
    () => mainClip.value?.volume,
    () => mainClip.value?.muted,
    () => mainClip.value?.sourceStart,
    () => store.trackMuted.V1
  ],
  syncVideo
)

/* ---------- 叠加图层：画中画视频 / 照片 ---------- */
const overlayVideoEls = new Map<string, HTMLVideoElement>()

function bindOverlayVideo(id: string, el: unknown): void {
  if (el instanceof HTMLVideoElement) {
    overlayVideoEls.set(id, el)
    nextTick(syncOverlayVideos)
  } else {
    overlayVideoEls.delete(id)
  }
}

function overlayStyle(c: Clip) {
  const local = Math.max(0, Math.min(now.value - c.start, c.duration))
  const tr = clipTransformAt(c, local)
  const an = clipAnimAt(c, local)
  const sx = (c.flipH ? -1 : 1) * (tr.scale / 100) * an.scale
  const sy = (c.flipV ? -1 : 1) * (tr.scale / 100) * an.scale
  return {
    filter: clipCssFilter(c),
    opacity: Math.max(0, Math.min(1, (tr.opacity / 100) * an.opacity)),
    transform: `translate(${tr.x + an.dx}%, ${tr.y + an.dy}%) rotate(${tr.rotate}deg) scale(${sx}, ${sy})`
  }
}

function syncOverlayVideos(): void {
  for (const c of activeOverlays.value) {
    if (c.kind !== 'video') continue
    const v = overlayVideoEls.get(c.id)
    if (!v) continue
    const local = Math.max(0, Math.min(now.value - c.start, c.duration))
    const off = store.previewMuted || store.previewVolume <= 0 || store.trackMuted[c.track] || Boolean(c.muted)
    v.muted = off
    v.volume = Math.max(0, Math.min(1, ((c.volume ?? 100) / 100) * (store.previewVolume / 100)))
    const speed = c.speed ?? 1
    v.playbackRate = Math.max(0.25, Math.min(4, speed))
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0
    let target = sourceTimeAt(c, local)
    if (dur > 0) target = Math.min(target, Math.max(0, dur - 0.02))
    if (store.playing && store.playDir > 0) {
      if (Math.abs(v.currentTime - target) > 0.4 * Math.max(1, speed)) {
        try {
          v.currentTime = target
        } catch {
          /* 元数据未就绪 */
        }
      }
      if (v.paused) void v.play().catch(() => {})
    } else {
      if (!v.paused) v.pause()
      if (Math.abs(v.currentTime - target) > 0.04) {
        try {
          v.currentTime = target
        } catch {
          /* 元数据未就绪 */
        }
      }
    }
  }
}

watch(() => store.currentTime, syncOverlayVideos)
watch(() => store.playing, syncOverlayVideos)
watch(() => activeOverlays.value.map((c) => c.id).join(','), () => nextTick(syncOverlayVideos), { flush: 'post' })
watch(
  () => JSON.stringify(store.trackMuted) + JSON.stringify(store.trackHidden) + store.previewMuted + store.previewVolume,
  syncOverlayVideos
)

/* ---------- 音乐 / 音效 / 旁白播放 ---------- */
const audioEls = new Map<string, HTMLAudioElement>()

function bindAudio(id: string, el: unknown): void {
  if (el instanceof HTMLAudioElement) {
    audioEls.set(id, el)
    nextTick(syncAudio)
  } else {
    audioEls.delete(id)
  }
}

function syncAudio(): void {
  const t = store.currentTime
  const active = new Set<string>()
  for (const c of audibleClips.value) {
    const el = audioEls.get(c.id)
    const src = clipAudio(c)
    if (!el || !src) continue
    if (el.src !== src && !el.src.endsWith(src)) {
      try {
        el.src = src
      } catch {
        /* ignore */
      }
    }
    const local = t - c.start
    const inRange = local >= 0 && local < c.duration
    const off = store.trackHidden[c.track] || store.trackMuted[c.track] || c.muted || store.previewMuted || store.previewVolume <= 0
    if (!inRange || off) {
      if (!el.paused) el.pause()
      continue
    }
    active.add(c.id)
    const speed = c.speed ?? 1
    const dur = Number.isFinite(el.duration) && el.duration > 0.05 ? el.duration : 0
    let target = Math.max(0, sourceTimeAt(c, local))
    if (dur > 0 && target >= dur - 0.02) {
      if (c.track === 'A1') target = target % dur
      else {
        if (!el.paused) el.pause()
        continue
      }
    }
    const base = Math.max(0, (c.volume ?? 100) / 100)
    let gain = base * (store.previewVolume / 100)
    const fi = c.fadeIn ?? 0
    const fo = c.fadeOut ?? 0
    if (fi > 0) gain *= Math.min(1, local / fi)
    if (fo > 0) gain *= Math.min(1, Math.max(0, c.duration - local) / fo)
    el.volume = Math.max(0, Math.min(1, gain))
    if (store.playing && store.playDir > 0) {
      if (dur > 0 && Math.abs(el.currentTime - target) > 0.35) {
        try {
          el.currentTime = target
        } catch {
          /* ignore */
        }
      }
      if (el.paused) void el.play().catch(() => {})
    } else {
      if (!el.paused) el.pause()
      if (dur > 0 && Math.abs(el.currentTime - target) > 0.04) {
        try {
          el.currentTime = target
        } catch {
          /* ignore */
        }
      }
    }
  }
  for (const [id, el] of audioEls) {
    if (!active.has(id) && !el.paused) el.pause()
  }
}

watch(() => store.currentTime, syncAudio)
watch(() => store.playing, syncAudio)
watch(
  () => JSON.stringify(store.trackMuted) + JSON.stringify(store.trackHidden) + store.previewMuted + store.previewVolume,
  syncAudio
)
watch(audibleClips, () => nextTick(syncAudio))

onBeforeUnmount(() => {
  for (const el of audioEls.values()) el.pause()
  cancelSelBox()
  frameRo?.disconnect()
})

/* ---------- 选择框：画面直接拖动 / 缩放 / 旋转 ---------- */
const frameEl = ref<HTMLElement | null>(null)
const playerEl = ref<HTMLElement | null>(null)
const selBoxEl = ref<HTMLElement | null>(null)
const selRect = ref<{ cx: number; cy: number; width: number; height: number; rotate: number } | null>(null)

const selectedVisible = computed(() => {
  const c = store.selectedClip
  if (!c || store.trackHidden[c.track]) return false
  if (now.value < c.start || now.value >= c.start + c.duration) return false
  return c.kind === 'video' || c.kind === 'photo' || c.kind === 'text' || c.kind === 'sticker'
})

const selectedVisual = computed<Clip | null>(() => {
  if (store.playing || !selectedVisible.value) return null
  return store.selectedClip
})

let selRaf = 0
function cancelSelBox(): void {
  cancelAnimationFrame(selRaf)
  selRaf = 0
}
function scheduleSelBox(): void {
  cancelAnimationFrame(selRaf)
  selRaf = requestAnimationFrame(updateSelBox)
}
function updateSelBox(): void {
  selRaf = 0
  const c = selectedVisual.value
  const frame = frameEl.value
  if (!c || !frame) {
    selRect.value = null
    return
  }
  const el = frame.querySelector<HTMLElement>(`[data-clip-id="${c.id}"]`)
  if (!el) {
    selRect.value = null
    return
  }
  const fr = frame.getBoundingClientRect()
  const r = el.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) {
    selRect.value = null
    return
  }
  const pr = playerEl.value?.getBoundingClientRect() ?? fr
  const scale = Math.max(1, c.scale ?? 100) / 100
  const fullFrame = c.kind === 'video' || c.kind === 'photo'
  const bw = fullFrame ? fr.width : Math.max(1, el.offsetWidth || r.width / scale)
  const bh = fullFrame ? fr.height : Math.max(1, el.offsetHeight || r.height / scale)
  selRect.value = {
    cx: r.left + r.width / 2 - pr.left,
    cy: r.top + r.height / 2 - pr.top,
    width: Math.max(2, bw * scale),
    height: Math.max(2, bh * scale),
    rotate: c.rotate ?? 0
  }
}

watch(
  () => {
    const c = store.selectedClip
    if (!c) return ''
    return [
      c.id,
      c.track,
      c.kind,
      c.scale ?? 100,
      c.x ?? 0,
      c.y ?? 0,
      c.rotate ?? 0,
      c.flipH ? 1 : 0,
      c.flipV ? 1 : 0,
      c.start,
      c.duration,
      c.text ?? '',
      c.font ?? '',
      c.fontSizePx ?? 0,
      c.align ?? '',
      c.template ?? '',
      c.icon ?? '',
      store.currentTime,
      store.selectedId,
      store.playing ? 1 : 0,
      store.fit,
      store.trackHidden[c.track] ? 1 : 0
    ].join('|')
  },
  () => nextTick(scheduleSelBox),
  { flush: 'post' }
)

interface GizmoDrag {
  mode: 'move' | 'scale' | 'rotate'
  clipId: string
  pointerId: number
  startX: number
  startY: number
  origX: number
  origY: number
  origScale: number
  origRotate: number
  frameW: number
  frameH: number
  cx: number
  cy: number
  unitW: number
  unitH: number
  startDist: number
  startAngle: number
  moved: boolean
}
const gizmo = ref<GizmoDrag | null>(null)

function startGizmo(e: PointerEvent, mode: GizmoDrag['mode']): void {
  if (e.button !== 0) return
  const c = selectedVisual.value
  const frame = frameEl.value
  const box = selBoxEl.value
  if (!c || !frame || !box) return
  if (store.trackLocked[c.track]) {
    store.showToast('轨道已锁定，先解锁再调整画面')
    return
  }
  const fr = frame.getBoundingClientRect()
  const br = box.getBoundingClientRect()
  const cx = br.left + br.width / 2
  const cy = br.top + br.height / 2
  const el = frame.querySelector<HTMLElement>(`[data-clip-id="${c.id}"]`)
  const stickerW = c.kind === 'sticker' ? Math.max(1, el?.offsetWidth || fr.width * 0.175) : 0
  gizmo.value = {
    mode,
    clipId: c.id,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    origX: c.x ?? 0,
    origY: c.y ?? 0,
    origScale: c.scale ?? 100,
    origRotate: c.rotate ?? 0,
    frameW: Math.max(1, fr.width),
    frameH: Math.max(1, fr.height),
    cx,
    cy,
    unitW: stickerW || Math.max(1, fr.width),
    unitH: stickerW || Math.max(1, fr.height),
    startDist: Math.max(1, Math.hypot(e.clientX - cx, e.clientY - cy)),
    startAngle: Math.atan2(e.clientY - cy, e.clientX - cx),
    moved: false
  }
  try {
    box.setPointerCapture(e.pointerId)
  } catch {
    /* ignore */
  }
  e.preventDefault()
  e.stopPropagation()
}

function onSelDblClick(e: MouseEvent): void {
  const c = selectedVisual.value
  if (c?.kind !== 'text' || store.trackLocked[c.track]) return
  e.stopPropagation()
  store.focusTextEdit(c.id)
}

function moveGizmo(e: PointerEvent): void {
  const d = gizmo.value
  if (!d || e.pointerId !== d.pointerId) return
  const c = store.clips.find((x) => x.id === d.clipId)
  if (!c) return
  const dx = e.clientX - d.startX
  const dy = e.clientY - d.startY
  if (!d.moved) {
    if (Math.hypot(dx, dy) < 2) return
    d.moved = true
    store.beginClipDrag()
  }
  if (d.mode === 'move') {
    let nx = d.origX + (dx / d.unitW) * 100
    let ny = d.origY + (dy / d.unitH) * 100
    if (Math.abs(nx) < 0.8) nx = 0
    if (Math.abs(ny) < 0.8) ny = 0
    c.x = Math.round(nx * 10) / 10
    c.y = Math.round(ny * 10) / 10
  } else if (d.mode === 'scale') {
    const dist = Math.max(1, Math.hypot(e.clientX - d.cx, e.clientY - d.cy))
    c.scale = Math.round(Math.max(10, Math.min(500, d.origScale * (dist / d.startDist))))
  } else {
    const ang = Math.atan2(e.clientY - d.cy, e.clientX - d.cx)
    let deg = d.origRotate + ((ang - d.startAngle) * 180) / Math.PI
    if (e.shiftKey) deg = Math.round(deg / 15) * 15
    else {
      const norm = ((deg % 360) + 360) % 360
      const near = Math.round(norm / 90) * 90
      if (Math.abs(norm - near) < 2.5) deg = Math.round(deg - (norm - near))
    }
    c.rotate = Math.round(deg * 10) / 10
  }
  scheduleSelBox()
}

function endGizmo(e: PointerEvent): void {
  const d = gizmo.value
  if (!d || e.pointerId !== d.pointerId) return
  try {
    selBoxEl.value?.releasePointerCapture(e.pointerId)
  } catch {
    /* ignore */
  }
  gizmo.value = null
}

let frameRo: ResizeObserver | null = null
onMounted(() => {
  if (frameEl.value) {
    frameRo = new ResizeObserver(() => scheduleSelBox())
    frameRo.observe(frameEl.value)
  }
})

const volOpen = ref(false)
const volIcon = computed(() => {
  if (store.previewMuted || store.previewVolume <= 0) return VolumeX
  return store.previewVolume < 50 ? Volume1 : Volume2
})

function toggleFit(): void {
  store.setFit(store.fit === 'fit' ? 'fill' : 'fit')
}

const viewerBg = computed(() => {
  if (store.bgMode === 'blur') return mainImage.value
  return ''
})

/* ---------- 播放进度条 ---------- */
const scrubEl = ref<HTMLDivElement | null>(null)
const scrubbing = ref(false)
const progressPct = computed(() => (store.duration > 0 ? Math.max(0, Math.min(100, (store.currentTime / store.duration) * 100)) : 0))

function seekFromPointer(e: PointerEvent): void {
  const el = scrubEl.value
  if (!el || store.duration <= 0) return
  const r = el.getBoundingClientRect()
  const p = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)))
  store.seek(roundFrame(p * store.duration))
}
function startScrub(e: PointerEvent): void {
  scrubbing.value = true
  try {
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  } catch {
    /* ignore */
  }
  seekFromPointer(e)
}
function moveScrub(e: PointerEvent): void {
  if (scrubbing.value) seekFromPointer(e)
}
function endScrub(e: PointerEvent): void {
  if (!scrubbing.value) return
  scrubbing.value = false
  try {
    ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  } catch {
    /* ignore */
  }
}
</script>

<template>
  <section ref="playerEl" class="player" :class="{ fullscreen: store.previewFull }" aria-label="预览">
    <header class="player-head">
      <span class="ph-title">播放器</span>
      <span class="ph-spacer" />
      <span class="ph-format num">9:16 · 1080×1920 · 30fps</span>
    </header>

    <button v-if="store.previewFull" class="exit-full" title="退出全屏 (Esc / F)" @click="store.togglePreviewFull()">
      <Minimize2 :size="14" :stroke-width="1.8" />退出全屏
    </button>

    <div class="stage">
      <template v-if="!store.isEmpty">
        <div
          ref="frameEl"
          class="viewer-frame"
          :class="[`bg-${store.bgMode}`, { contain: store.fit === 'fit' }]"
          @pointerdown.self="store.selectClip(null)"
        >
          <div
            v-if="store.bgMode === 'blur' && viewerBg"
            class="scene-bg"
            :style="{ backgroundImage: `url(${viewerBg})` }"
            aria-hidden="true"
          />
          <div
            class="scene"
            :style="sceneStyle"
            :data-clip-id="mainClip?.id"
            @pointerdown.stop="mainClip && store.selectClip(mainClip.id)"
          >
            <ClipThumb :src="mainImage" portrait :contain="store.fit === 'fit'" />
            <video
              v-if="mainVideo"
              :key="mainClip?.id"
              ref="videoEl"
              class="scene-video"
              :class="{ contain: store.fit === 'fit' }"
              :src="mainVideo"
              playsinline
              preload="auto"
              @loadedmetadata="onVideoMeta"
            />
          </div>

          <template v-if="transitionState">
            <div
              v-if="transitionState.type === 'image'"
              class="trans-layer"
              :style="{ opacity: transitionState.opacity }"
              aria-hidden="true"
            >
              <ClipThumb :src="transitionState.src" portrait :contain="store.fit === 'fit'" :style="{ filter: transitionState.filter }" />
            </div>
            <div
              v-else
              class="trans-layer"
              :style="{ opacity: transitionState.opacity, background: transitionState.type === 'flash' ? '#ffffff' : '#000000' }"
              aria-hidden="true"
            />
          </template>

          <div
            v-for="o in activeOverlays"
            :key="o.id"
            class="ov-layer"
            :style="[overlayStyle(o), { zIndex: overlayZ.get(o.id) ?? 10 }]"
            :data-clip-id="o.id"
            @pointerdown.stop="store.selectClip(o.id)"
          >
            <ClipThumb v-if="o.kind === 'photo'" :src="clipImage(o)" portrait :contain="store.fit === 'fit'" />
            <video
              v-else
              :ref="(el) => bindOverlayVideo(o.id, el)"
              class="scene-video"
              :class="{ contain: store.fit === 'fit' }"
              :src="clipVideo(o) ?? undefined"
              playsinline
              preload="auto"
              @loadedmetadata="syncOverlayVideos"
            />
          </div>

          <div v-for="t in titleTexts" :key="t.id" class="text-layer">
            <div
              class="t-title"
              :class="[titleClass, textStrokeClass(t)]"
              :data-clip-id="t.id"
              :style="[textInnerStyle(t), textTransformStyle(t)]"
              @pointerdown.stop="store.selectClip(t.id)"
              @dblclick.stop="store.focusTextEdit(t.id)"
            >
              {{ t.text }}
            </div>
          </div>
          <div v-for="t in otherTexts" :key="t.id" class="text-layer">
            <div
              class="t-sub"
              :class="[`sub-${t.template}`, textStrokeClass(t)]"
              :data-clip-id="t.id"
              :style="[textInnerStyle(t), textTransformStyle(t)]"
              @pointerdown.stop="store.selectClip(t.id)"
              @dblclick.stop="store.focusTextEdit(t.id)"
            >
              {{ t.text }}
            </div>
          </div>

          <div
            v-for="(s, i) in activeStickers"
            :key="s.id"
            class="sticker"
            :data-clip-id="s.id"
            :style="[stickerStyle(s, i), { zIndex: overlayZ.get(s.id) ?? 10 }]"
            @pointerdown.stop="store.selectClip(s.id)"
          >
            <component :is="stickerIcon(s.icon)" :size="46" :stroke-width="1.5" />
          </div>
        </div>

        <div
          v-if="selRect && selectedVisual"
          ref="selBoxEl"
          class="sel-box"
          :class="`sel-${selectedVisual.kind}`"
          :style="{
            left: selRect.cx - selRect.width / 2 + 'px',
            top: selRect.cy - selRect.height / 2 + 'px',
            width: selRect.width + 'px',
            height: selRect.height + 'px',
            transform: `rotate(${selRect.rotate}deg)`
          }"
          aria-hidden="true"
          @pointerdown="startGizmo($event, 'move')"
          @pointermove="moveGizmo"
          @pointerup="endGizmo"
          @pointercancel="endGizmo"
          @dblclick.stop="onSelDblClick"
        >
          <span class="h h-tl" @pointerdown="startGizmo($event, 'scale')" />
          <span class="h h-tr" @pointerdown="startGizmo($event, 'scale')" />
          <span class="h h-bl" @pointerdown="startGizmo($event, 'scale')" />
          <span class="h h-br" @pointerdown="startGizmo($event, 'scale')" />
          <span class="rot" @pointerdown="startGizmo($event, 'rotate')" />
        </div>
      </template>

      <div v-else class="empty-drop">
        <Mountain :size="40" :stroke-width="1.4" />
        <h1>把这次爬山的素材拖进来</h1>
        <p>视频、照片、音乐都可以</p>
        <button class="btn-primary" @click="store.importDemo()">载入内置素材</button>
        <span class="hint">也可以到左侧「素材」导入本地文件，默认模板：清晨出发</span>
      </div>
    </div>

    <footer v-if="!store.isEmpty" class="player-foot">
      <div
        ref="scrubEl"
        class="pf-progress"
        :class="{ dragging: scrubbing }"
        role="slider"
        aria-label="播放进度"
        :aria-valuemin="0"
        :aria-valuemax="Math.round(store.duration * 100) / 100"
        :aria-valuenow="Math.round(store.currentTime * 100) / 100"
        @pointerdown="startScrub"
        @pointermove="moveScrub"
        @pointerup="endScrub"
        @pointercancel="endScrub"
      >
        <span class="pf-progress-fill" :style="{ width: progressPct + '%' }" />
        <span class="pf-progress-knob" :style="{ left: progressPct + '%' }" />
      </div>
      <div class="pf-left">
        <span class="tc-now num">{{ store.timecode }}</span>
        <span class="tc-sep">/</span>
        <span class="tc-total num">{{ store.durationCode }}</span>
      </div>

      <div class="pf-center">
        <button class="foot-btn" title="回到开头 (Home)" @click="store.seek(0)">
          <ChevronFirst :size="17" :stroke-width="1.9" />
        </button>
        <button class="foot-btn" title="上一帧 (←)" @click="store.seek(store.currentTime - 1 / FPS)">
          <ChevronLeft :size="17" :stroke-width="1.9" />
        </button>
        <button class="play-btn" :title="store.playing ? '暂停 (空格)' : '播放 (空格)'" @click="store.togglePlay()">
          <Pause v-if="store.playing" :size="14" fill="#ffffff" :stroke-width="2" />
          <Play v-else :size="14" fill="#ffffff" :stroke-width="2" style="margin-left: 2px" />
        </button>
        <button class="foot-btn" title="下一帧 (→)" @click="store.seek(store.currentTime + 1 / FPS)">
          <ChevronRight :size="17" :stroke-width="1.9" />
        </button>
        <button class="foot-btn" title="跳到结尾 (End)" @click="store.seek(store.duration)">
          <ChevronLast :size="17" :stroke-width="1.9" />
        </button>
      </div>

      <div class="pf-right">
        <button
          class="foot-btn"
          :class="{ on: store.fit === 'fit' }"
          :title="store.fit === 'fit' ? '画布适配：适应（点击切回填充）' : '画布适配：填充（点击切换为适应）'"
          @click="toggleFit"
        >
          <Maximize2 :size="15" :stroke-width="1.8" />
        </button>
        <button class="foot-btn" title="全屏预览 (F)" @click="store.togglePreviewFull()">
          <Maximize :size="15" :stroke-width="1.8" />
        </button>
        <button
          class="foot-btn"
          :class="{ on: volOpen }"
          :title="store.previewMuted ? '已静音，点击调节音量' : `预览音量 ${store.previewVolume}%`"
          @click="volOpen = !volOpen"
        >
          <component :is="volIcon" :size="15" :stroke-width="1.8" />
        </button>
        <template v-if="volOpen">
          <div class="vol-backdrop" @pointerdown="volOpen = false" />
          <div class="vol-pop" @pointerdown.stop>
            <button
              class="vol-mute"
              :title="store.previewMuted ? '取消静音' : '静音'"
              @click="store.togglePreviewMute()"
            >
              <component :is="volIcon" :size="14" :stroke-width="1.8" />
            </button>
            <RangeSlider v-model="store.previewVolume" :min="0" :max="100" style="flex: 1" />
            <span class="vol-num num">{{ store.previewVolume }}%</span>
          </div>
        </template>
      </div>
    </footer>

    <div v-for="c in audibleClips" :key="c.id" class="audio-host" aria-hidden="true">
      <audio :ref="(el) => bindAudio(c.id, el)" :src="clipAudio(c) ?? undefined" preload="auto" />
    </div>
  </section>
</template>

<style scoped>
.player {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  position: relative;
}
.player.fullscreen {
  position: fixed;
  inset: 0;
  z-index: 80;
  max-width: none;
  min-width: 0;
  background: #111113;
}
.player.fullscreen .player-head {
  display: none;
}
.player.fullscreen .stage {
  background: #111113;
  padding: 22px 24px;
}
.player.fullscreen .viewer-frame {
  max-height: 100%;
}
.player.fullscreen .player-foot {
  background: #1b1b1e;
  border-top-color: rgba(255, 255, 255, 0.08);
}
.player.fullscreen .tc-now {
  color: #fff;
}
.player.fullscreen .tc-sep,
.player.fullscreen .tc-total {
  color: rgba(255, 255, 255, 0.5);
}
.player.fullscreen .foot-btn {
  color: rgba(255, 255, 255, 0.72);
}
.player.fullscreen .foot-btn:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
.player.fullscreen .foot-btn.on {
  background: rgba(0, 122, 255, 0.3);
  color: #8ec5ff;
}
.exit-full {
  position: absolute;
  top: 14px;
  right: 16px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  color: #fff;
  font-size: 12px;
  backdrop-filter: blur(8px);
  transition: background 0.15s;
}
.exit-full:hover {
  background: rgba(255, 255, 255, 0.24);
}
.player-head {
  flex: none;
  height: 44px;
  display: flex;
  align-items: center;
  padding: 0 16px;
  border-bottom: 1px solid var(--line-soft);
  background: var(--bg-panel);
}
.ph-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--text-2);
}
.ph-spacer {
  flex: 1;
}
.ph-format {
  font-size: 11px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  background: var(--bg-stage);
  overflow: hidden;
}
.viewer-frame {
  position: relative;
  height: 100%;
  aspect-ratio: 9 / 16;
  border-radius: var(--radius-viewer);
  overflow: hidden;
  background: var(--clip-video-bg);
  box-shadow: var(--viewer-shadow);
  flex: none;
  container-type: inline-size;
}
.viewer-frame.bg-solid {
  background: #d9dae0;
}
.viewer-frame.bg-black {
  background: #0c0c0e;
}
.scene-bg {
  position: absolute;
  inset: -8%;
  background-size: cover;
  background-position: center 42%;
  filter: blur(26px) brightness(0.86);
  z-index: 0;
}
.scene {
  position: absolute;
  inset: 0;
  transform-origin: center;
  transition: filter 0.2s var(--ease);
  z-index: 1;
  cursor: pointer;
}
.scene-video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
}
.scene-video.contain {
  object-fit: contain;
}
.trans-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  overflow: hidden;
}
.ov-layer {
  position: absolute;
  inset: 0;
  z-index: 10;
  transform-origin: center;
  pointer-events: none;
  overflow: hidden;
}
.ov-layer :deep(.clip-thumb),
.ov-layer .scene-video {
  pointer-events: auto;
  cursor: pointer;
}
.ov-layer :deep(.clip-thumb) {
  width: 100%;
  height: 100%;
}
.text-layer {
  position: absolute;
  inset: 0;
  z-index: 100;
  transform-origin: center;
  pointer-events: none;
}
.t-title {
  position: absolute;
  pointer-events: auto;
  cursor: pointer;
  left: 50%;
  top: 12%;
  width: max-content;
  max-width: 84cqw;
  transform-origin: center;
  text-align: center;
  color: #fff;
  font-weight: 700;
  font-size: 9cqw;
  line-height: 1.25;
  text-shadow:
    -1px -1px 0 rgba(0, 0, 0, 0.5),
    1px -1px 0 rgba(0, 0, 0, 0.5),
    -1px 1px 0 rgba(0, 0, 0, 0.5),
    1px 1px 0 rgba(0, 0, 0, 0.5),
    0 2px 10px rgba(0, 0, 0, 0.45);
}
.tt-left {
  text-align: left;
  left: 7%;
  max-width: 86cqw;
}
.tt-serif {
  font-family: "Songti SC", "SimSun", serif;
  font-size: 10.2cqw;
  font-weight: 700;
  top: 13%;
}
.tt-thin {
  font-weight: 300;
  letter-spacing: 0.08em;
  font-size: 8.7cqw;
}
.tt-box {
  left: 50%;
  white-space: nowrap;
  background: #fff;
  color: #111;
  font-size: 7.6cqw;
  font-weight: 700;
  padding: 3px 10px 4px;
  border-radius: 4px;
  text-shadow: none;
  top: 9%;
}
.tt-bold {
  font-size: 11.4cqw;
  font-weight: 800;
  letter-spacing: 0.01em;
  text-shadow:
    -2px -2px 0 #000,
    2px -2px 0 #000,
    -2px 2px 0 #000,
    2px 2px 0 #000,
    0 3px 12px rgba(0, 0, 0, 0.5);
}
.t-sub {
  position: absolute;
  pointer-events: auto;
  cursor: pointer;
  left: 50%;
  bottom: 11%;
  width: max-content;
  max-width: 88cqw;
  transform-origin: center;
  text-align: center;
  color: #fff;
  font-size: 5.7cqw;
  font-weight: 600;
  line-height: 1.4;
  text-shadow:
    -1px -1px 0 rgba(0, 0, 0, 0.6),
    1px -1px 0 rgba(0, 0, 0, 0.6),
    -1px 1px 0 rgba(0, 0, 0, 0.6),
    1px 1px 0 rgba(0, 0, 0, 0.6),
    0 2px 8px rgba(0, 0, 0, 0.45);
}
.force-nostroke {
  text-shadow: none !important;
}
.force-stroke.t-sub {
  text-shadow:
    -1px -1px 0 rgba(0, 0, 0, 0.6),
    1px -1px 0 rgba(0, 0, 0, 0.6),
    -1px 1px 0 rgba(0, 0, 0, 0.6),
    1px 1px 0 rgba(0, 0, 0, 0.6),
    0 2px 8px rgba(0, 0, 0, 0.45) !important;
}
.force-stroke.t-title {
  text-shadow:
    -1px -1px 0 rgba(0, 0, 0, 0.55),
    1px -1px 0 rgba(0, 0, 0, 0.55),
    -1px 1px 0 rgba(0, 0, 0, 0.55),
    1px 1px 0 rgba(0, 0, 0, 0.55),
    0 2px 10px rgba(0, 0, 0, 0.45) !important;
}
.t-sub.sub-手写 {
  font-family: "Kaiti SC", "KaiTi", "STKaiti", serif;
  font-size: 7.2cqw;
  font-weight: 500;
}
.t-sub.sub-徒步数据条 {
  width: 56cqw;
  max-width: none;
  font-size: 4.9cqw;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.03em;
  text-shadow: none;
}
.t-sub.sub-徒步数据条::before {
  content: "";
  position: absolute;
  inset: -4px 22%;
  z-index: -1;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.45);
}
.t-sub.sub-片尾 {
  font-family: "Songti SC", "SimSun", serif;
  font-size: 6.8cqw;
  bottom: 14%;
}
.sticker {
  position: absolute;
  z-index: 11;
  width: 17.5cqw;
  height: 17.5cqw;
  transform-origin: center;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #f4ecd8;
  opacity: 0.95;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.5));
  pointer-events: auto;
  cursor: pointer;
}
.sticker :deep(svg) {
  width: 100%;
  height: 100%;
}
.sel-box {
  position: absolute;
  border: 1.5px solid var(--accent);
  border-radius: 2px;
  transform-origin: center;
  pointer-events: auto;
  cursor: move;
  touch-action: none;
  z-index: 500;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.55);
}
.sel-box .h {
  position: absolute;
  width: 9px;
  height: 9px;
  background: #fff;
  border: 1.5px solid var(--accent);
  border-radius: 2px;
  pointer-events: auto;
}
/* 手柄挂在选框外侧：选框作为播放器浮层，不再被预览画布裁切 */
.h-tl {
  left: -6px;
  top: -6px;
  cursor: nwse-resize;
}
.h-tr {
  right: -6px;
  top: -6px;
  cursor: nesw-resize;
}
.h-bl {
  left: -6px;
  bottom: -6px;
  cursor: nesw-resize;
}
.h-br {
  right: -6px;
  bottom: -6px;
  cursor: nwse-resize;
}
.sel-box .rot {
  position: absolute;
  left: 50%;
  top: -21px;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  border-radius: 50%;
  background: #fff;
  border: 1.5px solid var(--accent);
  pointer-events: auto;
  cursor: grab;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
}
.sel-box .rot::after {
  content: "";
  position: absolute;
  inset: 2.5px;
  border: 1.5px solid var(--accent);
  border-left-color: transparent;
  border-radius: 50%;
}
.sel-box .rot:active {
  cursor: grabbing;
}
.empty-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  max-width: 420px;
  padding: 36px 40px;
  border: 1px dashed rgba(0, 0, 0, 0.14);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--text-3);
}
.empty-drop h1 {
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.2px;
  color: var(--text-1);
  margin-top: 4px;
}
.empty-drop p {
  font-size: 13px;
  color: var(--text-2);
}
.empty-drop .btn-primary {
  margin-top: 8px;
}
.empty-drop .hint {
  font-size: 12px;
  color: var(--text-3);
  margin-top: 2px;
}
.player-foot {
  position: relative;
  flex: none;
  height: 44px;
  display: flex;
  align-items: center;
  padding: 0 14px;
  border-top: 1px solid var(--line-soft);
  background: var(--bg-panel);
}
.pf-progress {
  position: absolute;
  left: 0;
  right: 0;
  top: -7px;
  height: 14px;
  z-index: 6;
  cursor: pointer;
  touch-action: none;
}
.pf-progress::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 2px;
  transform: translateY(-50%);
  background: rgba(0, 0, 0, 0.1);
  transition: height 0.12s var(--ease);
}
.pf-progress-fill {
  position: absolute;
  left: 0;
  top: 50%;
  height: 2px;
  transform: translateY(-50%);
  background: var(--accent);
  transition: height 0.12s var(--ease);
}
.pf-progress-knob {
  position: absolute;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28), 0 0 0 2px #fff;
  transform: translate(-50%, -50%) scale(0);
  transition: transform 0.12s var(--ease);
}
.pf-progress:hover::before,
.pf-progress:hover .pf-progress-fill,
.pf-progress.dragging::before,
.pf-progress.dragging .pf-progress-fill {
  height: 4px;
}
.pf-progress:hover .pf-progress-knob,
.pf-progress.dragging .pf-progress-knob {
  transform: translate(-50%, -50%) scale(1);
}
.player.fullscreen .pf-progress::before {
  background: rgba(255, 255, 255, 0.18);
}
.player.fullscreen .pf-progress-fill {
  background: #6db2ff;
}
.player.fullscreen .pf-progress-knob {
  background: #6db2ff;
}
.pf-left {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.tc-now {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-1);
}
.tc-sep {
  font-size: 11px;
  color: var(--text-3);
}
.tc-total {
  font-size: 12px;
  color: var(--text-3);
}
.pf-center {
  display: flex;
  align-items: center;
  gap: 2px;
}
.pf-right {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  position: relative;
}
.foot-btn {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-2);
  transition:
    background 0.15s,
    color 0.15s;
}
.foot-btn:hover {
  background: var(--hover);
  color: var(--text-1);
}
.foot-btn.on {
  background: var(--accent-16);
  color: var(--accent);
}
.vol-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
}
.vol-pop {
  position: absolute;
  right: 0;
  bottom: 34px;
  z-index: 41;
  width: 168px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border-radius: 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-pop);
  animation: popIn 0.14s var(--ease);
}
.vol-mute {
  width: 24px;
  height: 24px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-2);
}
.vol-mute:hover {
  background: var(--hover);
  color: var(--text-1);
}
.vol-num {
  width: 32px;
  flex: none;
  text-align: right;
  font-size: 11px;
  color: var(--text-2);
}
.play-btn {
  width: 30px;
  height: 30px;
  margin: 0 6px;
  border-radius: 50%;
  background: var(--playhead);
  color: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition:
    transform 0.1s var(--ease),
    background-color 0.12s ease;
}
.play-btn:hover {
  background: #34343a;
}
.play-btn:active {
  transform: scale(0.95);
}
.audio-host {
  display: none;
}
</style>

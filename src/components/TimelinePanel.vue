<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Blend,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  LockOpen,
  Magnet,
  Maximize,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  Slice,
  Trash2,
  Undo2,
  Video,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-vue-next'
import {
  FPS,
  clipCssFilter,
  clipKindLabel,
  formatTimecode,
  hasMediaSource,
  roundFrame,
  transitionName,
  type Clip,
  type Keyframe,
  type KeyProp,
  type TrackDef,
  type TrackId
} from '@/domain'
import { stickerIcon } from '@/ui/stickerIcons'
import { clipImage } from '@/ui/media'
import { useProjectStore } from '@/stores/project'
import ClipThumb from '@/components/ClipThumb.vue'
import RangeSlider from '@/components/RangeSlider.vue'

const store = useProjectStore()

const scrollEl = ref<HTMLElement | null>(null)
const headsBodyEl = ref<HTMLElement | null>(null)
const viewportW = ref(0)
const snapLine = ref<number | null>(null)

const RULER_H = 26
const LANE_H = 44
const lanesHeight = computed(() => RULER_H + store.tracks.length * LANE_H)

function onTimelineScroll(): void {
  if (headsBodyEl.value && scrollEl.value) headsBodyEl.value.style.transform = `translateY(${-scrollEl.value.scrollTop}px)`
}

interface MoveMember {
  clip: Clip
  origTrack: TrackId
  origStart: number
  dur: number
  origEnd: number
}
interface DragState {
  mode: 'move' | 'trim-l' | 'trim-r'
  clip: Clip
  members: MoveMember[]
  pointerId: number
  startX: number
  startY: number
  /** 按下时指针指向的内容时间，用于在拖动与自动滚动时保持片段跟手 */
  grabTime: number
  origStart: number
  origDur: number
  origEnd: number
  origTrack: TrackId
  origIndex: number
  origSpeed: number
  origSourceStart: number
  origSourceTotal: number
  srcBounded: boolean
  prevEnd: number
  nextStart: number
  origKeys?: Clip['keys']
  moved: boolean
  /** 按下时处于多选状态：没有拖动则抬起后收敛成单选 */
  collapseOnClick: boolean
}
const drag = ref<DragState | null>(null)
const trimTip = ref<{ x: number; y: number; text: string } | null>(null)
const draggingIds = computed<Set<string> | null>(() => {
  const d = drag.value
  if (!d || d.mode !== 'move' || !d.moved) return null
  return new Set(d.members.map((m) => m.clip.id))
})

const contentWidth = computed(() => Math.max(viewportW.value, (store.duration + 4) * store.pps))

const tickStep = computed(() => {
  const target = 72 / store.pps
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
  return steps.find((s) => s >= target) ?? 600
})

const ticks = computed(() => {
  const step = tickStep.value
  const total = contentWidth.value / store.pps
  const out: { t: number; x: number }[] = []
  for (let t = 0; t <= total + 1e-6; t += step) {
    const rt = Math.round(t * 1000) / 1000
    out.push({ t: rt, x: rt * store.pps })
  }
  return out
})

const subTicks = computed(() => {
  const step = tickStep.value / 5
  const major = tickStep.value
  const total = contentWidth.value / store.pps
  const out: number[] = []
  for (let t = step; t <= total + 1e-6; t += step) {
    const rt = Math.round(t * 1000) / 1000
    if (Math.abs(rt / major - Math.round(rt / major)) < 1e-6) continue
    out.push(rt)
  }
  return out
})

function tickLabel(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  const sec = tickStep.value < 1 ? s.toFixed(1).padStart(4, '0') : String(Math.round(s)).padStart(2, '0')
  return `${m}:${sec}`
}

const clipsByTrack = computed<Record<TrackId, Clip[]>>(() => {
  const map: Record<TrackId, Clip[]> = {}
  for (const t of store.tracks) map[t.id] = []
  for (const c of store.clips) {
    if (!map[c.track]) map[c.track] = []
    map[c.track].push(c)
  }
  for (const k of Object.keys(map)) map[k].sort((a, b) => a.start - b.start)
  return map
})

function laneHint(t: TrackDef): string {
  if (t.id === 'V1') return '主轨 · 视频与照片从这里铺开'
  if (t.role === 'free') return '空白轨 · 什么都能放'
  return '空白 · 可放任意片段'
}

function clipWidth(c: Clip): number {
  return Math.max(c.duration * store.pps, 18)
}

function clipStyle(c: Clip) {
  return {
    left: `${c.start * store.pps}px`,
    width: `${clipWidth(c)}px`
  }
}

function stripStyle(c: Clip) {
  return { filter: clipCssFilter(c), opacity: (c.opacity ?? 100) / 100 }
}

function filmTiles(c: Clip): number {
  return Math.max(1, Math.ceil(clipWidth(c) / 64))
}

function keyframeDots(c: Clip): { left: string }[] {
  if (!c.keys || !c.duration) return []
  const dots: number[] = []
  for (const p of Object.keys(c.keys) as KeyProp[]) {
    for (const k of c.keys[p] ?? []) {
      if (!dots.some((x) => Math.abs(x - k.t) < 0.02)) dots.push(k.t)
    }
  }
  return dots
    .filter((t) => t >= 0 && t <= c.duration)
    .map((t) => ({ left: `${Math.min(100, (t / c.duration) * 100)}%` }))
}

const waveMap = computed(() => {
  const map = new Map<string, { n: number; bars: number[] }>()
  void store.pps
  for (const c of store.clips) {
    if (c.kind !== 'audio' && c.kind !== 'sfx') continue
    const n = Math.min(480, Math.max(24, Math.round(clipWidth(c) / 3.2)))
    let h = 7
    for (let i = 0; i < c.id.length; i++) h = (h * 31 + c.id.charCodeAt(i)) >>> 0
    const bars: number[] = []
    for (let i = 0; i < n; i++) {
      h = (h * 1664525 + 1013904223) >>> 0
      const env = c.kind === 'sfx' ? 0.45 + 0.55 * Math.sin(((i + 0.5) / n) * Math.PI) : Math.sin((i / Math.max(1, n - 1)) * Math.PI) * 0.5 + 0.5
      const pulse = 0.72 + 0.28 * Math.sin((i / n) * Math.PI * 9 + c.name.length)
      bars.push(Math.max(0.12, ((h % 1000) / 1000) * env * pulse))
    }
    map.set(c.id, { n, bars })
  }
  return map
})

function snapTargets(excludeIds: Set<string> | string): number[] {
  const ts = [0, store.duration, store.currentTime]
  for (const c of store.clips) {
    if (typeof excludeIds === 'string' ? c.id === excludeIds : excludeIds.has(c.id)) continue
    ts.push(c.start, c.start + c.duration)
  }
  return ts
}

function neighbors(clip: Clip): { prevEnd: number; nextStart: number } {
  let prevEnd = 0
  let nextStart = Infinity
  const origStart = clip.start
  const origEnd = clip.start + clip.duration
  for (const s of store.clips) {
    if (s.track !== clip.track || s.id === clip.id) continue
    const end = s.start + s.duration
    if (end <= origStart + 0.001) prevEnd = Math.max(prevEnd, end)
    else if (s.start >= origEnd - 0.001) nextStart = Math.min(nextStart, s.start)
  }
  return { prevEnd, nextStart }
}

function startDrag(mode: DragState['mode'], e: PointerEvent, clip: Clip): void {
  const grabTime = timeAtClientX(e.clientX)
  const { prevEnd, nextStart } = neighbors(clip)
  const speed = Math.max(0.25, Math.min(4, clip.speed ?? 1))
  const srcStart = clip.sourceStart ?? 0
  const picked =
    mode === 'move' && store.selectedIds.includes(clip.id)
      ? store.selectedIds
          .map((id) => store.clips.find((c) => c.id === id))
          .filter((c): c is Clip => Boolean(c))
      : [clip]
  const unlocked = (picked.length ? picked : [clip]).filter((c) => !store.trackLocked[c.track])
  const members: MoveMember[] = unlocked.map((c) => ({
    clip: c,
    origTrack: c.track,
    origStart: c.start,
    dur: c.duration,
    origEnd: c.start + c.duration
  }))
  if (!members.some((m) => m.clip.id === clip.id)) {
    members.splice(0, members.length, {
      clip,
      origTrack: clip.track,
      origStart: clip.start,
      dur: clip.duration,
      origEnd: clip.start + clip.duration
    })
  }
  drag.value = {
    mode,
    clip,
    members,
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    grabTime,
    origStart: clip.start,
    origDur: clip.duration,
    origEnd: clip.start + clip.duration,
    origTrack: clip.track,
    origIndex: Math.max(0, store.tracks.findIndex((t) => t.id === clip.track)),
    origSpeed: speed,
    origSourceStart: srcStart,
    origSourceTotal: clip.sourceTotal ?? srcStart + clip.duration * speed,
    srcBounded: hasMediaSource(clip),
    prevEnd,
    nextStart,
    origKeys: clip.keys ? (JSON.parse(JSON.stringify(clip.keys)) as Clip['keys']) : undefined,
    moved: false,
    collapseOnClick: mode === 'move' && members.length > 1
  }
  trimTip.value = null
  store.beginClipDrag()
}

function selectRangeTo(clip: Clip): void {
  const anchor = store.clips.find((c) => c.id === store.selectedId)
  if (!anchor || anchor.track !== clip.track) {
    store.selectClip(clip.id, true)
    return
  }
  const row = store.clips.filter((c) => c.track === clip.track).sort((a, b) => a.start - b.start)
  const i0 = row.findIndex((c) => c.id === anchor.id)
  const i1 = row.findIndex((c) => c.id === clip.id)
  if (i0 < 0 || i1 < 0) {
    store.selectClip(clip.id, true)
    return
  }
  const lo = Math.min(i0, i1)
  const hi = Math.max(i0, i1)
  store.setSelection(row.slice(lo, hi + 1).map((c) => c.id), clip.id)
}

function onClipPointerDown(e: PointerEvent, clip: Clip): void {
  if (e.button !== 0) return
  if (e.ctrlKey || e.metaKey) {
    store.selectClip(clip.id, true)
    e.preventDefault()
    e.stopPropagation()
    return
  }
  if (e.shiftKey && store.selectedId) {
    selectRangeTo(clip)
    e.preventDefault()
    e.stopPropagation()
    return
  }
  if (store.trackLocked[clip.track]) {
    store.selectClip(clip.id)
    return
  }
  if (!store.selectedIds.includes(clip.id)) store.selectClip(clip.id)
  else if (store.selectedId !== clip.id) store.setSelection(store.selectedIds, clip.id)
  startDrag('move', e, clip)
  scrollEl.value?.setPointerCapture(e.pointerId)
  e.preventDefault()
  e.stopPropagation()
}

function onTrimPointerDown(e: PointerEvent, clip: Clip, side: 'l' | 'r'): void {
  if (e.button !== 0 || store.trackLocked[clip.track]) return
  store.selectClip(clip.id)
  startDrag(side === 'l' ? 'trim-l' : 'trim-r', e, clip)
  scrollEl.value?.setPointerCapture(e.pointerId)
  e.preventDefault()
  e.stopPropagation()
}

function onClipDblClick(e: MouseEvent, clip: Clip): void {
  e.stopPropagation()
  if (clip.kind === 'text' && !store.trackLocked[clip.track]) {
    store.selectClip(clip.id)
    store.focusTextEdit(clip.id)
  }
}

function trimKeysFor(d: DragState, delta: number): void {
  if (!d.origKeys) return
  const next: Partial<Record<KeyProp, Keyframe[]>> = {}
  if (d.mode === 'trim-l') {
    for (const p of Object.keys(d.origKeys) as KeyProp[]) {
      const list = (d.origKeys[p] ?? [])
        .map((k) => ({ t: k.t - delta, v: k.v }))
        .filter((k) => k.t >= -0.001)
      if (list.length) next[p] = list
    }
  } else if (d.mode === 'trim-r') {
    for (const p of Object.keys(d.origKeys) as KeyProp[]) {
      const list = (d.origKeys[p] ?? []).filter((k) => k.t <= d.clip.duration + 0.001)
      if (list.length) next[p] = list
    }
  }
  d.clip.keys = Object.keys(next).length ? next : undefined
}

/* ---------- 片段自由拖动 / 修剪 ---------- */
/** 指针纵坐标落在第几条轨道（不在轨道区返回 -1） */
function trackIndexAtPoint(clientY: number): number {
  const sc = scrollEl.value
  if (!sc) return -1
  const r = sc.getBoundingClientRect()
  const y = clientY - (r.top + RULER_H - sc.scrollTop)
  if (y < 0 || y >= store.tracks.length * LANE_H) return -1
  return Math.floor(y / LANE_H)
}

function targetTrackFor(m: MoveMember, deltaIdx: number): TrackId | null {
  const base = store.tracks.findIndex((t) => t.id === m.origTrack)
  if (base < 0) return null
  return store.tracks[base + deltaIdx]?.id ?? null
}

/** 拖到视口左右边缘时自动横向滚动时间线 */
function autoScrollOnDrag(clientX: number): void {
  const sc = scrollEl.value
  if (!sc) return
  const r = sc.getBoundingClientRect()
  const edge = 34
  if (clientX < r.left + edge) {
    const sp = Math.ceil((r.left + edge - clientX) / 3) + 4
    sc.scrollLeft = Math.max(0, sc.scrollLeft - sp)
  } else if (clientX > r.right - edge) {
    const sp = Math.ceil((clientX - (r.right - edge)) / 3) + 4
    sc.scrollLeft += sp
  }
}

/**
 * 整组片段在目标轨上找一个离 desiredShift 最近、且不与其他片段重叠的位移。
 * 候选位移来自各片段与目标轨上其它片段正好贴边的位置，因此可以平滑越过相邻片段重排。
 */
function resolveGroupShift(members: MoveMember[], deltaIdx: number, desiredShift: number): number {
  const memberIds = new Set(members.map((m) => m.clip.id))
  const targetTracks = members.map((m) => targetTrackFor(m, deltaIdx))
  if (targetTracks.some((t) => !t || store.trackLocked[t])) return 0
  const minShift = -Math.min(...members.map((m) => m.origStart))
  const desired = Math.max(minShift, desiredShift)
  const candidates = new Set<number>()
  const add = (v: number) => {
    if (!Number.isFinite(v)) return
    const r = roundFrame(v)
    if (r >= minShift - 1e-4) candidates.add(r)
  }
  add(desired)
  add(0)
  add(minShift)
  for (let i = 0; i < members.length; i++) {
    const m = members[i]
    const tt = targetTracks[i]!
    for (const o of store.clips) {
      if (o.track !== tt || memberIds.has(o.id)) continue
      add(o.start + o.duration - m.origStart)
      add(o.start - m.origEnd)
    }
  }
  let best: number | null = null
  let bestDist = Infinity
  for (const s of candidates) {
    if (s < minShift - 1e-4) continue
    let ok = true
    for (let i = 0; i < members.length; i++) {
      const m = members[i]
      const tt = targetTracks[i]!
      const ns = roundFrame(m.origStart + s)
      if (ns < -1e-6) {
        ok = false
        break
      }
      for (const o of store.clips) {
        if (o.track !== tt || memberIds.has(o.id)) continue
        if (ns < o.start + o.duration - 0.0015 && ns + m.dur > o.start + 0.0015) {
          ok = false
          break
        }
      }
      if (!ok) break
    }
    if (!ok) continue
    const dist = Math.abs(s - desired)
    if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && best !== null && s < best)) {
      best = s
      bestDist = dist
    }
  }
  return best ?? 0
}

function onClipPointerMove(e: PointerEvent): void {
  const d = drag.value
  if (!d || e.pointerId !== d.pointerId) return
  const dx = e.clientX - d.startX
  const dy = e.clientY - d.startY
  if (!d.moved) {
    if (Math.hypot(dx, dy) < 3) return
    d.moved = true
  }
  autoScrollOnDrag(e.clientX)
  const ds = timeAtClientX(e.clientX) - d.grabTime
  const th = 8 / store.pps

  if (d.mode === 'move') {
    const targetIdx = trackIndexAtPoint(e.clientY)
    let deltaIdx = targetIdx >= 0 ? targetIdx - d.origIndex : 0
    const validDelta = (k: number) =>
      d.members.every((m) => {
        const id = targetTrackFor(m, k)
        return Boolean(id) && !store.trackLocked[id!]
      })
    if (!validDelta(deltaIdx)) deltaIdx = 0
    const memberIds = new Set(d.members.map((m) => m.clip.id))
    const minStart = Math.min(...d.members.map((m) => m.origStart))
    const maxEnd = Math.max(...d.members.map((m) => m.origEnd))
    let desired = ds
    let snapped: number | null = null
    if (store.snap) {
      let best: { dist: number; line: number; shift: number } | null = null
      for (const t of snapTargets(memberIds)) {
        const dl = Math.abs(minStart + ds - t)
        if (dl < th && (!best || dl < best.dist)) best = { dist: dl, line: t, shift: t - minStart }
        const dr = Math.abs(maxEnd + ds - t)
        if (dr < th && (!best || dr < best.dist)) best = { dist: dr, line: t, shift: t - maxEnd }
      }
      if (best) {
        desired = best.shift
        snapped = best.line
      }
    }
    const shift = resolveGroupShift(d.members, deltaIdx, desired)
    for (const m of d.members) {
      const tt = targetTrackFor(m, deltaIdx) ?? m.origTrack
      const ns = roundFrame(m.origStart + shift)
      if (m.clip.track !== tt) m.clip.track = tt
      if (Math.abs(m.clip.start - ns) > 1e-6) m.clip.start = ns
    }
    if (snapped !== null) {
      const minNow = minStart + shift
      const maxNow = maxEnd + shift
      snapLine.value = Math.abs(minNow - snapped) < 0.04 || Math.abs(maxNow - snapped) < 0.04 ? snapped : null
    } else {
      snapLine.value = null
    }
    const lead = roundFrame(minStart + shift)
    const singleTrack = d.members.length === 1 ? targetTrackFor(d.members[0], deltaIdx) ?? d.members[0].origTrack : null
    const singleLabel = singleTrack ? store.tracks.find((t) => t.id === singleTrack)?.label ?? singleTrack : ''
    trimTip.value = {
      x: e.clientX,
      y: e.clientY - 14,
      text: d.members.length > 1 ? `${d.members.length} 个片段 · ${formatTimecode(lead)}` : `${singleLabel} · ${formatTimecode(lead)}`
    }
    return
  }

  snapLine.value = null

  if (d.mode === 'trim-l') {
    let ns = d.origStart + ds
    if (store.snap) {
      for (const t of snapTargets(d.clip.id)) {
        if (Math.abs(ns - t) < th) {
          ns = t
          snapLine.value = t
          break
        }
      }
    }
    let minStart = d.prevEnd
    if (d.srcBounded) minStart = Math.max(minStart, d.origStart - d.origSourceStart / d.origSpeed)
    const minStartF = Math.ceil((minStart - 1e-6) * FPS) / FPS
    const maxStartF = Math.floor((d.origEnd - 0.3 + 1e-6) * FPS) / FPS
    ns = Math.min(Math.max(roundFrame(ns), minStartF), Math.max(minStartF, maxStartF))
    if (d.srcBounded) d.clip.sourceTotal = d.origSourceTotal
    const delta = ns - d.origStart
    d.clip.start = ns
    d.clip.duration = roundFrame(d.origEnd - ns)
    if (d.srcBounded) d.clip.sourceStart = Math.max(0, Math.round((d.origSourceStart + delta * d.origSpeed) * 1000) / 1000)
    trimKeysFor(d, delta)
    trimTip.value = { x: e.clientX, y: e.clientY - 14, text: `时长 ${formatTimecode(d.clip.duration)}` }
    return
  }

  let ne = d.origEnd + ds
  if (store.snap) {
    for (const t of snapTargets(d.clip.id)) {
      if (Math.abs(ne - t) < th) {
        ne = t
        snapLine.value = t
        break
      }
    }
  }
  let upper = d.nextStart
  if (d.srcBounded) {
    const remain = Math.max(0, d.origSourceTotal - d.origSourceStart) / d.origSpeed
    upper = Math.min(upper, d.origStart + remain)
  }
  const minEndF = Math.ceil((d.origStart + 0.3 - 1e-6) * FPS) / FPS
  const upperF = upper === Infinity ? Infinity : Math.floor((upper + 1e-6) * FPS) / FPS
  ne = Math.min(Math.max(roundFrame(ne), minEndF), Math.max(minEndF, upperF))
  if (d.srcBounded) d.clip.sourceTotal = d.origSourceTotal
  d.clip.duration = roundFrame(ne - d.origStart)
  trimKeysFor(d, 0)
  trimTip.value = { x: e.clientX, y: e.clientY - 14, text: `时长 ${formatTimecode(d.clip.duration)}` }
}

function dragChanged(d: DragState): boolean {
  if (d.mode === 'move') {
    return d.members.some((m) => m.clip.track !== m.origTrack || Math.abs(m.clip.start - m.origStart) > 1e-6)
  }
  return (
    Math.abs(d.clip.start - d.origStart) > 1e-6 ||
    Math.abs(d.clip.duration - d.origDur) > 1e-6 ||
    (d.srcBounded && Math.abs((d.clip.sourceStart ?? 0) - d.origSourceStart) > 1e-4)
  )
}

function onClipPointerUp(e: PointerEvent): void {
  const d = drag.value
  if (!d || e.pointerId !== d.pointerId) return
  drag.value = null
  snapLine.value = null
  trimTip.value = null
  const changed = d.moved && dragChanged(d)
  if (changed) store.commitClipDrag()
  else store.endClipDrag()
  if (d.mode !== 'move') {
    if (changed) store.showToast(d.mode === 'trim-l' ? '已修剪入点' : '已修剪出点')
    return
  }
  if (!d.moved) {
    if (d.collapseOnClick) store.selectClip(d.clip.id)
    return
  }
  if (!changed) return
  if (d.members.length > 1) {
    store.showToast(`已移动 ${d.members.length} 个片段`)
  } else if (d.clip.track !== d.origTrack) {
    const label = store.tracks.find((t) => t.id === d.clip.track)?.label ?? d.clip.track
    store.showToast(`已移到${label} · ${formatTimecode(d.clip.start)}`)
  }
}

function cancelDrag(): boolean {
  if (!drag.value) return false
  drag.value = null
  snapLine.value = null
  trimTip.value = null
  store.cancelClipDrag()
  return true
}

/* ---------- 标尺 / 空白处点击定位 ---------- */
const scrubbing = ref(false)

function seekFromClientX(clientX: number): void {
  const sc = scrollEl.value
  if (!sc) return
  const rect = sc.getBoundingClientRect()
  store.seek((clientX - rect.left + sc.scrollLeft) / store.pps)
}

function onRulerPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  scrubbing.value = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  seekFromClientX(e.clientX)
}

function onScrubUp(): void {
  scrubbing.value = false
}

/** 拖动 / 标尺监听挂在 window 上：片段跨轨换 lane 后不会丢失指针事件 */
function onWinPointerMove(e: PointerEvent): void {
  if (drag.value) {
    if (e.buttons === 0) {
      onClipPointerUp(e)
      return
    }
    onClipPointerMove(e)
    return
  }
  if (scrubbing.value) seekFromClientX(e.clientX)
}

function onWinPointerUp(e: PointerEvent): void {
  if (drag.value) {
    onClipPointerUp(e)
    return
  }
  if (scrubbing.value) onScrubUp()
}

/* ---------- 空白处框选 / 点击定位 ---------- */
interface MarqueeState {
  pointerId: number
  startPx: number
  startPy: number
  endPx: number
  endPy: number
  active: boolean
}
const marquee = ref<MarqueeState | null>(null)
const marqueeStyle = computed(() => {
  const m = marquee.value
  if (!m || !m.active) return {}
  const left = Math.min(m.startPx, m.endPx)
  const top = Math.min(m.startPy, m.endPy)
  return {
    left: `${left}px`,
    top: `${RULER_H + top}px`,
    width: `${Math.abs(m.endPx - m.startPx)}px`,
    height: `${Math.abs(m.endPy - m.startPy)}px`
  }
})

function lanesPointFromEvent(e: PointerEvent): { x: number; y: number } | null {
  const lanesEl = scrollEl.value?.querySelector('.lanes') as HTMLElement | null
  if (!lanesEl) return null
  const r = lanesEl.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

function onLanesPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  if ((e.target as HTMLElement).closest('.clip')) return
  const pt = lanesPointFromEvent(e)
  if (!pt) return
  marquee.value = {
    pointerId: e.pointerId,
    startPx: pt.x,
    startPy: pt.y,
    endPx: pt.x,
    endPy: pt.y,
    active: false
  }
  store.pause()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  e.preventDefault()
}

function onLanesPointerMove(e: PointerEvent): void {
  const m = marquee.value
  if (!m || e.pointerId !== m.pointerId) return
  const pt = lanesPointFromEvent(e)
  if (!pt) return
  if (!m.active) {
    if (Math.hypot(pt.x - m.startPx, pt.y - m.startPy) < 5) return
    m.active = true
  }
  m.endPx = pt.x
  m.endPy = pt.y
  const x1 = Math.min(m.startPx, pt.x)
  const x2 = Math.max(m.startPx, pt.x)
  const y1 = Math.min(m.startPy, pt.y)
  const y2 = Math.max(m.startPy, pt.y)
  const t1 = x1 / store.pps
  const t2 = x2 / store.pps
  const rowA = Math.floor(y1 / LANE_H)
  const rowB = Math.floor(y2 / LANE_H)
  const hit = store.clips
    .filter((c) => {
      const idx = store.tracks.findIndex((t) => t.id === c.track)
      if (idx < rowA || idx > rowB || store.trackLocked[c.track]) return false
      return c.start < t2 && c.start + c.duration > t1
    })
    .sort((a, b) => a.start - b.start)
    .map((c) => c.id)
  store.setSelection(hit)
}

function onLanesPointerUp(e: PointerEvent): void {
  const m = marquee.value
  if (!m || e.pointerId !== m.pointerId) return
  marquee.value = null
  if (!m.active) {
    store.clearSelection()
    seekFromClientX(e.clientX)
  }
}

/* ---------- 缩放 ---------- */
const scrollElRef = scrollEl

/** 以 anchorClientX（默认视口中心）为锚点缩放，锚点下的时间位置保持不动 */
function setPps(next: number, anchorClientX?: number): void {
  const value = Math.min(120, Math.max(4, Math.round(next * 10) / 10))
  const sc = scrollElRef.value
  if (!sc || !sc.clientWidth) {
    store.pps = value
    return
  }
  const rect = sc.getBoundingClientRect()
  const offsetX = anchorClientX === undefined ? rect.width / 2 : Math.max(0, Math.min(rect.width, anchorClientX - rect.left))
  const anchorTime = (sc.scrollLeft + offsetX) / store.pps
  store.pps = value
  nextTick(() => {
    sc.scrollLeft = Math.max(0, anchorTime * value - offsetX)
  })
}

function zoom(dir: number, clientX?: number): void {
  setPps(store.pps * (dir > 0 ? 1.25 : 0.8), clientX)
}

function fit(): void {
  const sc = scrollEl.value
  if (!sc || store.duration <= 0) return
  store.pps = Math.min(120, Math.max(4, (sc.clientWidth - 16) / store.duration))
  nextTick(() => {
    if (sc) sc.scrollLeft = 0
  })
}

const zoomPct = computed({
  get: () => Math.round(store.pps),
  set: (v: number) => setPps(v)
})

function onWheel(e: WheelEvent): void {
  const sc = scrollEl.value
  if (!sc) return
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault()
    zoom(e.deltaY < 0 ? 1 : -1, e.clientX)
    return
  }
  e.preventDefault()
  if (e.shiftKey || e.altKey) {
    sc.scrollTop += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    return
  }
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
  sc.scrollLeft += delta
}

function onHeadsWheel(e: WheelEvent): void {
  const sc = scrollEl.value
  if (!sc) return
  sc.scrollTop += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
}

watch(
  () => store.currentTime,
  (t) => {
    const sc = scrollEl.value
    if (!sc) return
    const x = t * store.pps
    if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 24) sc.scrollLeft = Math.max(0, x - 64)
  }
)

/* ---------- 新增空白轨 ---------- */
function addBlankTrack(): void {
  store.addTrack()
  nextTick(() => {
    if (scrollEl.value) scrollEl.value.scrollTop = 0
    if (headsBodyEl.value) headsBodyEl.value.style.transform = 'translateY(0px)'
  })
}

/* ---------- 从素材库拖入时间线 ---------- */
const dropTarget = ref<{ track: TrackId; time: number } | null>(null)

function hasAssetDrag(e: DragEvent): boolean {
  return Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes('application/x-ridge-asset'))
}

function timeAtClientX(clientX: number): number {
  const sc = scrollEl.value
  if (!sc) return 0
  const rect = sc.getBoundingClientRect()
  return Math.max(0, (clientX - rect.left + sc.scrollLeft) / store.pps)
}

function snapDropTime(t: number): number {
  if (!store.snap) return t
  const th = 8 / store.pps
  let best: number | null = null
  let bestDist = th
  for (const target of snapTargets('')) {
    const d = Math.abs(t - target)
    if (d < bestDist) {
      best = target
      bestDist = d
    }
  }
  return best ?? t
}

function onLanesDragOver(e: DragEvent): void {
  if (!hasAssetDrag(e)) return
  const lane = (e.target as HTMLElement).closest('.lane') as HTMLElement | null
  const trackId = lane?.dataset.track
  if (!lane || !trackId) {
    dropTarget.value = null
    return
  }
  if (store.trackLocked[trackId]) {
    dropTarget.value = null
    e.dataTransfer!.dropEffect = 'none'
    return
  }
  e.preventDefault()
  e.dataTransfer!.dropEffect = 'copy'
  const time = Math.max(0, roundFrame(snapDropTime(timeAtClientX(e.clientX))))
  dropTarget.value = { track: trackId, time }
}

function onLanesDragLeave(e: DragEvent): void {
  const lanes = e.currentTarget as HTMLElement
  const to = e.relatedTarget as Node | null
  if (!to || !lanes.contains(to)) dropTarget.value = null
}

function onLanesDrop(e: DragEvent): void {
  if (!hasAssetDrag(e)) return
  const dt = dropTarget.value
  dropTarget.value = null
  if (!dt) return
  e.preventDefault()
  const assetId = e.dataTransfer?.getData('application/x-ridge-asset')
  if (assetId) store.insertAssetAt(assetId, dt.time, dt.track)
}

/* ---------- 右键菜单 ---------- */
const menu = ref<{ x: number; y: number; id: string; kind: Clip['kind']; muted: boolean } | null>(null)

function onClipContextMenu(e: MouseEvent, clip: Clip): void {
  if (!store.selectedIds.includes(clip.id)) store.selectClip(clip.id)
  else if (store.selectedId !== clip.id) store.setSelection(store.selectedIds, clip.id)
  menu.value = {
    x: Math.min(e.clientX, window.innerWidth - 180),
    y: Math.min(e.clientY, window.innerHeight - 280),
    id: clip.id,
    kind: clip.kind,
    muted: Boolean(clip.muted)
  }
}

function closeMenu(): void {
  menu.value = null
}

function menuAction(fn: () => void): void {
  fn()
  menu.value = null
}

function toggleMenuMute(): void {
  const m = menu.value
  if (!m) return
  store.editClip(m.id, 'muted', (d) => {
    d.muted = !d.muted
  })
  menu.value = null
  store.showToast(m.muted ? '已取消静音' : '已静音该片段')
}

function onWinKeydown(e: KeyboardEvent): void {
  if (drag.value) {
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') cancelDrag()
    return
  }
  if (e.key !== 'Escape') return
  if (menu.value || marquee.value || trimTip.value) {
    menu.value = null
    marquee.value = null
    trimTip.value = null
  }
}

function onWinBlur(): void {
  if (drag.value) cancelDrag()
}

let ro: ResizeObserver | null = null

onMounted(() => {
  if (scrollEl.value) {
    viewportW.value = scrollEl.value.clientWidth
    ro = new ResizeObserver(() => {
      if (scrollEl.value) viewportW.value = scrollEl.value.clientWidth
    })
    ro.observe(scrollEl.value)
  }
  if (!store.isEmpty) fit()
  window.addEventListener('keydown', onWinKeydown, true)
  window.addEventListener('pointermove', onWinPointerMove, true)
  window.addEventListener('pointerup', onWinPointerUp, true)
  window.addEventListener('pointercancel', onWinPointerUp, true)
  window.addEventListener('blur', onWinBlur)
})

onBeforeUnmount(() => {
  ro?.disconnect()
  window.removeEventListener('keydown', onWinKeydown, true)
  window.removeEventListener('pointermove', onWinPointerMove, true)
  window.removeEventListener('pointerup', onWinPointerUp, true)
  window.removeEventListener('pointercancel', onWinPointerUp, true)
  window.removeEventListener('blur', onWinBlur)
})
</script>

<template>
  <section class="timeline" aria-label="时间线">
    <div class="tl-toolbar">
      <div class="tb-group">
        <button
          class="tl-btn icon-only play-toggle"
          :class="{ playing: store.playing }"
          :disabled="store.isEmpty"
          :title="store.playing ? '暂停 (空格)' : '播放 (空格)'"
          @click="store.togglePlay()"
        >
          <Pause v-if="store.playing" :size="14" :stroke-width="2" />
          <Play v-else :size="14" :stroke-width="2" />
        </button>
        <span class="tb-div" />
        <button class="tl-btn icon-only" :disabled="!store.canUndo" title="撤销 (Ctrl+Z)" @click="store.undo()">
          <Undo2 :size="15" :stroke-width="1.8" />
        </button>
        <button class="tl-btn icon-only" :disabled="!store.canRedo" title="重做 (Ctrl+Shift+Z)" @click="store.redo()">
          <Redo2 :size="15" :stroke-width="1.8" />
        </button>
        <span class="tb-div" />
        <button class="tl-btn" :disabled="store.isEmpty" title="在播放头处分割 (S / Ctrl+B)" @click="store.splitAtPlayhead()">
          <Scissors :size="14" :stroke-width="1.8" />分割
        </button>
        <button
          class="tl-btn"
          :disabled="!store.selectedIds.length"
          title="删除选中片段 (Delete)"
          @click="store.deleteSelected()"
        >
          <Trash2 :size="14" :stroke-width="1.8" />删除
        </button>
        <span v-if="store.selectedIds.length > 1" class="tb-count num">已选 {{ store.selectedIds.length }} 项</span>
      </div>

      <div class="tb-spacer" />

      <div class="tb-group">
        <button class="tl-btn toggle" :class="{ on: store.snap }" title="吸附 (N)" @click="store.snap = !store.snap">
          <Magnet :size="14" :stroke-width="1.8" />吸附
        </button>
        <span class="tb-div" />
        <button class="tl-icon" title="缩小 (-)" @click="zoom(-1)"><ZoomOut :size="15" :stroke-width="1.8" /></button>
        <RangeSlider v-model="zoomPct" :min="4" :max="120" class="zoom-slider" />
        <button class="tl-icon" title="放大 (+)" @click="zoom(1)"><ZoomIn :size="15" :stroke-width="1.8" /></button>
        <span class="tb-div" />
        <button class="tl-btn" title="适配全部 (\)" @click="fit()">
          <Maximize :size="13" :stroke-width="1.8" />适配
        </button>
      </div>
    </div>

    <div class="tl-main">
      <div class="tl-heads" @wheel.prevent="onHeadsWheel">
        <div class="heads-pad">
          <button class="add-layer-btn" title="新增空白轨，视频、文字、音频都能放进去" @click="addBlankTrack">
            <Plus :size="13" :stroke-width="2" />空白轨
          </button>
        </div>
        <div ref="headsBodyEl" class="heads-body">
          <div
            v-for="t in store.tracks"
            :key="t.id"
            class="head"
            :class="[
              `head-${t.id}`,
              { off: store.trackHidden[t.id], muted: store.trackMuted[t.id], locked: store.trackLocked[t.id], custom: t.custom }
            ]"
          >
          <span class="head-label">{{ t.label }}</span>
          <div class="head-acts">
            <button
              class="head-act"
              :class="{ on: store.trackHidden[t.id] }"
              :title="store.trackHidden[t.id] ? `显示${t.label}轨` : `隐藏${t.label}轨（不参与预览和导出）`"
              @click="store.toggleTrack('hidden', t.id)"
            >
              <component :is="store.trackHidden[t.id] ? EyeOff : Eye" :size="13" :stroke-width="1.8" />
            </button>
            <button
              class="head-act"
              :class="{ on: store.trackMuted[t.id] }"
              :title="store.trackMuted[t.id] ? `取消${t.label}轨静音` : `静音${t.label}轨`"
              @click="store.toggleTrack('muted', t.id)"
            >
              <component :is="store.trackMuted[t.id] ? VolumeX : Volume2" :size="13" :stroke-width="1.8" />
            </button>
            <button
              class="head-act"
              :class="{ on: store.trackLocked[t.id] }"
              :title="store.trackLocked[t.id] ? `解锁${t.label}轨` : `锁定${t.label}轨`"
              @click="store.toggleTrack('locked', t.id)"
            >
              <component :is="store.trackLocked[t.id] ? Lock : LockOpen" :size="13" :stroke-width="1.8" />
            </button>
            <button
              v-if="t.custom && !clipsByTrack[t.id]?.length"
              class="head-act danger"
              title="删除空白轨"
              @click="store.removeTrack(t.id)"
            >
              <X :size="13" :stroke-width="1.8" />
            </button>
          </div>
          </div>
        </div>
      </div>

      <div ref="scrollEl" class="tl-scroll" @wheel="onWheel" @scroll="onTimelineScroll">
        <div class="tl-content" :style="{ width: contentWidth + 'px', height: lanesHeight + 'px' }">
          <div class="ruler" @pointerdown="onRulerPointerDown">
            <div v-for="tk in ticks" :key="tk.t" class="tick" :style="{ left: tk.x + 'px' }">
              <span class="tick-label num">{{ tickLabel(tk.t) }}</span>
            </div>
            <span v-for="t in subTicks" :key="'s' + t" class="tick-minor" :style="{ left: t * store.pps + 'px' }" />
          </div>

          <span v-for="tk in ticks" :key="'g' + tk.t" class="gridline" :style="{ left: tk.x + 'px' }" />

          <div
            class="lanes"
            @pointerdown="onLanesPointerDown"
            @pointermove="onLanesPointerMove"
            @pointerup="onLanesPointerUp"
            @pointercancel="onLanesPointerUp"
            @dragover="onLanesDragOver"
            @dragleave="onLanesDragLeave"
            @drop="onLanesDrop"
          >
            <div
              v-for="t in store.tracks"
              :key="t.id"
              class="lane"
              :data-track="t.id"
              :class="[
                `lane-${t.id}`,
                {
                  'lane-locked': store.trackLocked[t.id],
                  'lane-off': store.trackHidden[t.id],
                  'lane-dropping': dropTarget?.track === t.id
                }
              ]"
            >
              <div
                v-for="c in clipsByTrack[t.id]"
                :key="c.id"
                class="clip"
                :class="[
                  `clip-${c.kind}`,
                  {
                    selected: store.selectedIds.includes(c.id),
                    primary: store.selectedId === c.id,
                    narrow: clipWidth(c) < 58,
                    locked: store.trackLocked[t.id],
                    'track-hidden': store.trackHidden[t.id] || store.trackMuted[t.id],
                    dragging: draggingIds?.has(c.id),
                    trimming: drag?.clip.id === c.id && drag.mode !== 'move' && drag.moved
                  }
                ]"
                :style="clipStyle(c)"
                :title="`${clipKindLabel(c.kind)} · ${c.name}${store.trackLocked[t.id] ? '（已锁定）' : ''}`"
                @pointerdown="onClipPointerDown($event, c)"
                @dblclick.stop="onClipDblClick($event, c)"
                @contextmenu.prevent="onClipContextMenu($event, c)"
              >
                <template v-if="c.kind === 'video' || c.kind === 'photo'">
                  <div class="c-strip" :style="stripStyle(c)">
                    <div v-for="i in filmTiles(c)" :key="i" class="c-frame">
                      <ClipThumb :src="clipImage(c)" />
                    </div>
                  </div>
                  <span class="c-label">
                    <component :is="c.kind === 'photo' ? ImageIcon : Video" :size="10" :stroke-width="2.1" />{{ c.name }}
                  </span>
                </template>

                <template v-else-if="c.kind === 'text'">
                  <span class="c-glyph">T</span>
                  <span class="c-inline-name">{{ c.text || c.name }}</span>
                </template>

                <template v-else-if="c.kind === 'sticker'">
                  <span class="c-glyph"><component :is="stickerIcon(c.icon)" :size="13" :stroke-width="1.8" /></span>
                  <span class="c-inline-name">{{ c.name }}</span>
                </template>

                <template v-else>
                  <svg
                    v-if="waveMap.get(c.id)"
                    class="c-wave"
                    :viewBox="`0 0 ${waveMap.get(c.id)!.n} 20`"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <rect
                      v-for="(h, i) in waveMap.get(c.id)!.bars"
                      :key="i"
                      :x="i"
                      :y="10 - h * 9"
                      width="0.58"
                      :height="Math.max(1, h * 18)"
                    />
                  </svg>
                  <span class="c-audio-name">
                    <component :is="c.muted ? VolumeX : Volume2" :size="10" :stroke-width="2.1" />{{ c.name }}
                  </span>
                </template>

                <span v-if="c.transition" class="c-trans" :title="`入场转场：${transitionName(c.transition)} ${(c.transitionDur ?? 0.4).toFixed(1)}s`">
                  <Blend :size="10" :stroke-width="1.8" />
                </span>
                <span v-if="(c.speed ?? 1) !== 1" class="c-speed num" :title="`倍速 ${c.speed}×`">{{ c.speed }}×</span>
                <span
                  v-for="(d, i) in keyframeDots(c)"
                  :key="i"
                  class="c-kf"
                  :style="{ left: d.left }"
                  title="关键帧"
                />

                <template v-if="!store.trackLocked[t.id]">
                  <span
                    class="trim-handle h-l"
                    title="拖动修剪入点"
                    @pointerdown.stop="onTrimPointerDown($event, c, 'l')"
                  />
                  <span
                    class="trim-handle h-r"
                    title="拖动修剪出点"
                    @pointerdown.stop="onTrimPointerDown($event, c, 'r')"
                  />
                </template>
              </div>

              <span v-if="!clipsByTrack[t.id]?.length" class="lane-ph">{{ laneHint(t) }}</span>
            </div>
          </div>

          <div v-if="marquee?.active" class="marquee" :style="marqueeStyle" />

          <div v-if="snapLine !== null" class="snapline" :style="{ left: snapLine * store.pps + 'px' }" />
          <div v-if="dropTarget" class="dropline" :style="{ left: dropTarget.time * store.pps + 'px' }">
            <span class="dropline-badge num">{{ store.tracks.find((t) => t.id === dropTarget!.track)?.label ?? dropTarget.track }}</span>
          </div>

          <div class="playhead" :style="{ left: store.currentTime * store.pps + 'px' }">
            <span class="ph-handle" />
            <span class="ph-line" />
          </div>

          <div v-if="store.isEmpty" class="tl-empty">拖入素材后自动按模板排好</div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="trimTip" class="trim-tip-fixed num" :style="{ left: trimTip.x + 'px', top: trimTip.y + 'px' }">
        {{ trimTip.text }}
      </div>
      <template v-if="menu">
        <div class="ctx-mask" @pointerdown="closeMenu" @contextmenu.prevent="closeMenu" />
        <div class="ctx-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" role="menu" @pointerdown.stop>
          <button class="ctx-item" @click="menuAction(store.splitAtPlayhead)">
            <Scissors :size="13" :stroke-width="1.8" />在播放头分割
          </button>
          <button class="ctx-item" @click="menuAction(store.duplicateSelected)">
            <Copy :size="13" :stroke-width="1.8" />创建副本
          </button>
          <button class="ctx-item" @click="menuAction(store.copySelected)">
            <Slice :size="13" :stroke-width="1.8" />复制到剪贴板
          </button>
          <button class="ctx-item" @click="menuAction(store.cutSelected)">
            <Scissors :size="13" :stroke-width="1.8" />剪切
          </button>
          <button class="ctx-item" @click="menuAction(store.pasteAtPlayhead)">
            <ClipboardPaste :size="13" :stroke-width="1.8" />粘贴到播放头
          </button>
          <span class="ctx-div" />
          <button
            v-if="menu.kind === 'video' || menu.kind === 'audio' || menu.kind === 'sfx'"
            class="ctx-item"
            @click="toggleMenuMute"
          >
            <component :is="menu.muted ? Volume2 : VolumeX" :size="13" :stroke-width="1.8" />
            {{ menu.muted ? '取消静音' : '片段静音' }}
          </button>
          <span class="ctx-div" />
          <button class="ctx-item" @click="menuAction(store.rippleDeleteSelected)">
            <Trash2 :size="13" :stroke-width="1.8" />波纹删除
          </button>
          <button class="ctx-item danger" @click="menuAction(store.deleteSelected)">
            <Trash2 :size="13" :stroke-width="1.8" />删除
          </button>
        </div>
      </template>
    </Teleport>
  </section>
</template>

<style scoped>
.timeline {
  height: 100%;
  width: 100%;
  flex: none;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  overflow: hidden;
  user-select: none;
}
.tl-toolbar {
  height: 40px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 14px;
  border-bottom: 1px solid var(--line-soft);
  background: var(--bg-panel);
}
.tb-group {
  display: flex;
  align-items: center;
  gap: 1px;
}
.tb-spacer {
  flex: 1;
}
.tb-count {
  margin-left: 6px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
  background: var(--accent-10);
  white-space: nowrap;
}
.tb-div {
  width: 1px;
  height: 15px;
  background: rgba(0, 0, 0, 0.1);
  margin: 0 6px;
}
.tl-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  transition:
    background 0.12s,
    color 0.12s;
}
.tl-btn :deep(svg) {
  color: var(--text-2);
}
.tl-btn:hover:not(:disabled) {
  background: var(--hover);
  color: var(--text-1);
}
.tl-btn:active:not(:disabled) {
  transform: scale(0.96);
}
.tl-btn:hover:not(:disabled) :deep(svg) {
  color: var(--text-1);
}
.tl-btn:disabled {
  opacity: 0.32;
  cursor: default;
}
.tl-btn.icon-only {
  width: 28px;
  padding: 0;
  justify-content: center;
}
.tl-btn.play-toggle {
  width: 26px;
  height: 26px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--playhead);
  color: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  transition:
    transform 0.1s ease,
    background-color 0.12s ease;
}
.tl-btn.play-toggle :deep(svg) {
  color: #fff;
}
.tl-btn.play-toggle:hover:not(:disabled) {
  background: #34343a;
  color: #fff;
}
.tl-btn.play-toggle:hover:not(:disabled) :deep(svg) {
  color: #fff;
}
.tl-btn.play-toggle.playing {
  background: var(--accent);
}
.tl-btn.play-toggle.playing:hover:not(:disabled) {
  background: var(--accent-hover);
}
.tl-btn.toggle {
  padding: 0 9px;
}
.tl-btn.toggle.on {
  background: var(--accent-10);
  color: var(--accent);
}
.tl-btn.toggle.on :deep(svg) {
  color: var(--accent);
}
.tl-btn.playing {
  color: var(--accent);
  background: var(--accent-10);
}
.rec-btn.recording {
  background: var(--red-tint);
  color: var(--danger);
  font-weight: 600;
}
.rec-btn.recording :deep(svg) {
  animation: rec-pulse 1.1s ease-in-out infinite;
}
@keyframes rec-pulse {
  50% {
    opacity: 0.4;
  }
}
.tl-icon {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-2);
  transition:
    background 0.12s,
    color 0.12s;
}
.tl-icon:hover {
  background: var(--hover);
  color: var(--text-1);
}
.zoom-slider {
  width: 86px;
  margin: 0 4px;
}
.tl-main {
  flex: 1;
  min-height: 0;
  display: flex;
}
.tl-heads {
  width: 164px;
  flex: none;
  border-right: 1px solid var(--line-soft);
  background: #fbfbfc;
  z-index: 3;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.heads-pad {
  height: 26px;
  flex: none;
  display: flex;
  align-items: center;
  padding: 0 8px;
  border-bottom: 1px solid var(--line-soft);
  background: #fbfbfc;
}
.add-layer-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 21px;
  padding: 0 8px 0 6px;
  border-radius: 5px;
  border: 1px dashed rgba(0, 0, 0, 0.17);
  font-size: 11px;
  font-weight: 550;
  color: var(--text-2);
  background: transparent;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease;
}
.add-layer-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-10);
}
.heads-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  will-change: transform;
}
.head {
  height: 44px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px 0 10px;
  border-bottom: 1px solid var(--line-soft);
  font-size: 12px;
  color: var(--text-2);
  transition: background-color 0.12s ease;
}
.head:hover {
  background: rgba(0, 0, 0, 0.022);
}
.head.custom {
  background: #f7f8fa;
}
.head.custom:hover {
  background: #f2f3f6;
}
.head:last-child {
  border-bottom: none;
}
.head.off .head-label,
.head.muted .head-label {
  opacity: 0.42;
}
.head-label {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.head-acts {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
}
.head-act {
  width: 19px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  color: var(--text-2);
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.head-act:hover {
  background: var(--hover);
  color: var(--text-1);
}
.head-act.on {
  color: var(--accent);
  background: var(--accent-10);
}
.head.locked .head-act.on {
  color: var(--amber);
  background: var(--amber-tint);
}
.head-act.danger:hover {
  color: var(--danger);
  background: var(--red-tint);
}
.tl-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: auto;
  position: relative;
}
.tl-scroll::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
.tl-scroll::-webkit-scrollbar-corner {
  background: transparent;
}
.tl-scroll::-webkit-scrollbar-thumb {
  background: var(--scrollbar);
  border-radius: 4px;
  border: 2px solid var(--bg-panel);
}
.tl-scroll::-webkit-scrollbar-track {
  background: transparent;
}
.tl-content {
  position: relative;
  height: 246px;
}
.ruler {
  position: relative;
  height: 26px;
  border-bottom: 1px solid var(--line-soft);
  background: var(--bg-panel);
  cursor: pointer;
  touch-action: none;
  z-index: 1;
}
.tick {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px solid rgba(0, 0, 0, 0.1);
  pointer-events: none;
}
.tick-label {
  position: absolute;
  left: 8px;
  top: 5px;
  font-size: 10px;
  font-weight: 450;
  line-height: 1.2;
  color: var(--text-3);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.tick-minor {
  position: absolute;
  bottom: 0;
  height: 5px;
  width: 0;
  border-left: 1px solid rgba(0, 0, 0, 0.12);
  pointer-events: none;
}
.gridline {
  position: absolute;
  top: 26px;
  bottom: 0;
  width: 0;
  border-left: 1px solid rgba(0, 0, 0, 0.045);
  pointer-events: none;
  z-index: 0;
}
.lanes {
  position: relative;
  z-index: 1;
  touch-action: none;
  cursor: default;
}
.lane {
  position: relative;
  height: 44px;
  border-bottom: 1px solid var(--line-soft);
}
.lane:last-child {
  border-bottom: none;
}
.lane.lane-locked {
  background: repeating-linear-gradient(
    -45deg,
    rgba(0, 0, 0, 0.016) 0,
    rgba(0, 0, 0, 0.016) 6px,
    transparent 6px,
    transparent 12px
  );
}
.lane.lane-off {
  background: rgba(0, 0, 0, 0.024);
}
.lane.lane-dropping {
  background: rgba(0, 113, 227, 0.055);
  box-shadow: inset 0 0 0 1px var(--accent-30);
}
.lane-ph {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  color: rgba(0, 0, 0, 0.18);
  pointer-events: none;
  white-space: nowrap;
}
.clip {
  position: absolute;
  top: 4px;
  height: 36px;
  border-radius: var(--radius-clip);
  overflow: hidden;
  background: var(--clip-video-bg);
  cursor: grab;
  touch-action: none;
  box-shadow: inset 0 0 0 1px var(--clip-video-ring);
  transition: box-shadow 0.12s ease;
}
.clip:active {
  cursor: grabbing;
}
.clip:hover:not(.locked):not(.selected) {
  box-shadow:
    inset 0 0 0 1px var(--clip-video-ring),
    0 0 0 1px var(--accent-30);
}
.clip.locked {
  cursor: default;
}
.clip.track-hidden {
  opacity: 0.38;
}
.clip.selected {
  z-index: 2;
  box-shadow: 0 0 0 2px var(--accent);
}
.clip.dragging {
  opacity: 0.94;
  z-index: 4;
  box-shadow:
    0 0 0 2px var(--accent),
    0 8px 18px rgba(0, 0, 0, 0.2);
  cursor: grabbing;
}
.clip.trimming {
  box-shadow: 0 0 0 2px var(--accent);
  cursor: ew-resize;
}
.marquee {
  position: absolute;
  z-index: 4;
  border: 1px solid var(--accent);
  border-radius: 3px;
  background: var(--accent-10);
  pointer-events: none;
}
.clip-text {
  background: var(--clip-text-bg);
  color: var(--clip-text-fg);
}
.clip-sticker {
  background: #eef0f4;
}
.clip-audio {
  background: var(--clip-audio-bg);
  color: var(--clip-audio-fg);
}
.c-strip {
  position: absolute;
  inset: 0;
  display: flex;
}
.c-frame {
  flex: none;
  height: 100%;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-right: 1px solid rgba(0, 0, 0, 0.1);
  background: var(--clip-video-bg);
}
.c-frame :deep(.clip-thumb) {
  display: block;
  width: 100%;
  height: 100%;
}
.c-label {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 9px 6px 3px;
  font-size: 10px;
  line-height: 1.2;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
  background: linear-gradient(to top, rgba(0, 0, 0, 0.46), transparent);
  pointer-events: none;
}
.c-glyph {
  position: absolute;
  left: 7px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12.5px;
  font-weight: 700;
  color: rgba(0, 0, 0, 0.5);
  display: inline-flex;
  pointer-events: none;
}
.c-inline-name {
  position: absolute;
  left: 24px;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 11px;
  color: var(--clip-text-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}
.clip-sticker .c-glyph {
  left: 8px;
  color: #8a7448;
}
.clip-sticker .c-inline-name {
  color: var(--text-1);
}
.c-wave {
  position: absolute;
  left: 0;
  right: 0;
  top: 14px;
  bottom: 0;
  width: 100%;
  height: calc(100% - 15px);
  opacity: 0.82;
  pointer-events: none;
}
.c-wave rect {
  fill: var(--clip-audio-wave);
}
.c-audio-name {
  position: absolute;
  left: 6px;
  right: 6px;
  top: 3px;
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  line-height: 1.2;
  font-weight: 500;
  color: var(--clip-audio-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  z-index: 1;
}
.clip.narrow .c-label,
.clip.narrow .c-inline-name,
.clip.narrow .c-audio-name {
  display: none;
}
.clip.narrow .c-glyph {
  left: 50%;
  transform: translate(-50%, -50%);
}
.c-trans {
  position: absolute;
  left: 3px;
  top: 3px;
  z-index: 1;
  width: 14px;
  height: 14px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.78);
  color: #565a63;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  backdrop-filter: blur(4px);
  pointer-events: none;
}
.c-speed {
  position: absolute;
  right: 3px;
  top: 3px;
  z-index: 1;
  padding: 0 4px;
  height: 14px;
  line-height: 14px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 9px;
  pointer-events: none;
}
.c-kf {
  position: absolute;
  bottom: 3px;
  width: 5px;
  height: 5px;
  margin-left: -2.5px;
  background: #ffe066;
  border: 1px solid rgba(0, 0, 0, 0.4);
  transform: rotate(45deg);
  pointer-events: none;
  z-index: 1;
}
.trim-handle {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 8px;
  z-index: 3;
  cursor: ew-resize;
  background: rgba(255, 255, 255, 0.01);
  opacity: 0;
  transition: opacity 0.1s;
}
.clip:hover .trim-handle,
.clip.selected .trim-handle,
.clip.trimming .trim-handle {
  opacity: 1;
}
.trim-handle.h-l {
  left: 0;
}
.trim-handle.h-r {
  right: 0;
}
.trim-handle::after {
  content: "";
  position: absolute;
  top: 50%;
  width: 4px;
  height: 18px;
  margin-top: -9px;
  border-radius: 2px;
  background: #fff;
  box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.32), 0 1px 3px rgba(0, 0, 0, 0.25);
}
.trim-handle.h-l::after {
  left: 1px;
}
.trim-handle.h-r::after {
  right: 1px;
}
.clip.selected .trim-handle::after {
  background: #fff;
  box-shadow: 0 0 0 1.5px var(--accent);
}
.playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  pointer-events: none;
  z-index: 5;
}
.ph-handle {
  position: absolute;
  top: 2px;
  left: -5.5px;
  width: 11px;
  height: 15px;
  border-radius: 3px;
  background: var(--playhead);
  z-index: 1;
}
.ph-handle::before,
.ph-handle::after {
  content: "";
  position: absolute;
  top: 4px;
  bottom: 4px;
  width: 1.5px;
  background: #fff;
  border-radius: 1px;
}
.ph-handle::before {
  left: 3px;
}
.ph-handle::after {
  right: 3px;
}
.ph-line {
  position: absolute;
  top: 15px;
  bottom: 0;
  left: -0.5px;
  width: 1px;
  background: var(--playhead);
}
.snapline {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--accent);
  pointer-events: none;
  z-index: 4;
}
.dropline {
  position: absolute;
  top: 26px;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--accent);
  pointer-events: none;
  z-index: 6;
}
.dropline-badge {
  position: absolute;
  top: 3px;
  left: 50%;
  transform: translateX(-50%);
  height: 16px;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--accent);
  color: #fff;
  font-size: 9px;
  line-height: 16px;
  font-weight: 600;
  white-space: nowrap;
}
.trim-tip-fixed {
  position: fixed;
  z-index: 150;
  transform: translate(-50%, -100%);
  padding: 4px 8px;
  border-radius: 6px;
  background: var(--toast-bg);
  color: var(--toast-fg);
  font-size: 11px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  white-space: nowrap;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.2);
}
.tl-empty {
  position: absolute;
  left: 0;
  right: 0;
  top: 26px;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--text-3);
  pointer-events: none;
}

/* 右键菜单 */
.ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 120;
}
.ctx-menu {
  position: fixed;
  z-index: 121;
  min-width: 172px;
  padding: 5px;
  border-radius: 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--line);
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  gap: 1px;
  animation: popIn 0.12s var(--ease);
}
.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 28px;
  padding: 0 9px;
  border-radius: 6px;
  font-size: 12.5px;
  color: var(--text-1);
  text-align: left;
  transition: background 0.12s;
}
.ctx-item:hover {
  background: var(--hover);
}
.ctx-item.danger {
  color: var(--danger);
}
.ctx-item.danger:hover {
  background: var(--red-tint);
}
.ctx-div {
  height: 1px;
  margin: 4px 6px;
  background: var(--line-soft);
}
</style>

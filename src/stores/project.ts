import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import {
  FPS,
  MEDIA_LIBRARY,
  STICKER_GROUPS,
  TEMPLATES,
  TRACKS,
  buildDemoClips,
  clipPropAt,
  defaultTextFor,
  formatTimecode,
  hasMediaSource,
  isBaseTrack,
  makeTrack,
  roundFrame,
  trackNumber,
  transitionIdOf,
  transitionName,
  type Clip,
  type KeyProp,
  type Keyframe,
  type MediaAsset,
  type PanelTab,
  type TrackDef,
  type TrackId
} from '@/domain'
import { inTauri, mediaUrl } from '@/ui/fsNav'

export type BgMode = 'blur' | 'solid' | 'black'
export type FitMode = 'fill' | 'fit'

const STORAGE_KEY = 'ridge-reel.project.v3'
const HISTORY_LIMIT = 60

interface PersistedProject {
  projectName: string
  templateId: string | null
  clips: Clip[]
  tracks?: TrackDef[]
  bgMode: BgMode
  fit: FitMode
  trackHidden?: Partial<Record<TrackId, boolean>>
  trackMuted?: Partial<Record<TrackId, boolean>>
  trackLocked?: Partial<Record<TrackId, boolean>>
}

interface ClipClipboard {
  clips: Clip[]
  baseStart: number
}

function defaultTracks(): TrackDef[] {
  return TRACKS.map((t) => ({ ...t }))
}

/** 空白轨随内容统一排序：保持保存时的上下顺序，缺失的基础轨补到末尾 */
function normalizeTracks(input: unknown, clips: Clip[]): TrackDef[] {
  const out: TrackDef[] = []
  const seen = new Set<TrackId>()
  const push = (id: TrackId) => {
    if (!id || seen.has(id)) return
    seen.add(id)
    const base = TRACKS.find((t) => t.id === id)
    out.push(base ? { ...base } : makeTrack('free', id))
  }
  if (Array.isArray(input)) {
    for (const raw of input as TrackDef[]) {
      if (raw && typeof raw.id === 'string') push(raw.id)
    }
  }
  for (const b of TRACKS) push(b.id)
  for (const c of clips) if (c && typeof c.track === 'string') push(c.track)
  return out
}

function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`
}

function defaultProjectName(): string {
  const d = new Date()
  return `${d.getMonth() + 1}月${d.getDate()}日 · 山野`
}

function isCustomMediaUrl(url?: string): boolean {
  return Boolean(url && (url.startsWith('http://ridgereel.localhost') || url.startsWith('ridgereel://')))
}

function isSessionClip(c: Clip): boolean {
  return Boolean(
    c.src?.startsWith('blob:') ||
      c.videoSrc?.startsWith('blob:') ||
      c.audioSrc?.startsWith('blob:') ||
      isCustomMediaUrl(c.src) ||
      isCustomMediaUrl(c.videoSrc) ||
      isCustomMediaUrl(c.audioSrc)
  )
}

const VIDEO_FALLBACK_POSTER =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b6f62"/><stop offset="1" stop-color="#2f3d35"/></linearGradient></defs><rect width="320" height="320" fill="url(#g)"/><circle cx="160" cy="160" r="38" fill="rgba(0,0,0,.35)"/><path d="M150 140l38 20-38 20z" fill="#fff"/></svg>`
  )

function loadPersisted(): PersistedProject | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as PersistedProject
    if (!p || !Array.isArray(p.clips)) return null
    // 本地导入 / 录音使用 object URL，刷新后已失效，加载时剔除
    p.clips = p.clips.filter((c) => !isSessionClip(c))
    return p
  } catch {
    return null
  }
}

function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '') || '本地素材'
}

function emptyTrackMap(tracks: TrackDef[]): Record<TrackId, boolean> {
  const map: Record<TrackId, boolean> = {}
  for (const t of tracks) map[t.id] = false
  return map
}

function mergeTrackMap(
  base: Record<TrackId, boolean>,
  saved?: Partial<Record<TrackId, boolean>>
): Record<TrackId, boolean> {
  const out: Record<TrackId, boolean> = { ...base }
  for (const [id, v] of Object.entries(saved ?? {})) out[id] = Boolean(v)
  return out
}

function probeVideo(url: string, cors = false): Promise<{ duration: number; poster?: string }> {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    if (cors) v.crossOrigin = 'anonymous'
    v.preload = 'auto'
    v.muted = true
    v.playsInline = true
    let done = false
    const finish = (duration: number, poster?: string) => {
      if (done) return
      done = true
      v.removeAttribute('src')
      v.load()
      resolve({ duration, poster })
    }
    const timer = setTimeout(() => finish(5), 4000)
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration * 10) / 10 : 5
      const grab = () => {
        try {
          const w = 480
          const h = Math.max(1, Math.round((v.videoHeight / Math.max(1, v.videoWidth)) * w))
          const cv = document.createElement('canvas')
          cv.width = w
          cv.height = h
          cv.getContext('2d')?.drawImage(v, 0, 0, w, h)
          clearTimeout(timer)
          finish(dur, cv.toDataURL('image/jpeg', 0.8))
        } catch {
          clearTimeout(timer)
          finish(dur)
        }
      }
      v.onseeked = grab
      try {
        v.currentTime = Math.min(0.1, dur / 2)
      } catch {
        clearTimeout(timer)
        finish(dur)
      }
    }
    v.onerror = () => {
      clearTimeout(timer)
      finish(5)
    }
    v.src = url
  })
}

export const useProjectStore = defineStore('project', () => {
  const saved = loadPersisted()

  /* ---------- 工程数据（单一工程，自动保存到 localStorage） ---------- */
  const initialClips = saved ? saved.clips : buildDemoClips()
  const projectName = ref(saved?.projectName ?? '12月27日 · 八分山')
  const templateId = ref<string | null>(saved?.templateId ?? 'morning')
  const clips = ref<Clip[]>(initialClips)
  const tracks = ref<TrackDef[]>(normalizeTracks(saved?.tracks, initialClips))
  const bgMode = ref<BgMode>(saved?.bgMode ?? 'blur')
  const fit = ref<FitMode>(saved?.fit ?? 'fill')
  const trackHidden = ref<Record<TrackId, boolean>>(mergeTrackMap(emptyTrackMap(tracks.value), saved?.trackHidden))
  const trackMuted = ref<Record<TrackId, boolean>>(mergeTrackMap(emptyTrackMap(tracks.value), saved?.trackMuted))
  const trackLocked = ref<Record<TrackId, boolean>>(mergeTrackMap(emptyTrackMap(tracks.value), saved?.trackLocked))
  /** 本地导入素材，仅当前会话有效 */
  const importedAssets = ref<MediaAsset[]>([])

  /* ---------- 界面状态 ---------- */
  const selectedId = ref<string | null>(null)
  const selectedIds = ref<string[]>([])
  const activeTab = ref<PanelTab>('media')
  /** 每次新增文字或双击文字片段时递增，检查器据此聚焦输入框 */
  const textFocusTick = ref(0)
  const currentTime = ref(0)
  const playing = ref(false)
  const playDir = ref<1 | -1>(1)
  const pps = ref(12)
  const snap = ref(true)
  const exportOpen = ref(false)
  const exportBusy = ref(false)
  const importPickerOpen = ref(false)
  const newOpen = ref(false)
  const shortcutsOpen = ref(false)
  const previewFull = ref(false)
  const previewMuted = ref(false)
  const previewVolume = ref(80)
  const recording = ref(false)
  const clipboard = ref<ClipClipboard | null>(null)

  const toast = ref<{ id: number; text: string } | null>(null)
  let toastTimer: ReturnType<typeof setTimeout> | undefined

  const undoStack = ref<string[]>([])
  const redoStack = ref<string[]>([])

  /* ---------- 派生 ---------- */
  const duration = computed(() => clips.value.reduce((m, c) => Math.max(m, c.start + c.duration), 0))
  const selectedClip = computed(() => clips.value.find((c) => c.id === selectedId.value) ?? null)
  const currentTemplate = computed(() => TEMPLATES.find((t) => t.id === templateId.value) ?? null)
  const isEmpty = computed(() => clips.value.length === 0)
  const canUndo = computed(() => undoStack.value.length > 0)
  const canRedo = computed(() => redoStack.value.length > 0)
  const timecode = computed(() => formatTimecode(currentTime.value))
  const durationCode = computed(() => formatTimecode(duration.value))
  const mediaAssets = computed<MediaAsset[]>(() => [...MEDIA_LIBRARY, ...importedAssets.value])

  /* ---------- 撤销 / 重做 ---------- */
  let lastEditKey = ''
  let lastEditAt = 0

  function serialize(): string {
    const p: PersistedProject = {
      projectName: projectName.value,
      templateId: templateId.value,
      clips: clips.value,
      tracks: tracks.value,
      bgMode: bgMode.value,
      fit: fit.value,
      trackHidden: trackHidden.value,
      trackMuted: trackMuted.value,
      trackLocked: trackLocked.value
    }
    return JSON.stringify(p)
  }

  function restore(json: string): void {
    const p = JSON.parse(json) as PersistedProject
    projectName.value = p.projectName
    templateId.value = p.templateId
    clips.value = p.clips
    tracks.value = normalizeTracks(p.tracks, p.clips)
    bgMode.value = p.bgMode
    fit.value = p.fit
    trackHidden.value = mergeTrackMap(emptyTrackMap(tracks.value), p.trackHidden)
    trackMuted.value = mergeTrackMap(emptyTrackMap(tracks.value), p.trackMuted)
    trackLocked.value = mergeTrackMap(emptyTrackMap(tracks.value), p.trackLocked)
    if (selectedId.value && !clips.value.some((c) => c.id === selectedId.value)) selectedId.value = null
    const alive = new Set(clips.value.map((c) => c.id))
    selectedIds.value = selectedIds.value.filter((id) => alive.has(id))
    if (!selectedId.value && selectedIds.value.length) selectedId.value = selectedIds.value[selectedIds.value.length - 1]
    if (currentTime.value > duration.value) currentTime.value = 0
    lastEditKey = ''
  }

  function pushUndo(): void {
    undoStack.value.push(serialize())
    if (undoStack.value.length > HISTORY_LIMIT) undoStack.value.shift()
    redoStack.value = []
    lastEditKey = ''
  }

  function commit(fn: () => void): void {
    pushUndo()
    fn()
  }

  function undo(): void {
    const s = undoStack.value.pop()
    if (!s) return
    redoStack.value.push(serialize())
    restore(s)
  }

  function redo(): void {
    const s = redoStack.value.pop()
    if (!s) return
    undoStack.value.push(serialize())
    restore(s)
  }

  /* ---------- 提示 ---------- */
  function showToast(text: string): void {
    if (toastTimer) clearTimeout(toastTimer)
    toast.value = { id: Date.now(), text }
    toastTimer = setTimeout(() => {
      toast.value = null
    }, 2600)
  }

  /* ---------- 界面控制 ---------- */
  function setTab(tab: PanelTab): void {
    activeTab.value = tab
  }

  function setSelection(ids: string[], primary?: string | null): void {
    const alive = new Set(clips.value.map((c) => c.id))
    const next = [...new Set(ids)].filter((id) => alive.has(id))
    selectedIds.value = next
    if (primary && next.includes(primary)) selectedId.value = primary
    else if (selectedId.value && next.includes(selectedId.value)) {
      /* 主片段仍在选区中则保留 */
    } else selectedId.value = next[next.length - 1] ?? null
  }

  function selectClip(id: string | null, additive = false): void {
    if (id === null) {
      selectedId.value = null
      selectedIds.value = []
      return
    }
    if (!clips.value.some((c) => c.id === id)) return
    if (!additive) {
      setSelection([id], id)
      return
    }
    const has = selectedIds.value.includes(id)
    if (has) {
      const next = selectedIds.value.filter((x) => x !== id)
      selectedIds.value = next
      if (selectedId.value === id) selectedId.value = next[next.length - 1] ?? null
    } else {
      selectedIds.value = [...selectedIds.value, id]
      selectedId.value = id
    }
  }

  function selectAll(): void {
    const ids = clips.value.map((c) => c.id)
    if (!ids.length) return
    setSelection(ids, selectedId.value && ids.includes(selectedId.value) ? selectedId.value : ids[ids.length - 1])
  }

  function clearSelection(): void {
    selectedId.value = null
    selectedIds.value = []
  }

  function seek(t: number): void {
    currentTime.value = Math.min(Math.max(0, t), duration.value)
  }

  function tick(dt: number): void {
    if (!playing.value) return
    const next = currentTime.value + dt * playDir.value
    if (playDir.value > 0 && next >= duration.value) {
      currentTime.value = duration.value
      playing.value = false
    } else if (playDir.value < 0 && next <= 0) {
      currentTime.value = 0
      playing.value = false
    } else {
      currentTime.value = Math.max(0, next)
    }
  }

  function pause(): void {
    playing.value = false
  }

  function togglePlay(): void {
    if (isEmpty.value) return
    if (playing.value) {
      playing.value = false
      return
    }
    playDir.value = 1
    if (currentTime.value >= duration.value - 1 / FPS) currentTime.value = 0
    playing.value = true
  }

  function playForward(): void {
    if (isEmpty.value) return
    if (currentTime.value >= duration.value - 1 / FPS) currentTime.value = 0
    playDir.value = 1
    playing.value = true
  }

  function playBackward(): void {
    if (isEmpty.value) return
    if (currentTime.value <= 1 / FPS) currentTime.value = duration.value
    playDir.value = -1
    playing.value = true
  }

  function stop(): void {
    playing.value = false
  }

  function editPoints(): number[] {
    const set = new Set<number>([0, roundFrame(duration.value)])
    for (const c of clips.value) {
      set.add(roundFrame(c.start))
      set.add(roundFrame(c.start + c.duration))
    }
    return [...set].sort((a, b) => a - b)
  }

  function prevEditPoint(): void {
    const pts = editPoints().filter((t) => t < currentTime.value - 1 / FPS)
    if (pts.length) seek(pts[pts.length - 1])
    else seek(0)
  }

  function nextEditPoint(): void {
    const pts = editPoints().filter((t) => t > currentTime.value + 1 / FPS)
    if (pts.length) seek(pts[0])
    else seek(duration.value)
  }

  function openShortcuts(): void {
    shortcutsOpen.value = true
  }

  function closeShortcuts(): void {
    shortcutsOpen.value = false
  }

  function togglePreviewFull(): void {
    if (isEmpty.value) return
    previewFull.value = !previewFull.value
  }

  function togglePreviewMute(): void {
    previewMuted.value = !previewMuted.value
  }

  /* ---------- 片段属性编辑（带撤销合并） ---------- */
  function touchUndo(id: string, key: string): void {
    const now = performance.now()
    const k = `${id}:${key}`
    if (lastEditKey !== k || now - lastEditAt > 650) {
      pushUndo()
      redoStack.value = []
    }
    lastEditKey = k
    lastEditAt = now
  }

  function editClip(id: string, key: string, fn: (clip: Clip) => void): void {
    const c = clips.value.find((x) => x.id === id)
    if (!c) return
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    touchUndo(id, key)
    fn(c)
  }

  function editSelected(key: string, fn: (clip: Clip) => void): void {
    const c = selectedClip.value
    if (!c) return
    editClip(c.id, key, fn)
  }

  function upsertKeyframe(c: Clip, prop: KeyProp, t: number, v: number): void {
    const list: Keyframe[] = c.keys?.[prop] ? c.keys[prop]!.map((k) => ({ ...k })) : []
    const idx = list.findIndex((k) => Math.abs(k.t - t) < 1 / (FPS * 2))
    if (idx >= 0) list[idx].v = v
    else list.push({ t, v })
    list.sort((a, b) => a.t - b.t)
    c.keys = { ...(c.keys ?? {}), [prop]: list }
  }

  const KEY_PROPS: KeyProp[] = ['x', 'y', 'scale', 'rotate', 'opacity']

  /** 修改选中片段属性：已有关键帧的属性写入当前播放头关键帧，否则写静态值 */
  function setClipProp(id: string, prop: string, value: number | string | boolean): void {
    const c = clips.value.find((x) => x.id === id)
    if (!c) return
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    touchUndo(id, prop)
    if ((KEY_PROPS as string[]).includes(prop)) {
      const p = prop as KeyProp
      const list = c.keys?.[p]
      if (list && list.length) {
        const local = roundFrame(Math.max(0, Math.min(c.duration, currentTime.value - c.start)))
        upsertKeyframe(c, p, local, value as number)
        return
      }
    }
    ;(c as unknown as Record<string, unknown>)[prop] = value
  }

  function setSelectedProp(prop: string, value: number | string | boolean): void {
    const c = selectedClip.value
    if (c) setClipProp(c.id, prop, value)
  }

  function toggleKeyframe(prop: KeyProp): void {
    const c = selectedClip.value
    if (!c) {
      showToast('先选一个片段')
      return
    }
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    const local = roundFrame(Math.max(0, Math.min(c.duration, currentTime.value - c.start)))
    const list = c.keys?.[prop] ? c.keys[prop]!.map((k) => ({ ...k })) : []
    const idx = list.findIndex((k) => Math.abs(k.t - local) < 1 / (FPS * 2))
    commit(() => {
      if (idx >= 0) {
        list.splice(idx, 1)
        const next = { ...(c.keys ?? {}) }
        if (list.length) next[prop] = list
        else delete next[prop]
        c.keys = Object.keys(next).length ? next : undefined
      } else {
        list.push({ t: local, v: clipPropAt(c, prop, local) })
        list.sort((a, b) => a.t - b.t)
        c.keys = { ...(c.keys ?? {}), [prop]: list }
      }
    })
    showToast(idx >= 0 ? '已删除关键帧' : `已在 ${formatTimecode(currentTime.value)} 添加关键帧`)
  }

  function clearKeyframes(): void {
    const c = selectedClip.value
    if (!c || !c.keys) return
    commit(() => {
      c.keys = undefined
    })
    showToast('已清除该片段全部关键帧')
  }

  /* ---------- 模板 ---------- */
  function applyTemplate(id: string, silent = false): void {
    const tpl = TEMPLATES.find((t) => t.id === id)
    if (!tpl) return
    const trans = transitionIdOf(tpl.transition)
    commit(() => {
      templateId.value = id
      const main = clips.value.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
      main.forEach((c, i) => {
        c.filter = tpl.filter
        if (i > 0) {
          c.transition = trans
          c.transitionDur = 0.4
        }
      })
      const music = clips.value.find((c) => c.track === 'A1')
      const mainEnd = main.reduce((m, c) => Math.max(m, c.start + c.duration), 0)
      const total = mainEnd || duration.value
      if (music) {
        music.name = tpl.music
      } else if (total > 0) {
        clips.value.push({
          id: uid('music'),
          track: 'A1',
          kind: 'audio',
          start: 0,
          duration: roundFrame(total),
          name: tpl.music,
          volume: 30,
          fadeIn: 0.5,
          fadeOut: 1
        })
      }
      if (total > 0) {
        tpl.sfx.forEach((name, i) => {
          if (clips.value.some((c) => c.track === 'A2' && c.name === name)) return
          const dur = name === 'whoosh' ? 0.6 : name === '快门' ? 0.4 : 1.4
          clips.value.push({
            id: uid('sfx'),
            track: 'A2',
            kind: 'sfx',
            start: i === 0 ? roundFrame(Math.min(0.3, Math.max(0, total - 0.2))) : roundFrame(Math.max(0, total - 1.2)),
            duration: dur,
            name,
            volume: 70
          })
        })
        const sticker = tpl.stickers[0]
        if (sticker && !clips.value.some((c) => c.track === 'V2' && c.kind === 'sticker' && c.name === sticker)) {
          const meta = STICKER_GROUPS.flatMap((g) => g.items).find((i) => i.name === sticker)
          clips.value.push({
            id: uid('sticker'),
            track: 'V2',
            kind: 'sticker',
            start: roundFrame(Math.min(total * 0.12, Math.max(0, total - 2))),
            duration: roundFrame(Math.min(3, Math.max(1, total))),
            name: sticker,
            icon: meta?.icon ?? 'Mountain',
            scale: 100,
            opacity: 100
          })
        }
      }
    })
    if (!silent) showToast(`已套用「${tpl.name}」：滤镜、转场、音乐、音效与贴纸 · Ctrl+Z 撤销`)
  }

  function resetTemplateStyle(): void {
    const tpl = currentTemplate.value
    if (!tpl) return
    applyTemplate(tpl.id, true)
    showToast(`已恢复「${tpl.name}」模板默认`)
  }

  /* ---------- 工程设置 ---------- */
  function setBgMode(mode: BgMode): void {
    if (bgMode.value === mode) return
    commit(() => {
      bgMode.value = mode
    })
  }

  function setFit(mode: FitMode): void {
    if (fit.value === mode) return
    commit(() => {
      fit.value = mode
    })
  }

  function renameProject(name: string): void {
    const next = name.trim()
    if (!next || next === projectName.value) return
    commit(() => {
      projectName.value = next
    })
  }

  function resetTrackFlags(): void {
    trackHidden.value = emptyTrackMap(tracks.value)
    trackMuted.value = emptyTrackMap(tracks.value)
    trackLocked.value = emptyTrackMap(tracks.value)
  }

  function toggleTrack(kind: 'hidden' | 'muted' | 'locked', track: TrackId): void {
    if (kind === 'hidden') trackHidden.value[track] = !trackHidden.value[track]
    else if (kind === 'muted') trackMuted.value[track] = !trackMuted.value[track]
    else trackLocked.value[track] = !trackLocked.value[track]
  }

  function trackLabel(id: TrackId): string {
    return tracks.value.find((t) => t.id === id)?.label ?? id
  }

  /** 新建一条空白轨放到最上层；空白轨可以放视频、照片、文字、贴纸、音频与音效 */
  function insertBlankTrack(): TrackId {
    const max = tracks.value.reduce((m, t) => (t.id.startsWith('K') ? Math.max(m, trackNumber(t.id)) : m), 0)
    const id: TrackId = `K${max + 1}`
    tracks.value = [{ id, label: '空白轨', role: 'free', custom: true }, ...tracks.value]
    trackHidden.value[id] = false
    trackMuted.value[id] = false
    trackLocked.value[id] = false
    return id
  }

  function addTrack(): TrackId {
    let id = ''
    commit(() => {
      id = insertBlankTrack()
    })
    showToast('已新增空白轨，视频、文字、音频都能放进去')
    return id
  }

  function removeTrack(id: TrackId): boolean {
    const track = tracks.value.find((t) => t.id === id)
    if (!track || !track.custom || isBaseTrack(id)) return false
    if (clips.value.some((c) => c.track === id)) {
      showToast('该轨道还有片段，先清空再删除')
      return false
    }
    commit(() => {
      tracks.value = tracks.value.filter((t) => t.id !== id)
      delete trackHidden.value[id]
      delete trackMuted.value[id]
      delete trackLocked.value[id]
    })
    showToast('已删除空白轨')
    return true
  }

  function rangeFreeOnTrack(trackId: TrackId, start: number, dur: number): boolean {
    return !clips.value.some(
      (c) => c.track === trackId && start < c.start + c.duration - 0.001 && start + dur > c.start + 0.001
    )
  }

  /** 为面板直接添加的内容找一条空闲轨：同类内容轨 → 空白轨 → 其他空闲轨；都没有时自动新建空白轨 */
  function chooseTrackFor(kind: 'text' | 'sticker' | 'audio' | 'sfx', start: number, dur: number): TrackDef | null {
    const sameCategory = (c: Clip) =>
      kind === 'text'
        ? c.kind === 'text'
        : kind === 'sticker'
          ? c.kind === 'sticker'
          : c.kind === 'audio' || c.kind === 'sfx'
    const usable = tracks.value.filter((t) => !trackLocked.value[t.id])
    const same = usable.filter((t) => clips.value.some((c) => c.track === t.id && sameCategory(c)))
    const hitSame = same.find((t) => rangeFreeOnTrack(t.id, start, dur))
    if (hitSame) return hitSame
    const blank = usable.find((t) => t.role === 'free' && rangeFreeOnTrack(t.id, start, dur))
    if (blank) return blank
    const other = usable.find((t) => t.id !== 'V1' && t.id !== 'A1' && rangeFreeOnTrack(t.id, start, dur))
    return other ?? null
  }

  function ensureBaseTracks(): void {
    tracks.value = defaultTracks()
    resetTrackFlags()
  }

  /* ---------- 新建 / 导入 ---------- */
  function resetToEmpty(): void {
    clips.value = []
    templateId.value = 'morning'
    projectName.value = defaultProjectName()
    bgMode.value = 'blur'
    fit.value = 'fill'
    ensureBaseTracks()
    clearSelection()
    currentTime.value = 0
    playing.value = false
    previewFull.value = false
  }

  function requestNew(): void {
    if (isEmpty.value) {
      resetToEmpty()
      return
    }
    newOpen.value = true
  }

  function cancelNew(): void {
    newOpen.value = false
  }

  function confirmNew(): void {
    newOpen.value = false
    commit(resetToEmpty)
    showToast('已新建空工程')
  }

  function importDemo(): void {
    commit(() => {
      clips.value = buildDemoClips()
      templateId.value = 'morning'
      projectName.value = '12月27日 · 八分山'
      bgMode.value = 'blur'
      fit.value = 'fill'
      ensureBaseTracks()
    })
    clearSelection()
    currentTime.value = 0
    showToast('已导入 6 段素材，已按「清晨出发」自动排好')
  }

  async function importFiles(files: File[]): Promise<void> {
    const next: MediaAsset[] = []
    for (const f of files) {
      if (f.type.startsWith('image/')) {
        const url = URL.createObjectURL(f)
        next.push({ id: uid('local'), name: stripExt(f.name), kind: 'photo', duration: 3, hue: 0, src: url })
      } else if (f.type.startsWith('video/')) {
        const url = URL.createObjectURL(f)
        const info = await probeVideo(url)
        next.push({
          id: uid('local'),
          name: stripExt(f.name),
          kind: 'video',
          duration: info.duration,
          hue: 0,
          src: info.poster,
          videoSrc: url
        })
      }
    }
    if (!next.length) {
      showToast('未找到可导入的视频或照片')
      return
    }
    importedAssets.value.push(...next)
    showToast(`已导入 ${next.length} 个本地素材`)
  }

  /** 通过自绘文件选择器导入本机媒体：自定义协议流式读取，不经过系统“打开”弹窗 */
  async function importPaths(paths: string[]): Promise<void> {
    const next: MediaAsset[] = []
    for (const p of paths) {
      const base = p.split(/[\\/]/).pop() || '本地素材'
      const ext = (base.match(/\.([^.]+)$/)?.[1] ?? '').toLowerCase()
      const url = mediaUrl(p)
      if (['mp4', 'mov', 'm4v', 'webm'].includes(ext)) {
        const info = await probeVideo(url, true)
        next.push({
          id: uid('local'),
          name: stripExt(base),
          kind: 'video',
          duration: info.duration,
          hue: 0,
          src: info.poster ?? VIDEO_FALLBACK_POSTER,
          videoSrc: url
        })
      } else if (['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'].includes(ext)) {
        next.push({ id: uid('local'), name: stripExt(base), kind: 'photo', duration: 3, hue: 0, src: url })
      }
    }
    if (!next.length) {
      showToast('未找到可导入的视频或照片')
      return
    }
    importedAssets.value.push(...next)
    showToast(`已导入 ${next.length} 个本地素材`)
  }

  /* ---------- 片段操作 ---------- */
  function applyFilter(filterId: string): void {
    const c = selectedClip.value
    if (!c || (c.kind !== 'video' && c.kind !== 'photo' && c.kind !== 'sticker')) {
      showToast('先选一个片段')
      return
    }
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    commit(() => {
      c.filter = filterId
    })
  }

  function splitClipInPlace(c: Clip, t: number): Clip {
    const local = t - c.start
    const right: Clip = {
      ...c,
      id: uid('clip'),
      start: t,
      duration: c.start + c.duration - t
    }
    if (hasMediaSource(c)) {
      const speed = c.speed ?? 1
      const srcStart = c.sourceStart ?? 0
      c.sourceTotal = c.sourceTotal ?? srcStart + c.duration * speed
      right.sourceStart = srcStart + local * speed
      right.sourceTotal = c.sourceTotal
    }
    if (c.keys) {
      const leftKeys: Partial<Record<KeyProp, Keyframe[]>> = {}
      const rightKeys: Partial<Record<KeyProp, Keyframe[]>> = {}
      for (const p of Object.keys(c.keys) as KeyProp[]) {
        const list = c.keys[p] ?? []
        const l = list.filter((k) => k.t < local)
        const r = list.filter((k) => k.t >= local).map((k) => ({ t: k.t - local, v: k.v }))
        if (l.length) leftKeys[p] = l
        if (r.length) rightKeys[p] = r
      }
      c.keys = Object.keys(leftKeys).length ? leftKeys : undefined
      right.keys = Object.keys(rightKeys).length ? rightKeys : undefined
    }
    c.duration = local
    const idx = clips.value.findIndex((x) => x.id === c.id)
    clips.value.splice(idx + 1, 0, right)
    return right
  }

  function splitAtPlayhead(): void {
    if (isEmpty.value) {
      showToast('当前工程没有片段')
      return
    }
    const t = roundFrame(currentTime.value)
    const canSplit = (c: Clip) =>
      !trackLocked.value[c.track] && t > c.start + 0.05 && t < c.start + c.duration - 0.05
    const sel = selectedList()
    let targets: Clip[]
    if (sel.length) {
      if (sel.every((c) => trackLocked.value[c.track])) {
        showToast('轨道已锁定，先解锁再分割')
        return
      }
      targets = sel.filter(canSplit)
      if (!targets.length) {
        showToast('把播放头移到选中片段中间再分割')
        return
      }
    } else {
      targets = clips.value.filter(canSplit)
      if (!targets.length) {
        showToast('把播放头移到片段中间再分割')
        return
      }
    }
    const rights: string[] = []
    commit(() => {
      for (const c of targets) rights.push(splitClipInPlace(c, t).id)
    })
    setSelection(rights)
    showToast(targets.length === 1 ? `已在 ${formatTimecode(t)} 分割「${targets[0].name}」` : `已在 ${formatTimecode(t)} 分割 ${targets.length} 个片段`)
  }

  function ensureSelected(action: string): Clip | null {
    const c = selectedClip.value
    if (!c) {
      showToast(`先选一个片段再${action}`)
      return null
    }
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return null
    }
    return c
  }

  function selectedList(): Clip[] {
    const ids = selectedIds.value.length ? selectedIds.value : selectedId.value ? [selectedId.value] : []
    return ids.map((id) => clips.value.find((c) => c.id === id)).filter((c): c is Clip => Boolean(c))
  }

  function deleteSelected(): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选片段再删除')
      return
    }
    const removable = sel.filter((c) => !trackLocked.value[c.track])
    if (!removable.length) {
      showToast('轨道已锁定，先解锁再删除')
      return
    }
    const set = new Set(removable.map((c) => c.id))
    commit(() => {
      clips.value = clips.value.filter((x) => !set.has(x.id))
    })
    setSelection(selectedIds.value.filter((id) => !set.has(id)))
    showToast(removable.length === 1 ? `已删除「${removable[0].name}」` : `已删除 ${removable.length} 个片段`)
  }

  function rippleDeleteSelected(): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选片段再波纹删除')
      return
    }
    const removable = sel.filter((c) => !trackLocked.value[c.track])
    if (!removable.length) {
      showToast('轨道已锁定，先解锁再删除')
      return
    }
    const set = new Set(removable.map((c) => c.id))
    const removedByTrack = new Map<TrackId, Clip[]>()
    for (const r of removable) {
      const list = removedByTrack.get(r.track) ?? []
      list.push(r)
      removedByTrack.set(r.track, list)
    }
    commit(() => {
      clips.value = clips.value
        .filter((c) => !set.has(c.id))
        .map((c) => {
          const list = removedByTrack.get(c.track)
          if (!list) return c
          const shift = list.reduce((sum, r) => (r.start < c.start ? sum + r.duration : sum), 0)
          return shift > 0 ? { ...c, start: Math.max(0, roundFrame(c.start - shift)) } : c
        })
    })
    setSelection(selectedIds.value.filter((id) => !set.has(id)))
    showToast(removable.length === 1 ? `已波纹删除「${removable[0].name}」` : `已波纹删除 ${removable.length} 个片段`)
  }

  /** 在轨道上的空档中找离 desired 最近的可放位置（可越过相邻片段重排） */
  function nextFreeStart(track: TrackId, desired: number, dur: number, excludeIds?: Set<string>): number {
    const s = Math.max(0, roundFrame(desired))
    const others = clips.value
      .filter((c) => c.track === track && !(excludeIds && excludeIds.has(c.id)))
      .sort((a, b) => a.start - b.start)
    let cursor = 0
    let best: number | null = null
    let bestDist = Infinity
    const consider = (lo: number, hi: number) => {
      const loF = Math.ceil((lo - 1e-6) * FPS) / FPS
      const hiF = hi === Infinity ? Infinity : Math.floor((hi - dur + 1e-6) * FPS) / FPS
      if (hiF < loF - 1e-6) return
      const cand = Math.min(Math.max(s, loF), hiF)
      if (cand < loF - 1e-6 || cand > hiF + 1e-6) return
      const dist = Math.abs(cand - s)
      if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && best !== null && cand > best)) {
        best = cand
        bestDist = dist
      }
    }
    for (const o of others) {
      consider(cursor, o.start)
      cursor = Math.max(cursor, o.start + o.duration)
    }
    consider(cursor, Infinity)
    return best ?? Math.ceil((cursor - 1e-6) * FPS) / FPS
  }

  function duplicateSelected(): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选一个片段再复制')
      return
    }
    const movable = sel.filter((c) => !trackLocked.value[c.track])
    if (!movable.length) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    const minStart = Math.min(...movable.map((c) => c.start))
    const maxEnd = Math.max(...movable.map((c) => c.start + c.duration))
    const span = roundFrame(maxEnd - minStart)
    const sorted = [...movable].sort((a, b) => a.start - b.start)
    const copies: Clip[] = []
    commit(() => {
      for (const c of sorted) {
        const clone: Clip = { ...(JSON.parse(JSON.stringify(c)) as Clip), id: uid('clip') }
        clone.start = nextFreeStart(clone.track, c.start + span, clone.duration)
        clips.value.push(clone)
        copies.push(clone)
      }
    })
    setSelection(copies.map((c) => c.id))
    showToast(
      copies.length === 1
        ? `已复制「${copies[0].name}」到 ${formatTimecode(copies[0].start)}`
        : `已复制 ${copies.length} 个片段`
    )
  }

  function copySelected(): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选一个片段再复制')
      return
    }
    const data = sel.map((c) => JSON.parse(JSON.stringify(c)) as Clip)
    clipboard.value = { clips: data, baseStart: Math.min(...data.map((c) => c.start)) }
    showToast(
      data.length === 1
        ? `已复制「${data[0].name}」· Ctrl+V 粘贴到播放头`
        : `已复制 ${data.length} 个片段 · Ctrl+V 粘贴到播放头`
    )
  }

  function cutSelected(): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选一个片段再剪切')
      return
    }
    const removable = sel.filter((c) => !trackLocked.value[c.track])
    if (!removable.length) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    const data = removable.map((c) => JSON.parse(JSON.stringify(c)) as Clip)
    clipboard.value = { clips: data, baseStart: Math.min(...data.map((c) => c.start)) }
    const set = new Set(removable.map((c) => c.id))
    commit(() => {
      clips.value = clips.value.filter((x) => !set.has(x.id))
    })
    setSelection(selectedIds.value.filter((id) => !set.has(id)))
    showToast(removable.length === 1 ? `已剪切「${removable[0].name}」· Ctrl+V 粘贴` : `已剪切 ${removable.length} 个片段 · Ctrl+V 粘贴`)
  }

  function pasteAtPlayhead(): void {
    const data = clipboard.value
    if (!data || !data.clips.length) {
      showToast('剪贴板为空：先选中片段按 Ctrl+C')
      return
    }
    const base = roundFrame(currentTime.value)
    const targets = data.clips.filter((src) => tracks.value.some((t) => t.id === src.track) && !trackLocked.value[src.track])
    if (!targets.length) {
      showToast('目标轨道已锁定，先解锁再粘贴')
      return
    }
    const made: Clip[] = []
    commit(() => {
      for (const src of targets) {
        const clone: Clip = { ...(JSON.parse(JSON.stringify(src)) as Clip), id: uid('clip') }
        clone.start = nextFreeStart(src.track, Math.max(0, base + (src.start - data.baseStart)), clone.duration)
        clips.value.push(clone)
        made.push(clone)
      }
    })
    setSelection(made.map((c) => c.id))
    showToast(
      made.length === 1
        ? `已粘贴「${made[0].name}」到 ${formatTimecode(made[0].start)}`
        : `已粘贴 ${made.length} 个片段到 ${formatTimecode(base)}`
    )
  }

  function moveSelectedByFrame(dir: number): void {
    const sel = selectedList()
    if (!sel.length) {
      showToast('先选一个片段再移动')
      return
    }
    const movable = sel.filter((c) => !trackLocked.value[c.track])
    if (!movable.length) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    const step = dir / FPS
    const exclude = new Set(movable.map((c) => c.id))
    const moves: { clip: Clip; next: number }[] = []
    for (const c of movable) {
      const ns = roundFrame(c.start + step)
      if (ns < -1e-6) return
      const hit = clips.value.find(
        (x) =>
          !exclude.has(x.id) &&
          x.track === c.track &&
          ns < x.start + x.duration - 0.001 &&
          ns + c.duration > x.start + 0.001
      )
      if (hit) return
      moves.push({ clip: c, next: Math.max(0, ns) })
    }
    touchUndo(movable[0].id, 'nudge-all')
    for (const m of moves) m.clip.start = m.next
  }

  function trimAtPlayhead(edge: 'start' | 'end'): void {
    const c = ensureSelected('修剪')
    if (!c) return
    const t = roundFrame(currentTime.value)
    const end = c.start + c.duration
    if (t <= c.start + 0.05 || t >= end - 0.05) {
      showToast('把播放头移到片段内部再修剪')
      return
    }
    commit(() => {
      if (edge === 'start') {
        const delta = t - c.start
        if (hasMediaSource(c)) {
          const speed = c.speed ?? 1
          c.sourceTotal = c.sourceTotal ?? (c.sourceStart ?? 0) + c.duration * speed
          c.sourceStart = (c.sourceStart ?? 0) + delta * speed
        }
        c.duration = end - t
        c.start = t
        if (c.keys) {
          const next: Partial<Record<KeyProp, Keyframe[]>> = {}
          for (const p of Object.keys(c.keys) as KeyProp[]) {
            const list = (c.keys[p] ?? []).map((k) => ({ t: k.t - delta, v: k.v })).filter((k) => k.t >= 0)
            if (list.length) next[p] = list
          }
          c.keys = Object.keys(next).length ? next : undefined
        }
      } else {
        c.duration = t - c.start
      }
    })
    showToast(edge === 'start' ? '已按播放头修剪入点 [ ' : '已按播放头修剪出点 ]')
  }

  function addText(template: string, text?: string): void {
    const start = roundFrame(currentTime.value)
    let trackId = chooseTrackFor('text', start, 3)?.id ?? null
    const c: Clip = {
      id: uid('text'),
      track: trackId ?? '',
      kind: 'text',
      start,
      duration: 3,
      name: template,
      text: text ?? defaultTextFor(template),
      template
    }
    commit(() => {
      if (!trackId) {
        trackId = insertBlankTrack()
        c.track = trackId
      }
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    textFocusTick.value++
    showToast(`已在 ${formatTimecode(start)} 添加「${template}」文字`)
  }

  function focusTextEdit(id?: string): void {
    if (id) setSelection([id], id)
    textFocusTick.value++
  }

  function addSticker(item: { name: string; icon: string }): void {
    const start = roundFrame(currentTime.value)
    const dur = 2.5
    let trackId = chooseTrackFor('sticker', start, dur)?.id ?? null
    const c: Clip = {
      id: uid('sticker'),
      track: trackId ?? '',
      kind: 'sticker',
      start,
      duration: dur,
      name: item.name,
      icon: item.icon,
      scale: 100,
      opacity: 100
    }
    commit(() => {
      if (!trackId) {
        trackId = insertBlankTrack()
        c.track = trackId
      }
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    showToast(`已添加贴纸「${item.name}」`)
  }

  function setMusic(item: { name: string; dur: number }): void {
    if (trackLocked.value.A1) {
      showToast('音乐轨已锁定，先解锁再切换音乐')
      return
    }
    const len = Math.max(1, roundFrame(duration.value || item.dur))
    commit(() => {
      const m = clips.value.find((c) => c.track === 'A1')
      if (m) {
        m.name = item.name
        m.duration = Math.max(len, m.duration)
        m.start = 0
        m.sourceStart = 0
        m.sourceTotal = undefined
      } else {
        clips.value.push({
          id: uid('music'),
          track: 'A1',
          kind: 'audio',
          start: 0,
          duration: len,
          name: item.name,
          volume: 30,
          fadeIn: 0.5,
          fadeOut: 1
        })
      }
    })
    showToast(`音乐已换成「${item.name}」`)
  }

  function addSfx(name: string): void {
    const start = roundFrame(currentTime.value)
    const dur = name === 'whoosh' ? 0.6 : name === '快门' ? 0.4 : name === '水花' ? 0.5 : 1.6
    let trackId = chooseTrackFor('sfx', start, dur)?.id ?? null
    const c: Clip = {
      id: uid('sfx'),
      track: trackId ?? '',
      kind: 'sfx',
      start,
      duration: dur,
      name,
      volume: 70
    }
    commit(() => {
      if (!trackId) {
        trackId = insertBlankTrack()
        c.track = trackId
      }
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    showToast(`已添加音效「${name}」· ${formatTimecode(c.start)}`)
  }

  function makeMediaClip(asset: MediaAsset, track: TrackId, start: number): Clip {
    return {
      id: uid('clip'),
      track,
      kind: asset.kind,
      start,
      duration: asset.duration,
      name: asset.name,
      hue: asset.hue,
      src: asset.src,
      videoSrc: asset.videoSrc,
      ...(asset.kind === 'video' ? { sourceStart: 0, sourceTotal: asset.duration } : {}),
      filter: currentTemplate.value?.filter ?? 'yuanpian',
      scale: 100,
      opacity: 100,
      volume: 100
    }
  }

  function appendAsset(asset: MediaAsset): void {
    if (trackLocked.value.V1) {
      showToast('主轨已锁定，先解锁再添加')
      return
    }
    const start = roundFrame(duration.value)
    const c = makeMediaClip(asset, 'V1', start)
    commit(() => {
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    showToast(`已加入主轨：${asset.name}`)
  }

  /** 从素材库拖入时间线：任意未锁定的轨道都可放置，重叠时落到最近的空位 */
  function insertAssetAt(assetId: string, time: number, trackId: TrackId = 'V1'): Clip | null {
    const asset = mediaAssets.value.find((a) => a.id === assetId)
    if (!asset) return null
    if (!tracks.value.some((t) => t.id === trackId)) return null
    if (trackLocked.value[trackId]) {
      showToast('轨道已锁定，先解锁再放入素材')
      return null
    }
    const dur = asset.duration
    const start = nextFreeStart(trackId, Math.max(0, time), dur)
    const c = makeMediaClip(asset, trackId, start)
    commit(() => {
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    const label = trackLabel(trackId)
    showToast(`已放到${label} · ${formatTimecode(start)}：${asset.name}`)
    return c
  }

  function applyTransition(nameOrId: string, dur?: number): void {
    const id = transitionIdOf(nameOrId)
    const main = clips.value.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
    if (!main.length) {
      showToast('主轨还没有视频或照片')
      return
    }
    let target = selectedClip.value && (selectedClip.value.kind === 'video' || selectedClip.value.kind === 'photo') ? selectedClip.value : null
    if (!target) {
      const t = currentTime.value
      target = main.find((c) => c.start > 0.05 && Math.abs(c.start - t) < 0.3) ?? main.find((c) => c.start > 0.05 && t >= c.start && t < c.start + c.duration) ?? null
      if (!target) target = main.find((c) => c.start > 0.05) ?? main[0]
    }
    if (trackLocked.value[target.track]) {
      showToast('主轨已锁定，先解锁再添加转场')
      return
    }
    const d = Math.min(1, Math.max(0.2, dur ?? target.transitionDur ?? 0.4))
    commit(() => {
      target!.transition = id
      target!.transitionDur = d
    })
    if (!selectedId.value) setSelection([target.id], target.id)
    showToast(`已为「${target.name}」添加${transitionName(id)}转场 · ${d.toFixed(1)}s`)
  }

  function setTransitionDur(dur: number): void {
    const target = selectedClip.value
    if (!target || !target.transition) {
      showToast('先选一个已添加转场的片段')
      return
    }
    editClip(target.id, 'transitionDur', (c) => {
      c.transitionDur = Math.min(1, Math.max(0.2, dur))
    })
  }

  function setSpeed(id: string, speed: number): void {
    const c = clips.value.find((x) => x.id === id)
    if (!c) return
    if (trackLocked.value[c.track]) {
      showToast('轨道已锁定，先解锁再编辑')
      return
    }
    if (c.kind !== 'video' && c.kind !== 'audio' && c.kind !== 'sfx') {
      showToast('图片、文字与贴纸片段不支持变速')
      return
    }
    const old = c.speed ?? 1
    if (Math.abs(old - speed) < 0.001) return
    const base = c.duration * old
    let nextDur = roundFrame(Math.max(0.2, base / speed))
    const next = clips.value
      .filter((x) => x.track === c.track && x.id !== c.id && x.start > c.start + 0.001)
      .sort((a, b) => a.start - b.start)[0]
    if (next && c.start + nextDur > next.start - 0.001) {
      nextDur = Math.max(0.2, roundFrame(next.start - c.start))
    }
    commit(() => {
      c.speed = speed
      c.duration = nextDur
    })
    showToast(`已切换为 ${speed}× · 当前时长 ${nextDur.toFixed(2)}s`)
  }

  function generateSubtitles(): void {
    const main = clips.value.filter((c) => c.track === 'V1').sort((a, b) => a.start - b.start)
    if (!main.length) {
      showToast('主轨还没有素材')
      return
    }
    const existing = clips.value.filter((c) => c.kind === 'text')
    const added: Clip[] = []
    for (const m of main) {
      const start = roundFrame(m.start + 0.2)
      if (existing.some((t) => Math.abs(t.start - start) < 0.25)) continue
      const dur = roundFrame(Math.min(3, Math.max(1.2, m.duration - 0.4)))
      const target = chooseTrackFor('text', start, dur)
      added.push({
        id: uid('sub'),
        track: target?.id ?? '',
        kind: 'text',
        start,
        duration: dur,
        name: '字幕',
        text: m.name,
        template: '字幕'
      })
    }
    if (!added.length) {
      showToast('主轨片段都已有字幕')
      return
    }
    commit(() => {
      for (const c of added) {
        if (!c.track) c.track = insertBlankTrack()
        clips.value.push(c)
      }
    })
    showToast(`已按主轨素材生成 ${added.length} 条字幕`)
  }

  /* ---------- 旁白录音 ---------- */
  let mediaRecorder: MediaRecorder | null = null
  let recordStream: MediaStream | null = null
  let recordChunks: Blob[] = []
  let recordStartedAt = 0
  let recordStartTime = 0

  function finalizeRecording(): void {
    if (!recording.value) return
    recording.value = false
    const elapsed = Math.max(0.2, (performance.now() - recordStartedAt) / 1000)
    recordStream?.getTracks().forEach((t) => t.stop())
    const type = recordChunks[0]?.type || 'audio/webm'
    const blob = new Blob(recordChunks, { type })
    recordChunks = []
    mediaRecorder = null
    recordStream = null
    if (!blob.size) {
      showToast('未录到声音')
      return
    }
    const url = URL.createObjectURL(blob)
    const start = roundFrame(recordStartTime)
    const dur = roundFrame(Math.max(0.2, elapsed))
    let trackId = chooseTrackFor('audio', start, dur)?.id ?? null
    const c: Clip = {
      id: uid('rec'),
      track: trackId ?? '',
      kind: 'sfx',
      start,
      duration: dur,
      name: '旁白录音',
      audioSrc: url,
      volume: 100
    }
    commit(() => {
      if (!trackId) {
        trackId = insertBlankTrack()
        c.track = trackId
      }
      clips.value.push(c)
    })
    setSelection([c.id], c.id)
    showToast(`已添加旁白录音 ${dur.toFixed(1)}s`)
  }

  async function toggleRecording(): Promise<void> {
    if (recording.value) {
      stopRecording()
      return
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('当前环境不支持麦克风录音')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      recordStream = stream
      recordChunks = []
      const rec = new MediaRecorder(stream)
      mediaRecorder = rec
      rec.ondataavailable = (e) => {
        if (e.data.size) recordChunks.push(e.data)
      }
      rec.onstop = finalizeRecording
      rec.onerror = () => {
        recording.value = false
        stream.getTracks().forEach((t) => t.stop())
        showToast('录音失败，请检查麦克风')
      }
      recordStartTime = currentTime.value
      recordStartedAt = performance.now()
      rec.start(100)
      recording.value = true
      showToast('开始录音，再次点击“停止”结束（Alt+R）')
    } catch (err) {
      recording.value = false
      showToast(`无法访问麦克风：${err instanceof Error ? err.message : '未授权'}`)
    }
  }

  function stopRecording(): void {
    if (!recording.value) return
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop()
    else finalizeRecording()
  }

  /* ---------- 拖拽撤销钩子：拖动结束才记一步撤销，取消时原样还原 ---------- */
  let dragSnapshot: string | null = null

  function beginClipDrag(): void {
    if (dragSnapshot === null) dragSnapshot = serialize()
  }

  function commitClipDrag(): void {
    if (dragSnapshot === null) return
    const snap = dragSnapshot
    dragSnapshot = null
    undoStack.value.push(snap)
    if (undoStack.value.length > HISTORY_LIMIT) undoStack.value.shift()
    redoStack.value = []
    lastEditKey = ''
  }

  function cancelClipDrag(): void {
    if (dragSnapshot === null) return
    const snap = dragSnapshot
    dragSnapshot = null
    restore(snap)
    lastEditKey = ''
  }

  function endClipDrag(): void {
    dragSnapshot = null
  }

  /* ---------- 弹层 ---------- */
  function openExport(): void {
    if (isEmpty.value) return
    exportOpen.value = true
  }

  function closeExport(): void {
    if (exportBusy.value) return
    exportOpen.value = false
  }

  function openImportPicker(): void {
    if (!inTauri()) {
      showToast('导入本地文件仅在桌面客户端中可用')
      return
    }
    importPickerOpen.value = true
  }

  function closeImportPicker(): void {
    importPickerOpen.value = false
  }

  /* ---------- 自动保存 ---------- */
  watch(
    [clips, tracks, templateId, projectName, bgMode, fit, trackHidden, trackMuted, trackLocked],
    () => {
      try {
        localStorage.setItem(STORAGE_KEY, serialize())
      } catch {
        /* 存储不可用时忽略 */
      }
    },
    { deep: true }
  )

  return {
    // state
    projectName,
    templateId,
    clips,
    tracks,
    importedAssets,
    mediaAssets,
    bgMode,
    fit,
    trackHidden,
    trackMuted,
    trackLocked,
    selectedId,
    selectedIds,
    activeTab,
    textFocusTick,
    currentTime,
    playing,
    playDir,
    pps,
    snap,
    exportOpen,
    exportBusy,
    importPickerOpen,
    newOpen,
    shortcutsOpen,
    previewFull,
    previewMuted,
    previewVolume,
    recording,
    clipboard,
    toast,
    undoStack,
    redoStack,
    // getters
    duration,
    selectedClip,
    currentTemplate,
    isEmpty,
    canUndo,
    canRedo,
    timecode,
    durationCode,
    // actions
    showToast,
    setTab,
    selectClip,
    setSelection,
    selectAll,
    clearSelection,
    seek,
    tick,
    togglePlay,
    playForward,
    playBackward,
    pause,
    stop,
    prevEditPoint,
    nextEditPoint,
    openShortcuts,
    closeShortcuts,
    togglePreviewFull,
    togglePreviewMute,
    editClip,
    editSelected,
    setClipProp,
    setSelectedProp,
    toggleKeyframe,
    clearKeyframes,
    undo,
    redo,
    applyTemplate,
    resetTemplateStyle,
    setBgMode,
    setFit,
    renameProject,
    toggleTrack,
    addTrack,
    removeTrack,
    requestNew,
    cancelNew,
    confirmNew,
    importDemo,
    importFiles,
    importPaths,
    applyFilter,
    splitAtPlayhead,
    deleteSelected,
    rippleDeleteSelected,
    duplicateSelected,
    copySelected,
    cutSelected,
    pasteAtPlayhead,
    moveSelectedByFrame,
    trimAtPlayhead,
    addText,
    focusTextEdit,
    addSticker,
    setMusic,
    addSfx,
    appendAsset,
    insertAssetAt,
    applyTransition,
    setTransitionDur,
    setSpeed,
    generateSubtitles,
    toggleRecording,
    stopRecording,
    beginClipDrag,
    commitClipDrag,
    cancelClipDrag,
    endClipDrag,
    openExport,
    closeExport,
    openImportPicker,
    closeImportPicker
  }
})

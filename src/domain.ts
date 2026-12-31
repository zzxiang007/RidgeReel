/** 轨道标识：基础轨 T1/V2/V1/A1/A2，新增图层为 T2+ / V3+ / A3+ */
export type TrackId = string
export type ClipKind = 'video' | 'photo' | 'text' | 'sticker' | 'audio' | 'sfx'
export type PanelTab = 'media' | 'template' | 'audio' | 'text' | 'sticker' | 'transition' | 'filter'

export const FPS = 30

export type KeyProp = 'x' | 'y' | 'scale' | 'rotate' | 'opacity'

export interface Keyframe {
  /** 相对片段起点的秒数 */
  t: number
  v: number
}

export interface ColorAdjust {
  brightness: number
  contrast: number
  saturation: number
  temperature: number
}

export type TextFont = 'hei' | 'song' | 'kai'
export type TextAlign = 'left' | 'center' | 'right'

export interface Clip {
  id: string
  track: TrackId
  kind: ClipKind
  start: number
  duration: number
  name: string
  /** 预览场景色板序号（演示占位素材） */
  hue?: number
  /** 本地导入素材的静态图 / 视频地址（会话内有效） */
  src?: string
  videoSrc?: string
  /** 录音旁白等会话内音频地址 */
  audioSrc?: string
  /** 原素材入点（秒，1× 计时），修剪 / 分割后保持画面与声音连续 */
  sourceStart?: number
  /** 原素材可用总时长（秒），限制出点最多拉回原长 */
  sourceTotal?: number
  filter?: string
  scale?: number
  opacity?: number
  x?: number
  y?: number
  rotate?: number
  flipH?: boolean
  flipV?: boolean
  /** 关键帧：时间为相对片段起点秒数 */
  keys?: Partial<Record<KeyProp, Keyframe[]>>
  adjust?: ColorAdjust
  speed?: number
  animIn?: string
  animOut?: string
  animDur?: number
  /** 入场转场：dissolve / black / flash */
  transition?: string
  transitionDur?: number
  volume?: number
  fadeIn?: number
  fadeOut?: number
  muted?: boolean
  /** 贴纸图标名（lucide） */
  icon?: string
  /** 文字内容 */
  text?: string
  /** 文字模板：片名 / 字幕 / 手写 / 徒步数据条 / 片尾 */
  template?: string
  font?: TextFont
  fontSizePx?: number
  stroke?: boolean
  align?: TextAlign
}

export function roundFrame(t: number): number {
  return Math.round(t * FPS) / FPS
}

/** 带时间流的素材（视频 / 音频）按原素材时间轴取帧取声 */
export function hasMediaSource(c: Clip): boolean {
  return c.kind === 'video' || c.kind === 'audio' || c.kind === 'sfx'
}

export function sourceTimeAt(c: Clip, local: number): number {
  return (c.sourceStart ?? 0) + local * (c.speed ?? 1)
}

export function evalKeyframes(list: Keyframe[] | undefined, local: number, fallback: number): number {
  if (!list || !list.length) return fallback
  const first = list[0]
  if (local <= first.t) return first.v
  const last = list[list.length - 1]
  if (local >= last.t) return last.v
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i]
    const b = list[i + 1]
    if (local >= a.t && local <= b.t) {
      const span = b.t - a.t || 1
      return a.v + ((local - a.t) / span) * (b.v - a.v)
    }
  }
  return fallback
}

export function clipPropAt(clip: Clip, prop: KeyProp, local: number): number {
  const base = clip[prop] ?? (prop === 'opacity' || prop === 'scale' ? 100 : 0)
  return evalKeyframes(clip.keys?.[prop], local, base)
}

export interface ClipTransform {
  x: number
  y: number
  scale: number
  rotate: number
  opacity: number
}

export function clipTransformAt(clip: Clip, local: number): ClipTransform {
  return {
    x: clipPropAt(clip, 'x', local),
    y: clipPropAt(clip, 'y', local),
    scale: clipPropAt(clip, 'scale', local),
    rotate: clipPropAt(clip, 'rotate', local),
    opacity: clipPropAt(clip, 'opacity', local)
  }
}

export interface AnimState {
  opacity: number
  dx: number
  dy: number
  scale: number
}

/** 入场 / 出场动画在片段本地时间上的状态（seek 驱动，不依赖 CSS 动画时间轴） */
export function clipAnimAt(clip: Clip, local: number): AnimState {
  const out: AnimState = { opacity: 1, dx: 0, dy: 0, scale: 1 }
  const dur = Math.min(clip.animDur ?? 0.4, clip.duration / 2)
  if (dur <= 0.01) return out
  const ease = (p: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 3)
  if (clip.animIn && clip.animIn !== '无' && local < dur) {
    const p = ease(local / dur)
    if (clip.animIn === '淡入') out.opacity *= p
    else if (clip.animIn === '放大') out.scale *= 1.18 - 0.18 * p
    else if (clip.animIn === '上滑') out.dy += 8 * (1 - p)
    else if (clip.animIn === '下滑') out.dy -= 8 * (1 - p)
    else if (clip.animIn === '右移') out.dx -= 8 * (1 - p)
  }
  const tail = clip.duration - local
  if (clip.animOut && clip.animOut !== '无' && tail < dur) {
    const p = ease(tail / dur)
    if (clip.animOut === '淡出') out.opacity *= p
    else if (clip.animOut === '缩小') out.scale *= 0.86 + 0.14 * p
    else if (clip.animOut === '下滑') out.dy += 8 * (1 - p)
  }
  return out
}

export const FONT_OPTIONS: { value: TextFont; label: string; css: string }[] = [
  { value: 'hei', label: '黑体', css: '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", sans-serif' },
  { value: 'song', label: '宋体', css: '"Songti SC", "SimSun", "Noto Serif SC", serif' },
  { value: 'kai', label: '楷体', css: '"Kaiti SC", "KaiTi", "STKaiti", serif' }
]

export function fontCss(font?: TextFont): string | undefined {
  return FONT_OPTIONS.find((f) => f.value === font)?.css
}

export function defaultFontFor(template?: string): TextFont {
  if (template === '片名' || template === '片尾') return 'song'
  if (template === '手写') return 'kai'
  return 'hei'
}

export function defaultFontSizeFor(clip: Clip): number {
  switch (clip.template) {
    case '片名':
      return 98
    case '手写':
      return 78
    case '徒步数据条':
      return 53
    case '片尾':
      return 73
    default:
      return 62
  }
}

export function defaultStrokeFor(template?: string): boolean {
  return template !== '徒步数据条'
}

/** 预设滤镜 + 逐片段调色参数，合成 CSS filter */
export function clipCssFilter(clip: Clip | null | undefined): string {
  if (!clip) return 'none'
  const parts: string[] = []
  const preset = filterCss(clip.filter)
  if (preset !== 'none') parts.push(preset)
  const a = clip.adjust
  if (a) {
    if (a.brightness) parts.push(`brightness(${(1 + (a.brightness / 100) * 0.6).toFixed(3)})`)
    if (a.contrast) parts.push(`contrast(${(1 + (a.contrast / 100) * 0.6).toFixed(3)})`)
    if (a.saturation) parts.push(`saturate(${(1 + (a.saturation / 100) * 0.8).toFixed(3)})`)
    if (a.temperature > 0) {
      parts.push(`sepia(${((a.temperature / 100) * 0.22).toFixed(3)})`)
      parts.push(`saturate(${(1 + (a.temperature / 100) * 0.12).toFixed(3)})`)
    } else if (a.temperature < 0) {
      parts.push(`saturate(${(1 + (a.temperature / 100) * 0.15).toFixed(3)})`)
      parts.push(`hue-rotate(${((a.temperature / 100) * 12).toFixed(1)}deg)`)
    }
  }
  return parts.length ? parts.join(' ') : 'none'
}

export type TrackRole = 'text' | 'overlay' | 'main' | 'music' | 'sfx' | 'audio' | 'free'

export interface TrackDef {
  id: TrackId
  label: string
  /** 仅作默认命名与兼容旧数据；所有轨道都接受任意类型的片段 */
  role: TrackRole
  /** 用户手动新增的空白轨，可删除（空轨时） */
  custom?: boolean
}

export const TRACKS: TrackDef[] = [
  { id: 'T1', label: '文字', role: 'text' },
  { id: 'V2', label: '叠加', role: 'overlay' },
  { id: 'V1', label: '主轨', role: 'main' },
  { id: 'A1', label: '音乐', role: 'music' },
  { id: 'A2', label: '音效', role: 'sfx' }
]

export function trackNumber(id: TrackId): number {
  const n = Number.parseInt(id.replace(/^\D+/, ''), 10)
  return Number.isFinite(n) ? n : 0
}

export function isTextTrack(id: TrackId): boolean {
  return id.startsWith('T')
}

export function isOverlayTrack(id: TrackId): boolean {
  return /^V\d+$/.test(id) && id !== 'V1'
}

export function isAudioTrack(id: TrackId): boolean {
  return id.startsWith('A')
}

export function isBaseTrack(id: TrackId): boolean {
  return TRACKS.some((t) => t.id === id)
}

export function isBlankTrack(id: TrackId): boolean {
  return id.startsWith('K')
}

export function makeTrack(kind: 'text' | 'overlay' | 'audio' | 'free', id: TrackId): TrackDef {
  if (kind === 'free') return { id, label: '空白轨', role: 'free', custom: true }
  if (kind === 'text') return { id, label: '文字', role: 'text', custom: true }
  if (kind === 'overlay') return { id, label: '叠加', role: 'overlay', custom: true }
  return { id, label: '音频', role: 'audio', custom: true }
}

export function tracksFromIds(ids: TrackId[]): TrackDef[] {
  return ids.map((id) => {
    const base = TRACKS.find((t) => t.id === id)
    if (base) return { ...base }
    if (isTextTrack(id)) return makeTrack('text', id)
    if (isOverlayTrack(id)) return makeTrack('overlay', id)
    if (isAudioTrack(id)) return makeTrack('audio', id)
    return makeTrack('free', id)
  })
}

export interface ScenePalette {
  sky: string
  far: string
  near: string
  sun: string
}

export const SCENES: ScenePalette[] = [
  { sky: '#C9D8E4', far: '#7F97AB', near: '#3F5A52', sun: '#F3D9A4' },
  { sky: '#BFD3C8', far: '#6E8E7C', near: '#2F4A3C', sun: '#E9E2B8' },
  { sky: '#E7B98E', far: '#A5726A', near: '#4A3A3C', sun: '#FFE0A8' },
  { sky: '#D5DBDE', far: '#93A2A8', near: '#56686E', sun: '#F2F4F2' },
  { sky: '#C7D9E0', far: '#7B97A6', near: '#33505A', sun: '#F6E7C1' },
  { sky: '#8E8AA6', far: '#6F6787', near: '#2E2A40', sun: '#F5D6B8' }
]

export function sceneOf(hue?: number): ScenePalette {
  return SCENES[Math.abs(hue ?? 0) % SCENES.length]
}

/* ------------------------------------------------------------------ */
/* 模板                                                                 */
/* ------------------------------------------------------------------ */

export interface TemplateDef {
  id: string
  name: string
  fit: string
  filter: string
  titleClass: 'left' | 'serif' | 'thin' | 'box' | 'bold'
  transition: string
  music: string
  sfx: string[]
  stickers: string[]
  videoDur: number
  photoDur: number
  scene: number
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'morning',
    name: '清晨出发',
    fit: '上午进山 · 轻快',
    filter: 'qingtou',
    titleClass: 'left',
    transition: '叠化',
    music: '木吉他 · 轻快',
    sfx: ['鸟鸣', 'whoosh'],
    stickers: ['太阳', '云', '脚印'],
    videoDur: 3,
    photoDur: 2.5,
    scene: 0
  },
  {
    id: 'forest',
    name: '林间光影',
    fit: '林道树荫 · 文艺',
    filter: 'jiaopian',
    titleClass: 'serif',
    transition: '叠化',
    music: '轻钢琴',
    sfx: ['松涛', '溪水'],
    stickers: ['松树', '山形'],
    videoDur: 4,
    photoDur: 3,
    scene: 1
  },
  {
    id: 'sunset',
    name: '山顶日落',
    fit: '傍晚山顶 · 情绪',
    filter: 'nuanyang',
    titleClass: 'serif',
    transition: '黑场',
    music: '慢节奏氛围',
    sfx: ['山风'],
    stickers: ['太阳', '小旗'],
    videoDur: 3.5,
    photoDur: 3,
    scene: 2
  },
  {
    id: 'mist',
    name: '雨后云雾',
    fit: '阴雨雾天 · 冷调',
    filter: 'chenwu',
    titleClass: 'thin',
    transition: '叠化',
    music: '慢节奏氛围',
    sfx: ['雨声', '溪水'],
    stickers: ['云', '雨滴'],
    videoDur: 3.5,
    photoDur: 3,
    scene: 3
  },
  {
    id: 'xhs',
    name: '小红书 · 日常',
    fit: '照片多 · 记录向',
    filter: 'qingtou',
    titleClass: 'box',
    transition: '叠化',
    music: '木吉他 · 轻快',
    sfx: ['鸟鸣', '快门'],
    stickers: [],
    videoDur: 3,
    photoDur: 3.5,
    scene: 4
  },
  {
    id: 'douyin',
    name: '抖音 · 快剪',
    fit: '15–30 秒 · 快节奏',
    filter: 'yuanpian',
    titleClass: 'bold',
    transition: '闪白',
    music: '木吉他 · 轻快',
    sfx: ['whoosh', '快门'],
    stickers: ['表情', '箭头'],
    videoDur: 2,
    photoDur: 2,
    scene: 5
  },
  {
    id: 'stream',
    name: '溪谷戏水',
    fit: '溪边玩水 · 清凉',
    filter: 'senxi',
    titleClass: 'left',
    transition: '叠化',
    music: '轻钢琴',
    sfx: ['林溪', '水花'],
    stickers: ['水滴', '小鱼'],
    videoDur: 4,
    photoDur: 3,
    scene: 1
  },
  {
    id: 'camp',
    name: '营地暖光',
    fit: '搭帐篷 · 休整记录',
    filter: 'wanxia',
    titleClass: 'serif',
    transition: '黑场',
    music: '乡间阳光 · 轻快',
    sfx: ['微风', '快门'],
    stickers: ['帐篷', '篝火'],
    videoDur: 4,
    photoDur: 3,
    scene: 4
  }
]

/* ------------------------------------------------------------------ */
/* 滤镜 / 转场 / 音频 / 贴纸                                                 */
/* ------------------------------------------------------------------ */

export interface FilterDef {
  id: string
  name: string
  css: string
}

export const FILTERS: FilterDef[] = [
  { id: 'yuanpian', name: '原片', css: 'none' },
  { id: 'qingtou', name: '清透', css: 'saturate(1.06) contrast(1.03)' },
  { id: 'jiaopian', name: '胶片', css: 'sepia(0.18) contrast(0.96) saturate(0.9)' },
  { id: 'nuanyang', name: '暖阳', css: 'sepia(0.28) saturate(1.18) brightness(1.03)' },
  { id: 'chenwu', name: '晨雾', css: 'brightness(1.06) saturate(0.82) contrast(0.94)' },
  { id: 'senxi', name: '森系', css: 'sepia(0.08) saturate(1.16) brightness(1.03) contrast(0.97)' },
  { id: 'rikou', name: '日系', css: 'brightness(1.08) saturate(0.9) contrast(0.9) sepia(0.06)' },
  { id: 'qingleng', name: '清冷', css: 'saturate(0.86) brightness(1.02) contrast(1.03) hue-rotate(8deg)' },
  { id: 'wanxia', name: '晚霞', css: 'sepia(0.22) saturate(1.32) contrast(1.05) hue-rotate(-8deg)' },
  { id: 'heibai', name: '黑白', css: 'grayscale(1)' }
]

export function filterCss(id?: string): string {
  return FILTERS.find((f) => f.id === id)?.css ?? 'none'
}

export function filterName(id?: string): string {
  return FILTERS.find((f) => f.id === id)?.name ?? ''
}

export const TRANSITIONS = [
  { id: 'dissolve', name: '叠化' },
  { id: 'black', name: '黑场' },
  { id: 'flash', name: '闪白' }
]

export function transitionIdOf(name?: string): string {
  return TRANSITIONS.find((t) => t.name === name || t.id === name)?.id ?? 'dissolve'
}

export function transitionName(id?: string): string {
  return TRANSITIONS.find((t) => t.id === id)?.name ?? ''
}

export const ANIM_IN_OPTIONS = ['无', '淡入', '放大', '上滑', '下滑', '右移']
export const ANIM_OUT_OPTIONS = ['无', '淡出', '缩小', '下滑']

export const TEXT_TEMPLATES = ['片名', '字幕', '手写', '徒步数据条', '片尾'] as const

export function defaultTextFor(template: string): string {
  switch (template) {
    case '片名':
      return '山名 · 日期'
    case '徒步数据条':
      return '海拔 412m · 3.2km · 1h40m'
    case '片尾':
      return '下次见'
    case '手写':
      return '今天也很棒'
    default:
      return '输入字幕'
  }
}

export const MUSIC_LIST = [
  { name: '木吉他 · 轻快', dur: 64, desc: '明亮轻快 · 出发与快剪' },
  { name: '轻钢琴', dur: 56, desc: '安静温暖 · 林道与休息' },
  { name: '慢节奏氛围', dur: 60, desc: '舒缓留白 · 山顶与片尾' },
  { name: '乡间阳光 · 轻快', dur: 103, desc: '乡谣律动 · 营地与出发' },
  { name: '山谷日落', dur: 134, desc: '落日氛围 · 山顶与片尾' },
  { name: '林中薄雾', dur: 151, desc: '空灵环境 · 林间与云雾' },
  { name: '轻快微笑', dur: 97, desc: '童趣轻快 · 亲子日常' }
]

export const SFX_LIST = [
  { name: '鸟鸣', icon: 'Bird' },
  { name: '溪水', icon: 'Waves' },
  { name: '山风', icon: 'Wind' },
  { name: '松涛', icon: 'TreePine' },
  { name: '雨声', icon: 'CloudRain' },
  { name: '脚步', icon: 'Footprints' },
  { name: '快门', icon: 'Camera' },
  { name: 'whoosh', icon: 'Zap' },
  { name: '瀑布', icon: 'Waves' },
  { name: '林溪', icon: 'Droplets' },
  { name: '落叶', icon: 'Leaf' },
  { name: '晨鸟', icon: 'Sunrise' },
  { name: '碎石', icon: 'Footprints' },
  { name: '水花', icon: 'Droplets' },
  { name: '虫鸣', icon: 'Bug' },
  { name: '微风', icon: 'Wind' }
]

export interface StickerItem {
  name: string
  icon: string
}

export const STICKER_GROUPS: { name: string; items: StickerItem[] }[] = [
  {
    name: '山野',
    items: [
      { name: '山形', icon: 'Mountain' },
      { name: '松树', icon: 'TreePine' },
      { name: '云', icon: 'Cloud' },
      { name: '太阳', icon: 'Sun' },
      { name: '小旗', icon: 'Flag' },
      { name: '路标', icon: 'Signpost' },
      { name: '脚印', icon: 'Footprints' },
      { name: '背包', icon: 'Backpack' },
      { name: '指南针', icon: 'Compass' },
      { name: '地图', icon: 'Map' },
      { name: '路线', icon: 'Route' },
      { name: '望远镜', icon: 'Binoculars' },
      { name: '帐篷', icon: 'TentTree' },
      { name: '篝火', icon: 'Flame' },
      { name: '山花', icon: 'Flower2' },
      { name: '水滴', icon: 'Droplet' }
    ]
  },
  {
    name: '亲子',
    items: [
      { name: '手印', icon: 'Hand' },
      { name: '奖牌', icon: 'Medal' },
      { name: '小冠军', icon: 'Crown' },
      { name: '对话泡', icon: 'MessageCircle' },
      { name: '爱心', icon: 'Heart' },
      { name: '笑脸', icon: 'Smile' },
      { name: '星星', icon: 'Star' },
      { name: '小饼干', icon: 'Cookie' }
    ]
  },
  {
    name: '林间',
    items: [
      { name: '月亮', icon: 'MoonStar' },
      { name: '晨光', icon: 'Sunrise' },
      { name: '晚霞', icon: 'Sunset' },
      { name: '小鸟', icon: 'Bird' },
      { name: '树叶', icon: 'Leaf' },
      { name: '小鱼', icon: 'Fish' },
      { name: '相机', icon: 'Camera' },
      { name: '微风', icon: 'Wind' }
    ]
  }
]

/* ------------------------------------------------------------------ */
/* 内置素材（Mixkit 免费视频 + Unsplash 免费照片，来源见 docs/素材来源.md）          */
/* ------------------------------------------------------------------ */

export interface MediaAsset {
  id: string
  name: string
  kind: 'video' | 'photo'
  duration: number
  hue: number
  /** 本地导入素材的封面 / 视频地址（会话内有效） */
  src?: string
  videoSrc?: string
}

export const DEMO_MEDIA: MediaAsset[] = [
  { id: 'a1', name: '山道出发', kind: 'video', duration: 7.5, hue: 0 },
  { id: 'a2', name: '走进林子', kind: 'video', duration: 9.5, hue: 1 },
  { id: 'a3', name: '妹妹走在前面', kind: 'video', duration: 11, hue: 2 },
  { id: 'a4', name: '山脊视野', kind: 'video', duration: 11.5, hue: 3 },
  { id: 'a5', name: '林间休息', kind: 'video', duration: 12.5, hue: 4 },
  { id: 'a6', name: '登顶远眺', kind: 'video', duration: 12, hue: 5 }
]

/** 媒体面板展示的素材库：前 6 段用于演示工程，其余为可追加素材 */
export const MEDIA_LIBRARY: MediaAsset[] = [
  ...DEMO_MEDIA,
  { id: 'b1', name: '林间步道', kind: 'video', duration: 6.5, hue: 3 },
  { id: 'b2', name: '林间光影', kind: 'video', duration: 8, hue: 1 },
  { id: 'b3', name: '溪边玩水', kind: 'video', duration: 9, hue: 4 },
  { id: 'b4', name: '下山背影', kind: 'video', duration: 7, hue: 2 },
  { id: 'c1', name: '日落剪影', kind: 'video', duration: 10, hue: 2 },
  { id: 'c2', name: '山丘同行', kind: 'video', duration: 9.5, hue: 1 },
  { id: 'c3', name: '营地父女', kind: 'video', duration: 8, hue: 3 },
  { id: 'c4', name: '山脊持杖', kind: 'video', duration: 10, hue: 0 },
  { id: 'c5', name: '山巅振臂', kind: 'video', duration: 8, hue: 4 },
  { id: 'c6', name: '草甸背包', kind: 'video', duration: 10, hue: 1 },
  { id: 'c7', name: '云海漫山', kind: 'video', duration: 9.5, hue: 5 },
  { id: 'c8', name: '群峰连绵', kind: 'video', duration: 9, hue: 0 },
  { id: 'c9', name: '溪石阳光', kind: 'video', duration: 10, hue: 4 },
  { id: 'c10', name: '林间飞瀑', kind: 'video', duration: 9, hue: 3 },
  { id: 'c11', name: '夕阳小跑', kind: 'video', duration: 9, hue: 2 },
  { id: 'c12', name: '营地帐篷', kind: 'video', duration: 7, hue: 4 },
  { id: 'c13', name: '林间小队', kind: 'video', duration: 9, hue: 1 },
  { id: 'p1', name: '山顶云海', kind: 'photo', duration: 3, hue: 5 },
  { id: 'p2', name: '林间光束', kind: 'photo', duration: 3.5, hue: 0 },
  { id: 'p3', name: '山径徒步', kind: 'photo', duration: 3, hue: 3 },
  { id: 'p4', name: '山谷草甸', kind: 'photo', duration: 3.5, hue: 1 },
  { id: 'p5', name: '湖畔栈桥', kind: 'photo', duration: 3, hue: 4 },
  { id: 'p6', name: '群山云影', kind: 'photo', duration: 3, hue: 5 },
  { id: 'p7', name: '雪山湖光', kind: 'photo', duration: 3.5, hue: 2 },
  { id: 'p8', name: '秋林薄雾', kind: 'photo', duration: 3, hue: 0 },
  { id: 'p9', name: '碧湖泛舟', kind: 'photo', duration: 3.5, hue: 4 },
  { id: 'p10', name: '林湖倒影', kind: 'photo', duration: 3, hue: 1 },
  { id: 'p11', name: '星空雪山', kind: 'photo', duration: 3.5, hue: 5 },
  { id: 'p12', name: '暮色湖山', kind: 'photo', duration: 3, hue: 2 }
]

export function buildDemoClips(): Clip[] {
  const clips: Clip[] = []
  let t = 0
  DEMO_MEDIA.forEach((m, i) => {
    clips.push({
      id: `v${i + 1}`,
      track: 'V1',
      kind: m.kind,
      start: t,
      duration: m.duration,
      name: m.name,
      hue: m.hue,
      filter: 'qingtou',
      scale: 100,
      opacity: 100,
      volume: 100,
      ...(i > 0 ? { transition: 'dissolve', transitionDur: 0.4 } : {})
    })
    t += m.duration
  })
  clips.push({
    id: 't1',
    track: 'T1',
    kind: 'text',
    start: 0,
    duration: 3,
    name: '片名',
    text: '12.27 周六 · 八分山',
    template: '片名',
    animIn: '淡入',
    animDur: 0.5
  })
  clips.push({
    id: 't2',
    track: 'T1',
    kind: 'text',
    start: 18.5,
    duration: 5,
    name: '字幕',
    text: '妹妹自己走完了全程',
    template: '字幕',
    animIn: '上滑',
    animDur: 0.4
  })
  clips.push({ id: 's1', track: 'V2', kind: 'sticker', start: 1.2, duration: 2.4, name: '山形', icon: 'Mountain' })
  clips.push({ id: 's2', track: 'V2', kind: 'sticker', start: 24, duration: 2.6, name: '松树', icon: 'TreePine' })
  clips.push({ id: 'm1', track: 'A1', kind: 'audio', start: 0, duration: 64, name: '木吉他 · 轻快', volume: 30, fadeIn: 0.5, fadeOut: 1 })
  clips.push({ id: 'sfx1', track: 'A2', kind: 'sfx', start: 0.2, duration: 2.2, name: '鸟鸣', volume: 80 })
  clips.push({ id: 'sfx2', track: 'A2', kind: 'sfx', start: 7.3, duration: 0.5, name: 'whoosh', volume: 70 })
  clips.push({ id: 'sfx3', track: 'A2', kind: 'sfx', start: 16.75, duration: 0.4, name: '快门', volume: 70 })
  return clips
}

/* ------------------------------------------------------------------ */
/* 格式化                                                                 */
/* ------------------------------------------------------------------ */

export function formatTimecode(t: number, fps = FPS): string {
  const totalFrames = Math.round(Math.max(0, t) * fps)
  const f = totalFrames % fps
  const totalSec = Math.floor(totalFrames / fps)
  const s = totalSec % 60
  const m = Math.floor(totalSec / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(m)}:${pad(s)}.${pad(f)}`
}

export function clipKindLabel(kind: ClipKind): string {
  switch (kind) {
    case 'video':
      return '视频片段'
    case 'photo':
      return '图片片段'
    case 'text':
      return '文字片段'
    case 'sticker':
      return '贴纸片段'
    case 'audio':
      return '音频片段'
    default:
      return '音效片段'
  }
}

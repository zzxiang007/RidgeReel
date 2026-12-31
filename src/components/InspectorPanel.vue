<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Diamond, Lock, Play } from 'lucide-vue-next'
import {
  ANIM_IN_OPTIONS,
  ANIM_OUT_OPTIONS,
  FILTERS,
  FONT_OPTIONS,
  FPS,
  clipCssFilter,
  clipKindLabel,
  clipPropAt,
  defaultFontFor,
  defaultFontSizeFor,
  defaultStrokeFor,
  filterName,
  formatTimecode,
  transitionName,
  type ColorAdjust,
  type KeyProp,
  type TextAlign,
  type TextFont
} from '@/domain'
import { clipImage } from '@/ui/media'
import { useProjectStore } from '@/stores/project'
import RangeSlider from '@/components/RangeSlider.vue'
import ClipThumb from '@/components/ClipThumb.vue'

const store = useProjectStore()
const clip = computed(() => store.selectedClip)

type InspTab = '画面' | '调色' | '音频' | '变速' | '动画' | '文本'

const tabs = computed<InspTab[]>(() => {
  const c = clip.value
  if (!c) return []
  switch (c.kind) {
    case 'video':
      return ['画面', '调色', '音频', '变速', '动画']
    case 'photo':
      return ['画面', '调色', '动画']
    case 'sticker':
      return ['画面', '动画']
    case 'text':
      return ['文本', '动画']
    default:
      return ['音频']
  }
})

const tab = ref<InspTab>('画面')
watch(
  () => clip.value?.id,
  () => {
    tab.value = tabs.value[0] ?? '画面'
  },
  { immediate: true }
)

const locked = computed(() => (clip.value ? store.trackLocked[clip.value.track] : false))

const textTa = ref<HTMLTextAreaElement | null>(null)
watch(
  () => store.textFocusTick,
  () => {
    const c = clip.value
    if (!c || c.kind !== 'text') return
    tab.value = '文本'
    nextTick(() => {
      textTa.value?.focus()
      textTa.value?.select()
    })
  }
)

/* ---------- 关键帧与变换 ---------- */
const localT = computed(() => {
  const c = clip.value
  return c ? Math.max(0, Math.min(store.currentTime - c.start, c.duration)) : 0
})

function propVal(prop: KeyProp): number {
  const c = clip.value
  return c ? clipPropAt(c, prop, localT.value) : 0
}

function setProp(prop: KeyProp, v: number): void {
  const c = clip.value
  if (c) store.setClipProp(c.id, prop, v)
}

function onNum(prop: KeyProp, e: Event, min: number, max: number): void {
  const el = e.target as HTMLInputElement
  const v = Number(el.value)
  if (!Number.isFinite(v)) {
    el.value = String(Math.round(propVal(prop)))
    return
  }
  setProp(prop, Math.min(max, Math.max(min, Math.round(v))))
  el.value = String(Math.round(propVal(prop)))
}

function hasKf(prop: KeyProp): boolean {
  const c = clip.value
  if (!c) return false
  return Boolean(c.keys?.[prop]?.some((k) => Math.abs(k.t - localT.value) < 1 / (FPS * 2)))
}

const keyCount = computed(() => {
  const c = clip.value
  if (!c?.keys) return 0
  return Object.values(c.keys).reduce((n, l) => n + (l?.length ?? 0), 0)
})

function kfTitle(prop: KeyProp): string {
  return hasKf(prop) ? '删除当前时间点的关键帧' : '在播放头处添加关键帧'
}

function toggleFlip(axis: 'flipH' | 'flipV'): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, axis, (d) => {
    d[axis] = !d[axis]
  })
}

function resetTransform(): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, 'resetTransform', (d) => {
    d.x = 0
    d.y = 0
    d.rotate = 0
    d.scale = 100
    d.opacity = 100
    d.flipH = false
    d.flipV = false
    d.keys = undefined
  })
  store.showToast('已重置变换与关键帧')
}

/* ---------- 调色 ---------- */
const ADJ_DEFS: { key: keyof ColorAdjust; label: string }[] = [
  { key: 'brightness', label: '亮度' },
  { key: 'contrast', label: '对比度' },
  { key: 'saturation', label: '饱和度' },
  { key: 'temperature', label: '色温' }
]

function adjVal(k: keyof ColorAdjust): number {
  return clip.value?.adjust?.[k] ?? 0
}

function setAdj(k: keyof ColorAdjust, v: number): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, `adj-${k}`, (d) => {
    d.adjust = { brightness: 0, contrast: 0, saturation: 0, temperature: 0, ...(d.adjust ?? {}), [k]: Math.round(v) }
  })
}

function resetAdj(): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, 'adj-reset', (d) => {
    d.adjust = undefined
  })
}

function applyFilter(id: string): void {
  store.applyFilter(id)
}

/* ---------- 音频 ---------- */
const volume = computed(() => clip.value?.volume ?? (clip.value?.kind === 'audio' ? 30 : 100))
const fadeIn = computed(() => clip.value?.fadeIn ?? 0)
const fadeOut = computed(() => clip.value?.fadeOut ?? 0)
const muted = computed(() => clip.value?.muted ?? false)

function setAudio(field: 'volume' | 'fadeIn' | 'fadeOut', v: number): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, field, (d) => {
    if (field === 'volume') d.volume = Math.round(v)
    else if (field === 'fadeIn') d.fadeIn = Math.round(v * 10) / 10
    else d.fadeOut = Math.round(v * 10) / 10
  })
}

function toggleMuted(): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, 'muted', (d) => {
    d.muted = !d.muted
  })
}

function playClip(): void {
  const c = clip.value
  if (!c) return
  store.seek(c.start)
  store.playForward()
}

/* ---------- 变速 ---------- */
const SPEEDS = [
  { label: '慢动作 0.5×', v: 0.5 },
  { label: '原速', v: 1 },
  { label: '快进 1.5×', v: 1.5 },
  { label: '延时 2×', v: 2 }
]
const speed = computed(() => clip.value?.speed ?? 1)
const baseDur = computed(() => (clip.value ? clip.value.duration * (clip.value.speed ?? 1) : 0))

/* ---------- 动画 ---------- */
const animIn = computed(() => clip.value?.animIn ?? '无')
const animOut = computed(() => clip.value?.animOut ?? '无')
const animDur = computed(() => clip.value?.animDur ?? 0.4)

function setAnimIn(e: Event): void {
  const c = clip.value
  if (!c) return
  const v = (e.target as HTMLSelectElement).value
  store.editClip(c.id, 'animIn', (d) => {
    d.animIn = v === '无' ? undefined : v
  })
}

function setAnimOut(e: Event): void {
  const c = clip.value
  if (!c) return
  const v = (e.target as HTMLSelectElement).value
  store.editClip(c.id, 'animOut', (d) => {
    d.animOut = v === '无' ? undefined : v
  })
}

function setAnimDur(v: number): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, 'animDur', (d) => {
    d.animDur = Math.round(v * 10) / 10
  })
}

/* ---------- 文本 ---------- */
const textFont = computed<TextFont>(() => clip.value?.font ?? defaultFontFor(clip.value?.template))
const textSize = computed(() => (clip.value ? (clip.value.fontSizePx ?? defaultFontSizeFor(clip.value)) : 62))
const textStroke = computed(() => (clip.value ? (clip.value.stroke ?? defaultStrokeFor(clip.value.template)) : true))
const textAlign = computed<TextAlign>(() => {
  const c = clip.value
  if (!c) return 'center'
  if (c.align) return c.align
  if (c.template === '片名' && (store.currentTemplate?.titleClass ?? 'left') === 'left') return 'left'
  return 'center'
})

function setText(e: Event): void {
  const c = clip.value
  if (!c) return
  const v = (e.target as HTMLTextAreaElement).value
  store.editClip(c.id, 'text', (d) => {
    d.text = v
  })
}

function setFont(e: Event): void {
  const c = clip.value
  if (!c) return
  const v = (e.target as HTMLSelectElement).value as TextFont
  store.editClip(c.id, 'font', (d) => {
    d.font = v
  })
}

function setSize(e: Event): void {
  const c = clip.value
  if (!c) return
  const el = e.target as HTMLInputElement
  const n = Number(el.value)
  if (!Number.isFinite(n)) {
    el.value = String(textSize.value)
    return
  }
  const v = Math.min(160, Math.max(24, Math.round(n)))
  store.editClip(c.id, 'fontSizePx', (d) => {
    d.fontSizePx = v
  })
  el.value = String(v)
}

function toggleStroke(): void {
  const c = clip.value
  if (!c) return
  const next = !textStroke.value
  store.editClip(c.id, 'stroke', (d) => {
    d.stroke = next
  })
}

function setAlign(a: TextAlign): void {
  const c = clip.value
  if (!c) return
  store.editClip(c.id, 'align', (d) => {
    d.align = a
  })
}

/* ---------- 模板 / 统计 ---------- */
const tplInfo = computed(() => {
  const t = store.currentTemplate
  if (!t) return null
  return {
    name: t.name,
    fit: t.fit,
    filter: filterName(t.filter) || '原片',
    transition: t.transition,
    music: t.music,
    rhythm: `视频 ${t.videoDur}s · 照片 ${t.photoDur}s`
  }
})

const stats = computed(() => {
  const c = { video: 0, photo: 0, text: 0, sticker: 0, music: 0, sfx: 0 }
  for (const cl of store.clips) {
    if (cl.kind === 'audio') c.music++
    else if (cl.kind === 'sfx') c.sfx++
    else if (cl.kind === 'video') c.video++
    else if (cl.kind === 'photo') c.photo++
    else if (cl.kind === 'text') c.text++
    else if (cl.kind === 'sticker') c.sticker++
  }
  return c
})

const usedTracks = computed(() => new Set(store.clips.map((c) => c.track)).size)

function trackLabel(id: string): string {
  return store.tracks.find((x) => x.id === id)?.label ?? id
}
</script>

<template>
  <aside class="insp">
    <template v-if="!clip">
      <header class="insp-head">
        <span class="insp-title">工程概览</span>
        <span class="insp-head-sub">未选中片段</span>
      </header>
      <div class="insp-body">
        <div class="sec">
          <h3 class="section-title first">模板</h3>
          <div class="kv">
            <span class="k">当前模板</span>
            <span class="v">{{ tplInfo?.name ?? '未套用' }}</span>
          </div>
          <div v-if="tplInfo" class="kv">
            <span class="k">适配场景</span>
            <span class="v">{{ tplInfo.fit }}</span>
          </div>
          <div v-if="tplInfo" class="kv">
            <span class="k">滤镜 / 转场</span>
            <span class="v">{{ tplInfo.filter }} / {{ tplInfo.transition }}</span>
          </div>
          <div v-if="tplInfo" class="kv">
            <span class="k">配乐</span>
            <span class="v">{{ tplInfo.music }}</span>
          </div>
          <div v-if="tplInfo" class="kv">
            <span class="k">节奏</span>
            <span class="v num">{{ tplInfo.rhythm }}</span>
          </div>
          <div class="btn-row">
            <button class="btn-secondary" @click="store.setTab('template')">更换模板</button>
            <button class="btn-secondary" @click="store.resetTemplateStyle()">恢复默认</button>
          </div>
        </div>

        <div class="sec">
          <h3 class="section-title first">画布</h3>
          <div class="prop-row">
            <span class="prop-label wide">背景</span>
            <div class="seg">
              <button :class="{ on: store.bgMode === 'blur' }" @click="store.setBgMode('blur')">模糊</button>
              <button :class="{ on: store.bgMode === 'solid' }" @click="store.setBgMode('solid')">纯色</button>
              <button :class="{ on: store.bgMode === 'black' }" @click="store.setBgMode('black')">黑</button>
            </div>
          </div>
          <div class="prop-row">
            <span class="prop-label wide">适配</span>
            <div class="seg">
              <button :class="{ on: store.fit === 'fill' }" @click="store.setFit('fill')">填充</button>
              <button :class="{ on: store.fit === 'fit' }" @click="store.setFit('fit')">适应</button>
            </div>
          </div>
        </div>

        <div class="sec">
          <h3 class="section-title first">工程统计</h3>
          <div class="stat-grid">
            <div class="stat">
              <span class="stat-k">总时长</span>
              <span class="stat-v num">{{ store.durationCode }}</span>
            </div>
            <div class="stat">
              <span class="stat-k">片段总数</span>
              <span class="stat-v num">{{ store.clips.length }}</span>
            </div>
            <div class="stat">
              <span class="stat-k">使用轨道</span>
              <span class="stat-v num">{{ usedTracks }} / {{ store.tracks.length }}</span>
            </div>
            <div class="stat">
              <span class="stat-k">主轨素材</span>
              <span class="stat-v num">{{ stats.video + stats.photo }}</span>
            </div>
          </div>
          <div class="kv">
            <span class="k">片段构成</span>
            <span class="v num">
              {{ stats.video }} 视频 · {{ stats.photo }} 照片 · {{ stats.text }} 文字 · {{ stats.sticker }} 贴纸 ·
              {{ stats.music }} 音乐 · {{ stats.sfx }} 音效
            </span>
          </div>
        </div>

        <div class="sec">
          <h3 class="section-title first">导出规格（固定）</h3>
          <div class="spec-list">
            <div class="kv">
              <span class="k">发布平台</span>
              <span class="v">小红书 · 微视 · 抖音</span>
            </div>
            <div class="kv">
              <span class="k">画面</span>
              <span class="v num">1080×1920 · 30fps</span>
            </div>
            <div class="kv">
              <span class="k">视频</span>
              <span class="v num">H.264 · 10 Mbps</span>
            </div>
            <div class="kv">
              <span class="k">声音</span>
              <span class="v num">AAC 192k · 48kHz 立体声</span>
            </div>
            <div class="kv">
              <span class="k">输出</span>
              <span class="v">视频\山野Vlog\{{ store.projectName }}.mp4</span>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template v-else>
      <header class="insp-head clip-head">
        <span class="insp-title">{{ clipKindLabel(clip.kind) }} · {{ clip.name }}</span>
        <span class="clip-range num">
          {{ formatTimecode(clip.start) }} → {{ formatTimecode(clip.start + clip.duration) }} · {{ clip.duration.toFixed(2) }}s
        </span>
      </header>

      <div class="insp-tabs" role="tablist">
        <button
          v-for="t in tabs"
          :key="t"
          class="insp-tab"
          :class="{ on: tab === t }"
          role="tab"
          @click="tab = t"
        >
          {{ t }}
        </button>
      </div>

      <div class="insp-body">
        <div v-if="locked" class="lock-banner">
          <Lock :size="12" :stroke-width="1.9" />
          <span>轨道已锁定，只读</span>
          <button class="link-btn" @click="store.toggleTrack('locked', clip.track)">解锁</button>
        </div>

        <!-- 画面 -->
        <template v-if="tab === '画面'">
          <h3 class="section-title first">变换</h3>
          <div class="prop-row">
            <span class="prop-label">位置 X</span>
            <input
              class="num-box"
              type="number"
              min="-100"
              max="100"
              step="1"
              :value="Math.round(propVal('x'))"
              aria-label="位置 X"
              @change="onNum('x', $event, -100, 100)"
            />
            <span class="prop-val">%</span>
            <button class="kf-btn" :class="{ on: hasKf('x') }" :title="kfTitle('x')" @click="store.toggleKeyframe('x')">
              <Diamond :size="11" :stroke-width="1.8" />
            </button>
          </div>
          <div class="prop-row">
            <span class="prop-label">位置 Y</span>
            <input
              class="num-box"
              type="number"
              min="-100"
              max="100"
              step="1"
              :value="Math.round(propVal('y'))"
              aria-label="位置 Y"
              @change="onNum('y', $event, -100, 100)"
            />
            <span class="prop-val">%</span>
            <button class="kf-btn" :class="{ on: hasKf('y') }" :title="kfTitle('y')" @click="store.toggleKeyframe('y')">
              <Diamond :size="11" :stroke-width="1.8" />
            </button>
          </div>
          <div class="prop-row">
            <span class="prop-label">缩放</span>
            <RangeSlider
              :model-value="propVal('scale')"
              :min="50"
              :max="200"
              style="flex: 1"
              @update:model-value="(v: number) => setProp('scale', v)"
            />
            <span class="prop-val">{{ Math.round(propVal('scale')) }}%</span>
            <button class="kf-btn" :class="{ on: hasKf('scale') }" :title="kfTitle('scale')" @click="store.toggleKeyframe('scale')">
              <Diamond :size="11" :stroke-width="1.8" />
            </button>
          </div>
          <div class="prop-row">
            <span class="prop-label">旋转</span>
            <input
              class="num-box"
              type="number"
              min="-180"
              max="180"
              step="1"
              :value="Math.round(propVal('rotate'))"
              aria-label="旋转角度"
              @change="onNum('rotate', $event, -180, 180)"
            />
            <span class="prop-val">°</span>
            <button class="kf-btn" :class="{ on: hasKf('rotate') }" :title="kfTitle('rotate')" @click="store.toggleKeyframe('rotate')">
              <Diamond :size="11" :stroke-width="1.8" />
            </button>
          </div>
          <div class="prop-row">
            <span class="prop-label">不透明度</span>
            <RangeSlider
              :model-value="propVal('opacity')"
              :min="0"
              :max="100"
              style="flex: 1"
              @update:model-value="(v: number) => setProp('opacity', v)"
            />
            <span class="prop-val">{{ Math.round(propVal('opacity')) }}%</span>
            <button class="kf-btn" :class="{ on: hasKf('opacity') }" :title="kfTitle('opacity')" @click="store.toggleKeyframe('opacity')">
              <Diamond :size="11" :stroke-width="1.8" />
            </button>
          </div>

          <h3 class="section-title">镜像与重置</h3>
          <div class="btn-row">
            <button class="btn-secondary" :class="{ on: clip.flipH }" @click="toggleFlip('flipH')">水平镜像</button>
            <button class="btn-secondary" :class="{ on: clip.flipV }" @click="toggleFlip('flipV')">垂直镜像</button>
            <button class="btn-secondary" @click="resetTransform">重置变换</button>
          </div>
          <div v-if="keyCount" class="kf-summary">
            <span>已设 {{ keyCount }} 个关键帧</span>
            <button class="link-btn" @click="store.clearKeyframes()">清除全部</button>
          </div>

          <h3 class="section-title">画布适配</h3>
          <div class="seg">
            <button :class="{ on: store.fit === 'fill' }" @click="store.setFit('fill')">填充</button>
            <button :class="{ on: store.fit === 'fit' }" @click="store.setFit('fit')">适应</button>
          </div>
        </template>

        <!-- 调色 -->
        <template v-else-if="tab === '调色'">
          <h3 class="section-title first">滤镜预设</h3>
          <div class="fl-grid">
            <button
              v-for="f in FILTERS"
              :key="f.id"
              class="fl-card"
              :class="{ active: (clip.filter ?? 'yuanpian') === f.id }"
              @click="applyFilter(f.id)"
            >
              <span class="fl-thumb" :style="{ filter: f.css }">
                <ClipThumb :src="clipImage(clip)" />
              </span>
              <span class="fl-name">{{ f.name }}</span>
            </button>
          </div>

          <h3 class="section-title">颜色调整</h3>
          <div v-for="d in ADJ_DEFS" :key="d.key" class="prop-row">
            <span class="prop-label">{{ d.label }}</span>
            <RangeSlider
              :model-value="adjVal(d.key)"
              :min="-100"
              :max="100"
              style="flex: 1"
              @update:model-value="(v: number) => setAdj(d.key, v)"
            />
            <span class="prop-val">{{ adjVal(d.key) }}</span>
          </div>
          <div class="adj-preview">
            <span>当前效果</span>
            <ClipThumb :src="clipImage(clip)" :style="{ filter: clipCssFilter(clip) }" />
          </div>
          <button class="link-btn" style="margin-top: 8px" @click="resetAdj">重置调整</button>
        </template>

        <!-- 音频 -->
        <template v-else-if="tab === '音频'">
          <h3 class="section-title first">音量</h3>
          <div class="prop-row">
            <span class="prop-label">音量</span>
            <RangeSlider
              :model-value="volume"
              :min="0"
              :max="200"
              style="flex: 1"
              @update:model-value="(v: number) => setAudio('volume', v)"
            />
            <span class="prop-val">{{ volume }}%</span>
          </div>
          <div class="prop-row">
            <span class="prop-label">淡入</span>
            <RangeSlider
              :model-value="fadeIn"
              :min="0"
              :max="5"
              :step="0.1"
              style="flex: 1"
              @update:model-value="(v: number) => setAudio('fadeIn', v)"
            />
            <span class="prop-val">{{ fadeIn.toFixed(1) }}s</span>
          </div>
          <div class="prop-row">
            <span class="prop-label">淡出</span>
            <RangeSlider
              :model-value="fadeOut"
              :min="0"
              :max="5"
              :step="0.1"
              style="flex: 1"
              @update:model-value="(v: number) => setAudio('fadeOut', v)"
            />
            <span class="prop-val">{{ fadeOut.toFixed(1) }}s</span>
          </div>
          <div class="prop-row">
            <span class="prop-label">静音</span>
            <span style="flex: 1" />
            <button class="switch" :class="{ on: muted }" role="switch" :aria-checked="muted" @click="toggleMuted" />
          </div>
          <div class="btn-row" style="margin-top: 10px">
            <button class="btn-secondary" @click="playClip">
              <Play :size="12" :stroke-width="1.9" /> 从片段开头播放
            </button>
          </div>
        </template>

        <!-- 变速 -->
        <template v-else-if="tab === '变速'">
          <h3 class="section-title first">变速</h3>
          <div class="spd-grid">
            <button
              v-for="s in SPEEDS"
              :key="s.v"
              class="spd-btn"
              :class="{ on: Math.abs(speed - s.v) < 0.001 }"
              @click="store.setSpeed(clip.id, s.v)"
            >
              {{ s.label }}
            </button>
          </div>
          <div class="kv" style="margin-top: 14px">
            <span class="k">原始时长</span>
            <span class="v num">{{ baseDur.toFixed(2) }}s</span>
          </div>
          <div class="kv">
            <span class="k">当前时长</span>
            <span class="v num">{{ clip.duration.toFixed(2) }}s</span>
          </div>
          <div class="kv">
            <span class="k">当前倍速</span>
            <span class="v num">{{ speed }}×</span>
          </div>
        </template>

        <!-- 动画 -->
        <template v-else-if="tab === '动画'">
          <h3 class="section-title first">入场</h3>
          <select class="select" :value="animIn" @change="setAnimIn">
            <option v-for="a in ANIM_IN_OPTIONS" :key="a" :value="a">{{ a }}</option>
          </select>
          <h3 class="section-title">出场</h3>
          <select class="select" :value="animOut" @change="setAnimOut">
            <option v-for="a in ANIM_OUT_OPTIONS" :key="a" :value="a">{{ a }}</option>
          </select>
          <div class="prop-row" style="margin-top: 12px">
            <span class="prop-label">时长</span>
            <RangeSlider
              :model-value="animDur"
              :min="0.2"
              :max="1.5"
              :step="0.1"
              style="flex: 1"
              @update:model-value="setAnimDur"
            />
            <span class="prop-val">{{ animDur.toFixed(1) }}s</span>
          </div>
        </template>

        <!-- 文本 -->
        <template v-else>
          <h3 class="section-title first">内容</h3>
          <textarea
            ref="textTa"
            class="ta"
            rows="2"
            maxlength="60"
            placeholder="输入文字，每行 ≤12 字"
            :value="clip.text ?? ''"
            @input="setText"
          />
          <div class="prop-row" style="margin-top: 10px">
            <span class="prop-label">字体</span>
            <select class="select" style="flex: 1" :value="textFont" @change="setFont">
              <option v-for="f in FONT_OPTIONS" :key="f.value" :value="f.value">{{ f.label }}</option>
            </select>
          </div>
          <div class="prop-row">
            <span class="prop-label">字号</span>
            <input
              class="num-box"
              type="number"
              min="24"
              max="160"
              step="1"
              style="width: 64px"
              :value="textSize"
              @change="setSize"
            />
            <span class="prop-val" style="text-align: left">px</span>
          </div>
          <div class="prop-row">
            <span class="prop-label">描边</span>
            <span style="flex: 1" />
            <button class="switch" :class="{ on: textStroke }" role="switch" :aria-checked="textStroke" @click="toggleStroke" />
          </div>
          <div class="prop-row">
            <span class="prop-label">对齐</span>
            <div class="seg">
              <button :class="{ on: textAlign === 'left' }" @click="setAlign('left')">左</button>
              <button :class="{ on: textAlign === 'center' }" @click="setAlign('center')">中</button>
              <button :class="{ on: textAlign === 'right' }" @click="setAlign('right')">右</button>
            </div>
          </div>
        </template>

        <div class="clip-info">
          <h3 class="section-title">片段信息</h3>
          <div class="spec-list">
            <div class="kv">
              <span class="k">所在轨道</span>
              <span class="v">{{ trackLabel(clip.track) }}</span>
            </div>
            <div class="kv">
              <span class="k">所属模板</span>
              <span class="v">{{ store.currentTemplate?.name ?? '未套用' }}</span>
            </div>
            <div v-if="clip.kind === 'video' || clip.kind === 'photo' || clip.kind === 'sticker'" class="kv">
              <span class="k">使用滤镜</span>
              <span class="v">{{ filterName(clip.filter ?? store.currentTemplate?.filter) || '原片' }}</span>
            </div>
            <div v-else-if="clip.kind === 'text'" class="kv">
              <span class="k">文字模板</span>
              <span class="v">{{ clip.template ?? '字幕' }}</span>
            </div>
            <div v-else class="kv">
              <span class="k">音量</span>
              <span class="v num">{{ clip.muted ? '已静音' : `${clip.volume ?? 30}%` }}</span>
            </div>
            <div v-if="clip.transition" class="kv">
              <span class="k">入场转场</span>
              <span class="v">{{ transitionName(clip.transition) }} · {{ (clip.transitionDur ?? 0.4).toFixed(1) }}s</span>
            </div>
            <div v-if="(clip.speed ?? 1) !== 1" class="kv">
              <span class="k">变速</span>
              <span class="v num">{{ clip.speed }}×</span>
            </div>
            <div v-if="keyCount" class="kv">
              <span class="k">关键帧</span>
              <span class="v num">{{ keyCount }} 个</span>
            </div>
            <div class="kv">
              <span class="k">时间范围</span>
              <span class="v num">{{ formatTimecode(clip.start) }} – {{ formatTimecode(clip.start + clip.duration) }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.insp {
  width: 100%;
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  overflow: hidden;
}
.insp-head {
  height: 44px;
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line-soft);
}
.insp-head-sub {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.clip-head {
  height: 48px;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 1px;
}
.clip-range {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.insp-title {
  font-size: 12.5px;
  font-weight: 600;
  letter-spacing: -0.05px;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.insp-tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 1px;
  margin: 8px 14px 2px;
  height: 30px;
  padding: 2px;
  background: var(--seg-track);
  border-radius: 7px;
}
.insp-tab {
  flex: 1;
  min-width: 0;
  height: 26px;
  padding: 0 3px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 450;
  color: var(--text-2);
  white-space: nowrap;
  transition:
    color 0.12s ease,
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}
.insp-tab:hover {
  color: var(--text-1);
}
.insp-tab.on {
  background: var(--seg-thumb);
  color: var(--text-1);
  font-weight: 600;
  box-shadow: var(--seg-shadow);
}
.insp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 16px 20px;
}
.lock-banner {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  padding: 7px 10px;
  border-radius: 7px;
  background: var(--amber-tint);
  color: var(--amber);
  font-size: 11.5px;
}
.lock-banner .link-btn {
  margin-left: auto;
}
.sec {
  padding: 12px 0 14px;
  border-bottom: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sec:first-child {
  padding-top: 4px;
}
.sec:last-child {
  border-bottom: none;
}
.sec.readonly .k,
.sec.readonly .v {
  color: var(--text-3);
}
.kv {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  min-height: 20px;
}
.kv .k {
  color: var(--text-2);
  flex: none;
}
.kv .v {
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: right;
}
.sec .section-title.first,
.insp-body .section-title.first {
  margin-top: 2px;
}
.insp-body .section-title {
  margin: 16px 0 8px;
}
.prop-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}
.prop-label {
  width: 52px;
  flex: none;
  font-size: 12px;
  color: var(--text-2);
  white-space: nowrap;
}
.prop-label.wide {
  width: 64px;
}
.prop-val {
  width: 44px;
  flex: none;
  text-align: right;
  font-size: 11.5px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.kf-btn {
  width: 22px;
  height: 22px;
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 5px;
  color: var(--text-3);
  transition:
    color 0.12s ease,
    background-color 0.12s ease;
}
.kf-btn:hover {
  color: var(--text-1);
  background: var(--soft);
}
.kf-btn.on {
  color: var(--accent);
  background: var(--accent-16);
}
.kf-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-2);
  padding: 2px 0;
}
.btn-row {
  display: flex;
  gap: 6px;
}
.btn-row .btn-secondary {
  flex: 1;
  min-width: 0;
  padding: 0 6px;
  white-space: nowrap;
  gap: 4px;
}
.btn-secondary.on {
  background: var(--accent-10);
  border-color: var(--accent-50);
  color: var(--accent);
  font-weight: 600;
}
.fl-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.fl-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}
.fl-thumb {
  display: block;
  aspect-ratio: 16 / 10;
  border-radius: 6px;
  overflow: hidden;
  background: var(--clip-video-bg);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  transition: box-shadow 0.14s ease;
}
.fl-card:hover .fl-thumb {
  box-shadow: 0 0 0 2px var(--accent-30);
}
.fl-card.active .fl-thumb {
  box-shadow: 0 0 0 2px var(--accent);
}
.fl-name {
  font-size: 11px;
  color: var(--text-2);
}
.fl-card.active .fl-name {
  color: var(--text-1);
}
.adj-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  font-size: 11px;
  color: var(--text-3);
}
.adj-preview :deep(.clip-thumb) {
  margin-left: auto;
  width: 54px;
  height: 34px;
  border-radius: 4px;
  object-fit: cover;
}
.spd-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.spd-btn {
  height: 34px;
  border-radius: 7px;
  background: var(--soft);
  color: var(--text-2);
  font-size: 12px;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}
.spd-btn:hover {
  background: var(--bg-control);
  color: var(--text-1);
}
.spd-btn.on {
  background: var(--accent-10);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--accent-50);
}
.ta {
  width: 100%;
  resize: none;
  background: var(--surface);
  border: 1px solid var(--line-input);
  border-radius: var(--radius-ctl);
  color: var(--text-1);
  font-size: 12.5px;
  line-height: 1.55;
  padding: 8px 9px;
  outline: none;
  font-family: inherit;
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}
.ta:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-10);
}
.tip {
  margin-top: 10px;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-3);
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.stat {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 9px 10px 10px;
  border-radius: 8px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.stat-k {
  font-size: 10.5px;
  color: var(--text-3);
}
.stat-v {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.2px;
  color: var(--text-1);
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}
.spec-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
}
.spec-list .kv {
  min-height: 18px;
}
.spec-list .k {
  color: var(--text-3);
}
.spec-list .v {
  color: var(--text-1);
}
.clip-info {
  margin-top: 4px;
}
</style>

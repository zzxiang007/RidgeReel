import {
  AudioClip,
  Combinator,
  MP4Clip,
  OffscreenSprite,
  type IClip
} from '@webav/av-cliper'
import { createApp, h } from 'vue'
import {
  clipAnimAt,
  clipCssFilter,
  clipTransformAt,
  defaultStrokeFor,
  FONT_OPTIONS,
  roundFrame,
  sourceTimeAt,
  trackNumber,
  type Clip,
  type TextAlign
} from '@/domain'
import { clipAudio } from '@/ui/audio'
import { clipImage, clipVideo } from '@/ui/media'
import { stickerIcon } from '@/ui/stickerIcons'

const W = 1080
const H = 1920

type ClipMeta = { width: number; height: number; duration: number }

export type ExportBgMode = 'blur' | 'solid' | 'black'
export type ExportFitMode = 'fill' | 'fit'
export type ExportTitleClass = 'left' | 'serif' | 'thin' | 'box' | 'bold'

export interface ExportInput {
  clips: Clip[]
  duration: number
  bgMode: ExportBgMode
  fit: ExportFitMode
  titleClass: ExportTitleClass
  trackHidden: Partial<Record<string, boolean>>
  trackMuted: Partial<Record<string, boolean>>
  /** 轨道从上到下的顺序；画面按从下到上叠加 */
  trackOrder?: string[]
  onProgress?: (p: number) => void
}

export interface ExportResult {
  bytes: Uint8Array
  duration: number
}

const STICKER_SLOTS = [
  { top: 17, left: 68 },
  { top: 62, left: 15 },
  { top: 28, left: 12 },
  { top: 70, left: 68 }
]

const FONT_HEI = FONT_OPTIONS.find((f) => f.value === 'hei')!.css
const FONT_SONG = FONT_OPTIONS.find((f) => f.value === 'song')!.css
const FONT_KAI = FONT_OPTIONS.find((f) => f.value === 'kai')!.css

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function easeOutCubic(p: number): number {
  const x = clamp01(p)
  return 1 - Math.pow(1 - x, 3)
}

function fetchStream(url: string): Promise<ReadableStream<Uint8Array>> {
  return fetch(url).then((res) => {
    if (!res.ok || !res.body) throw new Error(`读取素材失败（${res.status}）：${url}`)
    return res.body
  })
}

/* ---------- 位图缓存 ---------- */

const stickerBitmapCache = new Map<string, Promise<ImageBitmap | null>>()

function stickerBitmap(icon?: string): Promise<ImageBitmap | null> {
  const key = icon || 'Mountain'
  const cached = stickerBitmapCache.get(key)
  if (cached) return cached
  const task = (async () => {
    try {
      const host = document.createElement('div')
      const comp = stickerIcon(key)
      const app = createApp({ render: () => h(comp, { size: 256, strokeWidth: 1.5 }) })
      app.mount(host)
      const svg = host.querySelector('svg')
      if (!svg) {
        app.unmount()
        return null
      }
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      svg.setAttribute('width', '256')
      svg.setAttribute('height', '256')
      let xml = new XMLSerializer().serializeToString(svg)
      xml = xml.replaceAll('currentColor', '#f4ecd8')
      app.unmount()
      const img = new Image()
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`
      await img.decode()
      const canvas = new OffscreenCanvas(256, 256)
      const c = canvas.getContext('2d')!
      c.drawImage(img, 0, 0, 256, 256)
      return await createImageBitmap(canvas)
    } catch {
      return null
    }
  })()
  stickerBitmapCache.set(key, task)
  return task
}

/* ---------- 绘制辅助 ---------- */

function drawMediaInto(
  ctx: OffscreenCanvasRenderingContext2D,
  source: ImageBitmap | VideoFrame,
  sw: number,
  sh: number,
  fit: ExportFitMode
): void {
  if (!sw || !sh) return
  const scale = fit === 'fit' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh)
  const dw = sw * scale
  const dh = sh * scale
  ctx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh)
}

function drawMainBackground(ctx: OffscreenCanvasRenderingContext2D, mode: ExportBgMode, source?: ImageBitmap | VideoFrame | null, sw = 0, sh = 0): void {
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  if (mode === 'black') {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, W, H)
  } else if (mode === 'solid') {
    ctx.fillStyle = '#eceef2'
    ctx.fillRect(0, 0, W, H)
  } else {
    ctx.fillStyle = '#1b1e1c'
    ctx.fillRect(0, 0, W, H)
    if (source && sw && sh) {
      ctx.filter = 'blur(42px) brightness(0.86)'
      ctx.globalAlpha = 1
      drawMediaInto(ctx, source, sw, sh, 'fill')
    }
  }
  ctx.restore()
}

interface TextSpec {
  lines: string[]
  family: string
  size: number
  weight: number
  color: string
  align: TextAlign
  leftPct: number
  rightPct: number
  topPct: number | null
  bottomPct: number
  lineHeight: number
  letterSpacing: number
  stroke: boolean
  strokeWidth: number
  strokeColor: string
  shadowBlur: number
  shadowY: number
  mode: 'normal' | 'box' | 'bar'
  isTitle: boolean
}

function buildTextSpec(ctx: OffscreenCanvasRenderingContext2D, clip: Clip, titleClass: ExportTitleClass): TextSpec {
  const isTitle = clip.template === '片名'
  let family = FONT_HEI
  let size = 62
  let weight = 600
  let align: TextAlign = 'center'
  let leftPct = 6
  let rightPct = 6
  let topPct: number | null = null
  let bottomPct = 11
  let lineHeight = 1.4
  let letterSpacing = 0
  let mode: TextSpec['mode'] = 'normal'
  let color = '#fff'

  if (isTitle) {
    weight = 700
    lineHeight = 1.25
    topPct = 12
    bottomPct = 0
    size = 97.2
    leftPct = 7
    rightPct = 7
    if (titleClass === 'left') {
      align = 'left'
    } else if (titleClass === 'serif') {
      family = FONT_SONG
      size = 110.2
      topPct = 13
      leftPct = 8
      rightPct = 8
    } else if (titleClass === 'thin') {
      size = 94
      weight = 300
      letterSpacing = 7.5
      leftPct = 8
      rightPct = 8
    } else if (titleClass === 'box') {
      family = FONT_HEI
      size = 82.1
      weight = 700
      topPct = 9
      mode = 'box'
      color = '#111'
    } else if (titleClass === 'bold') {
      size = 123.1
      weight = 800
      letterSpacing = 1.2
      leftPct = 8
      rightPct = 8
    }
  } else {
    if (clip.template === '手写') {
      family = FONT_KAI
      size = 77.8
      weight = 500
    } else if (clip.template === '徒步数据条') {
      size = 52.9
      weight = 600
      letterSpacing = 1.6
      mode = 'bar'
    } else if (clip.template === '片尾') {
      family = FONT_SONG
      size = 73.4
      bottomPct = 14
      weight = 600
    } else {
      size = 61.6
      weight = 600
    }
  }

  if (clip.font) family = FONT_OPTIONS.find((f) => f.value === clip.font)?.css ?? family
  if (clip.fontSizePx && clip.fontSizePx > 0) size = clip.fontSizePx
  if (clip.align) align = clip.align
  if (isTitle && titleClass === 'box' && clip.align) {
    /* 白底票签始终居中，保持预览一致 */
    align = 'center'
  }

  const defaultStroke = defaultStrokeFor(clip.template) && !(isTitle && titleClass === 'box')
  const stroke = clip.stroke === true ? true : clip.stroke === false ? false : defaultStroke
  const strokeWidth = isTitle ? (titleClass === 'bold' ? 4.5 : 3.2) : 2.4
  const strokeColor = isTitle && titleClass === 'bold' ? '#000' : isTitle ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.6)'

  ctx.font = `${weight} ${size}px ${family}`
  ;(ctx as unknown as { letterSpacing?: string }).letterSpacing = `${letterSpacing}px`
  const maxW = mode === 'box' ? 1e9 : Math.max(120, W - (leftPct + rightPct) * 0.01 * W)
  const rawLines = (clip.text ?? '').split('\n')
  const lines: string[] = []
  for (const para of rawLines) {
    if (!para) {
      lines.push('')
      continue
    }
    if (mode === 'box') {
      lines.push(para)
      continue
    }
    let line = ''
    for (const ch of Array.from(para)) {
      const test = line + ch
      if (line && ctx.measureText(test).width > maxW) {
        lines.push(line)
        line = ch
      } else {
        line = test
      }
    }
    if (line) lines.push(line)
  }

  return {
    lines,
    family,
    size,
    weight,
    color,
    align,
    leftPct,
    rightPct,
    topPct,
    bottomPct,
    lineHeight,
    letterSpacing,
    stroke,
    strokeWidth,
    strokeColor,
    shadowBlur: isTitle ? (titleClass === 'bold' ? 18 : 16) : 12,
    shadowY: isTitle ? 4 : 3,
    mode,
    isTitle
  }
}

function drawText(
  ctx: OffscreenCanvasRenderingContext2D,
  clip: Clip,
  local: number,
  titleClass: ExportTitleClass
): void {
  const text = clip.text ?? ''
  if (!text) return
  const tr = clipTransformAt(clip, local)
  const an = clipAnimAt(clip, local)
  const alpha = clamp01((tr.opacity / 100) * an.opacity)
  if (alpha <= 0) return

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = alpha
  ctx.filter = 'none'

  const spec = buildTextSpec(ctx, clip, titleClass)
  const lineH = spec.size * spec.lineHeight
  const totalH = spec.lines.length * lineH
  ctx.font = `${spec.weight} ${spec.size}px ${spec.family}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = spec.align === 'left' ? 'left' : spec.align === 'right' ? 'right' : 'center'
  const widths = spec.lines.map((l) => ctx.measureText(l).width)
  const maxLineW = widths.reduce((m, w) => Math.max(m, w), 0)

  let blockTop: number
  if (spec.topPct != null) blockTop = (spec.topPct / 100) * H
  else blockTop = H * (1 - spec.bottomPct / 100) - totalH

  const anchorX = spec.align === 'left' ? (spec.leftPct / 100) * W : spec.align === 'right' ? W - (spec.rightPct / 100) * W : W / 2

  // 以文字块自身中心为旋转 / 缩放轴心，与预览器一致
  let pivotX = W / 2
  if (spec.mode !== 'box' && spec.mode !== 'bar') {
    if (spec.align === 'left') pivotX = anchorX + maxLineW / 2
    else if (spec.align === 'right') pivotX = anchorX - maxLineW / 2
  }
  const pivotY = spec.mode === 'box' ? blockTop + (totalH + 22) / 2 : blockTop + totalH / 2
  ctx.translate(pivotX + ((tr.x + an.dx) / 100) * W, pivotY + ((tr.y + an.dy) / 100) * H)
  ctx.rotate((tr.rotate * Math.PI) / 180)
  const sc = (tr.scale / 100) * an.scale
  ctx.scale(sc, sc)
  ctx.translate(-pivotX, -pivotY)

  if (spec.mode === 'box') {
    const padX = 28
    const padY = 11
    const boxW = maxLineW + padX * 2
    const boxH = totalH + padY * 2
    const boxX = W / 2 - boxW / 2
    const boxY = blockTop
    const radius = 12
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.roundRect(boxX, boxY, boxW, boxH, radius)
    ctx.fill()
    ctx.restore()
  } else if (spec.mode === 'bar') {
    const barW = W * 0.56
    const barH = totalH + 26
    const barX = W / 2 - barW / 2
    const barY = blockTop - 13
    ctx.save()
    ctx.fillStyle = 'rgba(0,0,0,0.45)'
    ctx.beginPath()
    ctx.roundRect(barX, barY, barW, barH, 999)
    ctx.fill()
    ctx.restore()
  }

  for (let i = 0; i < spec.lines.length; i++) {
    const cy = blockTop + i * lineH + lineH / 2
    if (spec.stroke) {
      ctx.save()
      ctx.lineJoin = 'round'
      ctx.lineWidth = spec.strokeWidth
      ctx.strokeStyle = spec.strokeColor
      ctx.shadowColor = 'rgba(0,0,0,0.42)'
      ctx.shadowBlur = spec.shadowBlur
      ctx.shadowOffsetY = spec.shadowY
      ctx.strokeText(spec.lines[i], anchorX, cy)
      ctx.restore()
    }
    ctx.save()
    if (spec.stroke) {
      ctx.shadowColor = 'rgba(0,0,0,0.4)'
      ctx.shadowBlur = spec.shadowBlur * 0.6
      ctx.shadowOffsetY = spec.shadowY
    }
    ctx.fillStyle = spec.color
    ctx.fillText(spec.lines[i], anchorX, cy)
    ctx.restore()
  }
  ctx.restore()
}

function trackRank(order: string[] | undefined, id: string): number {
  if (!order) return trackNumber(id)
  const i = order.indexOf(id)
  return i < 0 ? 999 : i
}

function activeStickerIndex(
  clips: Clip[],
  id: string,
  hidden: Partial<Record<string, boolean>>,
  globalTime: number,
  order?: string[]
): number {
  const active = clips
    .filter(
      (c) =>
        c.kind === 'sticker' &&
        !hidden[c.track] &&
        globalTime >= c.start &&
        globalTime < c.start + c.duration
    )
    .sort((a, b) => trackRank(order, b.track) - trackRank(order, a.track) || a.start - b.start)
  return Math.max(0, active.findIndex((c) => c.id === id))
}

function drawSticker(
  ctx: OffscreenCanvasRenderingContext2D,
  clip: Clip,
  local: number,
  slotIndex: number,
  bitmap: ImageBitmap | null
): void {
  if (!bitmap) return
  const tr = clipTransformAt(clip, local)
  const an = clipAnimAt(clip, local)
  const alpha = clamp01((tr.opacity / 100) * an.opacity)
  if (alpha <= 0) return
  const slot = STICKER_SLOTS[slotIndex % STICKER_SLOTS.length]
  const box = 0.175 * W
  const cx = (slot.left / 100) * W + box / 2
  const cy = (slot.top / 100) * H + box / 2
  const sc = (tr.scale / 100) * an.scale

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = alpha
  ctx.filter = 'none'
  ctx.translate(cx + ((tr.x + an.dx) / 100) * box, cy + ((tr.y + an.dy) / 100) * box)
  ctx.rotate((tr.rotate * Math.PI) / 180)
  ctx.scale(sc, sc)
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 4
  ctx.drawImage(bitmap, -box / 2, -box / 2, box, box)
  ctx.restore()
}

/* ---------- 视觉片段包装（逐帧渲染成完整 1080×1920 画面） ---------- */

class VisualClip implements IClip {
  readonly meta: ClipMeta
  readonly ready: Promise<ClipMeta>
  private readonly clip: Clip
  private readonly input: ExportInput
  private readonly canvas: OffscreenCanvas
  private readonly ctx: OffscreenCanvasRenderingContext2D
  private base: MP4Clip | null = null
  private photo: ImageBitmap | null = null
  private sticker: ImageBitmap | null = null
  private readonly isMain: boolean
  private readonly isOverlayMedia: boolean
  private readonly isSticker: boolean

  constructor(clip: Clip, input: ExportInput, durationOverride?: number) {
    this.clip = clip
    this.input = input
    this.isMain = clip.track === 'V1' && (clip.kind === 'video' || clip.kind === 'photo')
    this.isOverlayMedia =
      clip.track !== 'V1' && (clip.kind === 'video' || clip.kind === 'photo')
    this.isSticker = clip.kind === 'sticker'
    const dur = durationOverride ?? clip.duration
    this.meta = { width: W, height: H, duration: Math.round(dur * 1e6) }
    this.canvas = new OffscreenCanvas(W, H)
    /* 仅主轨画面不透明；文字、贴纸、画中画轨必须保留透明通道，否则会盖住主轨 */
    this.ctx = this.canvas.getContext('2d', { alpha: !this.isMain })!
    this.ready = this.init().then(() => this.meta)
  }

  private async init(): Promise<void> {
    const c = this.clip
    if (this.isMain || this.isOverlayMedia) {
      const url = clipVideo(c)
      if (c.kind === 'video' && url) {
        const muted = Boolean(c.muted) || Boolean(this.input.trackMuted[c.track])
        const baseVol = Math.max(0, (c.volume ?? 100) / 100)
        const noAudio = muted || baseVol <= 0
        const opts = {
          __unsafe_hardwareAcceleration__: 'prefer-software' as const,
          ...(noAudio ? { audio: false as const } : { audio: { volume: baseVol } })
        }
        this.base = new MP4Clip(await fetchStream(url), opts)
        await this.base.ready
      } else {
        const imgUrl = clipImage(c)
        const res = await fetch(imgUrl)
        if (!res.ok) throw new Error(`读取照片失败：${imgUrl}`)
        this.photo = await createImageBitmap(await res.blob())
      }
    } else if (this.isSticker) {
      this.sticker = await stickerBitmap(c.icon)
    }
  }

  private drawMediaFrame(
    source: ImageBitmap | VideoFrame,
    sw: number,
    sh: number,
    local: number
  ): void {
    const c = this.clip
    const ctx = this.ctx
    const tr = clipTransformAt(c, local)
    const an = clipAnimAt(c, local)
    const alpha = clamp01((tr.opacity / 100) * an.opacity)
    if (alpha <= 0) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.translate(W / 2 + ((tr.x + an.dx) / 100) * W, H / 2 + ((tr.y + an.dy) / 100) * H)
    ctx.rotate((tr.rotate * Math.PI) / 180)
    const sx = (c.flipH ? -1 : 1) * (tr.scale / 100) * an.scale
    const sy = (c.flipV ? -1 : 1) * (tr.scale / 100) * an.scale
    ctx.scale(sx, sy)
    ctx.translate(-W / 2, -H / 2)
    /* 画中画先裁到自身画幅再缩放，否则 cover 溢出的内容会铺满整张画布 */
    if (!this.isMain) {
      ctx.beginPath()
      ctx.rect(0, 0, W, H)
      ctx.clip()
    }
    ctx.globalAlpha = alpha
    ctx.filter = clipCssFilter(c)
    drawMediaInto(ctx, source, sw, sh, this.input.fit)
    ctx.restore()
  }

  private drawMainFrame(source: ImageBitmap | VideoFrame | null, sw: number, sh: number, local: number): void {
    const c = this.clip
    const ctx = this.ctx
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    drawMainBackground(ctx, this.input.bgMode, source, sw, sh)
    ctx.restore()
    if (source) this.drawMediaFrame(source, sw, sh, local)

    const transDur = c.transitionDur ?? 0.4
    if ((c.transition === 'black' || c.transition === 'flash') && transDur > 0 && local < transDur) {
      const a = 1 - easeOutCubic(local / transDur)
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = a
      ctx.fillStyle = c.transition === 'flash' ? '#ffffff' : '#000000'
      ctx.fillRect(0, 0, W, H)
      ctx.restore()
    }
  }

  async tick(tUs: number): Promise<{ video?: VideoFrame | ImageBitmap | null; audio?: Float32Array[]; state: 'success' | 'done' }> {
    const c = this.clip
    const durUs = Math.max(0, Math.round(c.duration * 1e6))
    if (tUs > durUs + 1000) {
      return { state: 'success' }
    }
    const local = Math.max(0, Math.min(tUs / 1e6, c.duration))
    const ctx = this.ctx

    if (this.isMain || this.isOverlayMedia) {
      let source: ImageBitmap | VideoFrame | null = null
      let sw = 0
      let sh = 0
      let audio: Float32Array[] = []
      if (this.base) {
        const srcUs = Math.round(sourceTimeAt(c, local) * 1e6)
        const ret = await this.base.tick(srcUs)
        audio = ret.audio ?? []
        if (ret.video) {
          source = ret.video
          sw = ret.video.displayWidth
          sh = ret.video.displayHeight
        }
      } else if (this.photo) {
        source = this.photo
        sw = this.photo.width
        sh = this.photo.height
      }
      if (!source) {
        return { state: 'success', audio }
      }
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.filter = 'none'
      ctx.clearRect(0, 0, W, H)
      ctx.restore()
      if (this.isMain) this.drawMainFrame(source, sw, sh, local)
      else this.drawMediaFrame(source, sw, sh, local)
      if (c.kind === 'video' && source instanceof VideoFrame) source.close()
      const bmp = this.canvas.transferToImageBitmap()
      return { video: bmp, audio, state: 'success' }
    }

    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    ctx.clearRect(0, 0, W, H)
    ctx.restore()

    if (c.kind === 'text') {
      drawText(ctx, c, local, this.input.titleClass)
    } else if (this.isSticker) {
      const globalTime = c.start + local
      const slot = activeStickerIndex(this.input.clips, c.id, this.input.trackHidden, globalTime, this.input.trackOrder)
      drawSticker(ctx, c, local, slot, this.sticker)
    }
    const out = this.canvas.transferToImageBitmap()
    return { video: out, state: 'success' }
  }

  async clone(): Promise<this> {
    return this
  }

  destroy(): void {
    this.base?.destroy()
    this.base = null
  }
}

/* ---------- 音频片段包装（按片段音量 / 淡入淡出缩放 PCM） ---------- */

class GainAudioClip implements IClip {
  readonly meta: ClipMeta
  readonly ready: Promise<ClipMeta>
  private readonly clip: Clip
  private readonly base: AudioClip
  private playable: AudioClip
  private readonly durUs: number

  constructor(clip: Clip, stream: ReadableStream<Uint8Array>, loop: boolean) {
    this.clip = clip
    this.durUs = Math.round(clip.duration * 1e6)
    this.meta = { width: 0, height: 0, duration: this.durUs }
    this.base = new AudioClip(stream, { loop: false })
    this.playable = this.base
    this.ready = this.base.ready.then(async () => {
      try {
        const chans = this.base.getPCMData()
        if (chans.length && chans[0]?.length) {
          const sr = 48000
          const speed = Math.max(0.25, Math.min(4, clip.speed ?? 1))
          const start = (clip.sourceStart ?? 0) * sr
          const minLen = Math.min(...chans.map((ch) => ch.length))
          const available = Math.max(0, Math.floor((minLen - start) / speed))
          const outLen = Math.max(1, Math.min(Math.round(clip.duration * sr), available))
          const sliced = chans.map((ch) => {
            const out = new Float32Array(outLen)
            for (let i = 0; i < outLen; i++) {
              const idx = Math.round(start + i * speed)
              out[i] = idx >= 0 && idx < ch.length ? ch[idx] : 0
            }
            return out
          })
          const trimmed = new AudioClip(sliced, { loop })
          await trimmed.ready
          this.playable = trimmed
          this.base.destroy()
        }
      } catch {
        this.playable = this.base
      }
      return this.meta
    })
  }

  async tick(tUs: number): Promise<{ audio?: Float32Array[]; state: 'success' | 'done' }> {
    if (tUs >= this.durUs) return { audio: [], state: 'done' }
    const ret = await this.playable.tick(tUs)
    const audio = ret.audio ?? []
    const t = tUs / 1e6
    const dur = this.clip.duration
    let gain = Math.max(0, (this.clip.volume ?? 100) / 100)
    const fadeIn = this.clip.fadeIn ?? 0
    const fadeOut = this.clip.fadeOut ?? 0
    if (fadeIn > 0 && t < fadeIn) gain *= t / fadeIn
    if (fadeOut > 0 && dur - t < fadeOut) gain *= Math.max(0, (dur - t) / fadeOut)
    let out = audio
    if (gain !== 1 && audio.length) {
      out = audio.map((ch) => {
        const copy = new Float32Array(ch.length)
        for (let i = 0; i < ch.length; i++) copy[i] = ch[i] * gain
        return copy
      })
    }
    return { audio: out, state: ret.state }
  }

  async clone(): Promise<this> {
    return this
  }

  destroy(): void {
    try {
      this.playable.destroy()
    } catch {
      /* 已释放 */
    }
    if (this.playable !== this.base) {
      try {
        this.base.destroy()
      } catch {
        /* 已释放 */
      }
    }
  }
}

/* ---------- 入口 ---------- */

export async function exportProject(input: ExportInput): Promise<ExportResult> {
  const duration = roundFrame(input.duration)
  if (duration <= 0) throw new Error('时间线为空，没有可导出的内容')

  const width = W
  const height = H
  const bitrate = 10_000_000
  const fps = 30
  const supported = await Combinator.isSupported({ width, height, bitrate })
  if (!supported) {
    throw new Error('当前系统的视频编码器不支持 1080×1920 H.264 导出')
  }

  const com = new Combinator({
    width,
    height,
    bitrate,
    fps,
    bgColor: '#000',
    /* 硬件编码器在部分 Windows 显卡驱动下会与解码器争用导致首帧卡死，固定软件编码 */
    __unsafe_hardwareAcceleration__: 'prefer-software'
  })

  const cleanupClips: { destroy(): void }[] = []

  try {
    const clips = input.clips
    /* 主轨：按起点排序，叠化时延长前一段以承接交叉淡入 */
    const mains = input.trackHidden.V1
      ? []
      : clips
          .filter((c) => c.track === 'V1' && (c.kind === 'video' || c.kind === 'photo'))
          .sort((a, b) => a.start - b.start)

    for (let i = 0; i < mains.length; i++) {
      const c = mains[i]
      const prev = mains[i - 1]
      const next = mains[i + 1]
      let extra = 0
      if (
        next &&
        next.transition === 'dissolve' &&
        Math.abs(next.start - (c.start + c.duration)) < 0.03
      ) {
        extra = next.transitionDur ?? 0.4
      }
      const vc = new VisualClip(c, input, c.duration + extra)
      cleanupClips.push(vc)
      const spr = new OffscreenSprite(vc)
      spr.time.offset = Math.round(c.start * 1e6)
      spr.time.duration = Math.round((c.duration + extra) * 1e6)
      spr.zIndex = 100 + i
      if (
        prev &&
        c.transition === 'dissolve' &&
        Math.abs(c.start - (prev.start + prev.duration)) < 0.03
      ) {
        const fadeUs = Math.round((c.transitionDur ?? 0.4) * 1e6)
        spr.setAnimation(
          { '0%': { opacity: 0 }, '100%': { opacity: 1 } },
          { duration: fadeUs, iterCount: 1 }
        )
      }
      await com.addSprite(spr)
    }

    /* 文字：任意轨道都参与渲染，片名下、其余在上，同层按轨道从下到上 */
    const texts = clips
      .filter((c) => c.kind === 'text' && !input.trackHidden[c.track])
      .sort(
        (a, b) =>
          (a.template === '片名' ? 0 : 1) - (b.template === '片名' ? 0 : 1) ||
          trackRank(input.trackOrder, b.track) - trackRank(input.trackOrder, a.track) ||
          a.start - b.start
      )
    for (let i = 0; i < texts.length; i++) {
      const c = texts[i]
      const vc = new VisualClip(c, input)
      cleanupClips.push(vc)
      const spr = new OffscreenSprite(vc)
      spr.time.offset = Math.round(c.start * 1e6)
      spr.time.duration = Math.round(c.duration * 1e6)
      spr.zIndex = 400 + i
      await com.addSprite(spr)
    }

    /* 叠加层：非主轨的视频 / 照片与任意轨道的贴纸，按轨道从下到上叠放 */
    const overlays = clips
      .filter(
        (c) =>
          !input.trackHidden[c.track] &&
          ((c.kind === 'sticker') ||
            ((c.kind === 'video' || c.kind === 'photo') && c.track !== 'V1'))
      )
      .sort(
        (a, b) =>
          trackRank(input.trackOrder, b.track) - trackRank(input.trackOrder, a.track) ||
          a.start - b.start
      )
    for (let i = 0; i < overlays.length; i++) {
      const c = overlays[i]
      const vc = new VisualClip(c, input)
      cleanupClips.push(vc)
      const spr = new OffscreenSprite(vc)
      spr.time.offset = Math.round(c.start * 1e6)
      spr.time.duration = Math.round(c.duration * 1e6)
      spr.zIndex = 200 + i
      await com.addSprite(spr)
    }

    /* 音频：任意轨道上的配乐、音效与录音；A1 轨道为循环配乐 */
    const audioClips = clips.filter((c) => c.kind === 'audio' || c.kind === 'sfx')
    for (const c of audioClips) {
      if (input.trackHidden[c.track] || input.trackMuted[c.track] || c.muted) continue
      const url = clipAudio(c)
      if (!url) continue
      const loop = c.track === 'A1'
      const stream = await fetchStream(url)
      const ac = new GainAudioClip(c, stream, loop)
      cleanupClips.push(ac)
      await ac.ready
      const spr = new OffscreenSprite(ac)
      spr.time.offset = Math.round(c.start * 1e6)
      spr.time.duration = Math.round(c.duration * 1e6)
      spr.zIndex = 10
      await com.addSprite(spr)
    }

    const offProgress = com.on('OutputProgress', (p) => input.onProgress?.(Math.max(0, Math.min(1, p ?? 0)) * 100))
    const stream = com.output({ maxTime: Math.round(duration * 1e6) })
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value && value.length) {
        chunks.push(value)
        total += value.length
      }
    }
    offProgress()
    if (!total) throw new Error('编码器没有输出视频数据')
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    return { bytes, duration }
  } finally {
    for (const cl of cleanupClips) {
      try {
        cl.destroy()
      } catch {
        /* 已释放 */
      }
    }
    try {
      com.destroy()
    } catch {
      /* 已释放 */
    }
  }
}

import { computed, nextTick, onBeforeUnmount, onMounted, ref, type CSSProperties, type Ref } from 'vue'

interface PaneResizeOptions {
  axis: 'x' | 'y'
  min: number
  max: number
  invert?: boolean
  storageKey: string
  defaultPx?: (viewport: number) => number
  reserve?: (viewport: number) => number
}

let sizeTipEl: HTMLDivElement | null = null
let sizeTipTimer = 0

function ensureSizeTip(): HTMLDivElement {
  if (sizeTipEl && sizeTipEl.isConnected) return sizeTipEl
  const el = document.createElement('div')
  el.className = 'pane-size-tip'
  el.setAttribute('aria-hidden', 'true')
  document.body.appendChild(el)
  sizeTipEl = el
  return el
}

function showSizeTip(size: number, x: number, y: number): void {
  if (sizeTipTimer) {
    window.clearTimeout(sizeTipTimer)
    sizeTipTimer = 0
  }
  const el = ensureSizeTip()
  const text = `${Math.round(size)} px`
  if (el.textContent !== text) el.textContent = text
  const tipW = 64
  const tipH = 24
  let left = x + 14
  let top = y + 18
  if (left + tipW > window.innerWidth - 6) left = x - tipW - 12
  if (top + tipH > window.innerHeight - 6) top = y - tipH - 12
  el.style.left = `${Math.max(6, Math.round(left))}px`
  el.style.top = `${Math.max(6, Math.round(top))}px`
  el.classList.add('on')
}

function hideSizeTip(delay = 0): void {
  if (!sizeTipEl) return
  if (sizeTipTimer) {
    window.clearTimeout(sizeTipTimer)
    sizeTipTimer = 0
  }
  if (delay <= 0) {
    sizeTipEl.classList.remove('on')
    return
  }
  sizeTipTimer = window.setTimeout(() => {
    sizeTipEl?.classList.remove('on')
    sizeTipTimer = 0
  }, delay)
}

/**
 * 可拖拽分栏：支持横向（左右面板）与纵向（时间线高度），
 * 拖拽、方向键、双击 / Home 复位、Esc 取消拖拽、尺寸持久化到 localStorage。
 */
export function usePaneResize(paneEl: Ref<HTMLElement | null>, opts: PaneResizeOptions) {
  const prop = opts.axis === 'x' ? 'width' : 'height'
  const bodyClass = opts.axis === 'x' ? 'col-resizing' : 'row-resizing'

  function readSaved(): number | null {
    try {
      const v = Number(window.localStorage.getItem(opts.storageKey))
      return Number.isFinite(v) && v > 0 ? v : null
    } catch {
      return null
    }
  }

  const saved = ref<number | null>(readSaved())
  const viewport = ref(opts.axis === 'x' ? window.innerWidth : window.innerHeight)
  const resizing = ref(false)

  const maxAllowed = computed(() => {
    const reserve = opts.reserve?.(viewport.value) ?? 0
    const cap = Math.max(opts.min, viewport.value - reserve)
    return Math.max(opts.min, Math.min(opts.max, cap))
  })

  const widthPx = computed(() => {
    const base = saved.value ?? opts.defaultPx?.(viewport.value) ?? opts.min
    return Math.round(Math.min(maxAllowed.value, Math.max(opts.min, base)))
  })

  const style = computed<CSSProperties>(() =>
    opts.axis === 'x' ? { width: `${widthPx.value}px` } : { height: `${widthPx.value}px` }
  )

  let startCoord = 0
  let startSize = 0
  let startInline = ''
  let pendingX = 0
  let pendingY = 0
  let pendingCoord = 0
  let dragSize: number | null = null
  let captureEl: HTMLElement | null = null
  let captureId: number | null = null
  let moved = false
  let rafId = 0

  function clamp(v: number): number {
    return Math.round(Math.min(maxAllowed.value, Math.max(opts.min, v)))
  }

  function persist(v: number | null): void {
    try {
      if (v == null) window.localStorage.removeItem(opts.storageKey)
      else window.localStorage.setItem(opts.storageKey, String(v))
    } catch {
      /* localStorage 不可用时仅本次会话生效 */
    }
  }

  function setSize(v: number, save: boolean): number {
    const next = clamp(v)
    saved.value = next
    if (save) persist(next)
    return next
  }

  function currentPx(): number {
    const rect = paneEl.value?.getBoundingClientRect()
    const measured = opts.axis === 'x' ? rect?.width : rect?.height
    return Math.round(measured ?? widthPx.value)
  }

  function flashSizeTip(size?: number): void {
    const rect = paneEl.value?.getBoundingClientRect()
    if (!rect) return
    if (opts.axis === 'x') showSizeTip(size ?? Math.round(rect.width), rect.right + 4, rect.top + 64)
    else showSizeTip(size ?? Math.round(rect.height), rect.left + Math.min(rect.width / 2, 420), rect.top + 12)
    hideSizeTip(800)
  }

  function coordOf(e: PointerEvent): number {
    return opts.axis === 'x' ? e.clientX : e.clientY
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return
    e.preventDefault()
    const target = e.currentTarget as HTMLElement | null
    target?.focus?.({ preventScroll: true })
    resizing.value = true
    moved = false
    startCoord = coordOf(e)
    pendingCoord = startCoord
    pendingX = e.clientX
    pendingY = e.clientY
    startSize = currentPx()
    startInline = paneEl.value?.style[prop] ?? ''
    captureEl = target
    captureId = e.pointerId
    try {
      captureEl?.setPointerCapture(e.pointerId)
    } catch {
      captureEl = null
    }
    document.body.classList.add(bodyClass)
    window.addEventListener('pointermove', onPointerMove, true)
    window.addEventListener('pointerup', onPointerUp, true)
    window.addEventListener('pointercancel', onPointerUp, true)
    window.addEventListener('keydown', onDragKey, true)
  }

  function applyDrag(): void {
    rafId = 0
    if (!resizing.value) return
    const delta = (pendingCoord - startCoord) * (opts.invert ? -1 : 1)
    const next = clamp(startSize + delta)
    dragSize = next
    const el = paneEl.value
    if (el) el.style[prop] = `${next}px`
    if (moved) showSizeTip(next, pendingX, pendingY)
  }

  function onPointerMove(e: PointerEvent): void {
    if (!resizing.value) return
    if (captureId != null && e.pointerId !== captureId) return
    pendingCoord = coordOf(e)
    pendingX = e.clientX
    pendingY = e.clientY
    if (pendingCoord !== startCoord) moved = true
    if (!rafId) rafId = window.requestAnimationFrame(applyDrag)
  }

  function endDrag(restore: boolean, e?: PointerEvent): void {
    if (!resizing.value) return
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    const el = paneEl.value
    if (restore) {
      if (el) el.style[prop] = startInline
      dragSize = null
    } else if (moved) {
      if (e?.type === 'pointerup') {
        pendingCoord = coordOf(e)
        pendingX = e.clientX
        pendingY = e.clientY
        const delta = (pendingCoord - startCoord) * (opts.invert ? -1 : 1)
        const next = clamp(startSize + delta)
        dragSize = next
        if (el) el.style[prop] = `${next}px`
      }
      if (dragSize != null) {
        saved.value = dragSize
        dragSize = null
      }
    }
    resizing.value = false
    moved = false
    if (captureEl && captureId != null) {
      try {
        if (captureEl.hasPointerCapture(captureId)) captureEl.releasePointerCapture(captureId)
      } catch {
        /* ignore */
      }
    }
    captureEl = null
    captureId = null
    document.body.classList.remove(bodyClass)
    window.removeEventListener('pointermove', onPointerMove, true)
    window.removeEventListener('pointerup', onPointerUp, true)
    window.removeEventListener('pointercancel', onPointerUp, true)
    window.removeEventListener('keydown', onDragKey, true)
    hideSizeTip()
    if (!restore && saved.value != null) persist(saved.value)
  }

  function onPointerUp(e: PointerEvent): void {
    if (!resizing.value) return
    endDrag(e.type === 'pointercancel', e)
  }

  function onDragKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !resizing.value) return
    e.preventDefault()
    e.stopPropagation()
    endDrag(true)
  }

  function reset(): void {
    saved.value = null
    persist(null)
    void nextTick(() => flashSizeTip())
  }

  function onKeyDown(e: KeyboardEvent): void {
    const incKey =
      opts.axis === 'x' ? (opts.invert ? 'ArrowLeft' : 'ArrowRight') : opts.invert ? 'ArrowUp' : 'ArrowDown'
    const decKey =
      opts.axis === 'x' ? (opts.invert ? 'ArrowRight' : 'ArrowLeft') : opts.invert ? 'ArrowDown' : 'ArrowUp'
    if (e.key === incKey || e.key === decKey) {
      e.preventDefault()
      e.stopPropagation()
      const step = e.shiftKey ? 48 : 16
      const next = setSize(currentPx() + (e.key === incKey ? step : -step), true)
      flashSizeTip(next)
    } else if (e.key === 'Home') {
      e.preventDefault()
      e.stopPropagation()
      reset()
    }
  }

  function onWinResize(): void {
    viewport.value = opts.axis === 'x' ? window.innerWidth : window.innerHeight
  }

  onMounted(() => window.addEventListener('resize', onWinResize))
  onBeforeUnmount(() => {
    if (resizing.value) endDrag(true)
    hideSizeTip()
    window.removeEventListener('resize', onWinResize)
  })

  return {
    style,
    resizing,
    widthPx,
    maxAllowed,
    onPointerDown,
    onKeyDown,
    reset
  }
}

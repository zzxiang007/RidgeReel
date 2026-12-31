<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Pause, Play, Plus } from 'lucide-vue-next'
import { MUSIC_LIST, SFX_LIST, type StickerItem } from '@/domain'
import { musicAudio, sfxAudio } from '@/ui/audio'
import { stickerIcon } from '@/ui/stickerIcons'
import { useProjectStore } from '@/stores/project'

const store = useProjectStore()

const currentMusic = computed(() => store.clips.find((c) => c.track === 'A1')?.name ?? '')
const playingKey = ref<string | null>(null)
let audioEl: HTMLAudioElement | null = null

function stopAudition(): void {
  if (audioEl) {
    audioEl.pause()
    audioEl.currentTime = 0
  }
  playingKey.value = null
}

function togglePlay(key: string, url: string | null): void {
  if (playingKey.value === key) {
    stopAudition()
    return
  }
  if (!url) {
    store.showToast('未找到试听音频')
    return
  }
  stopAudition()
  if (!audioEl) {
    audioEl = new Audio()
    audioEl.addEventListener('ended', () => {
      playingKey.value = null
    })
  }
  audioEl.src = url
  audioEl.volume = 0.75
  audioEl.currentTime = 0
  playingKey.value = key
  void audioEl.play().catch(() => {
    playingKey.value = null
    store.showToast('无法播放试听音频')
  })
}

function auditionMusic(m: { name: string }): void {
  togglePlay(`music:${m.name}`, musicAudio(m.name))
}

function auditionSfx(s: StickerItem): void {
  togglePlay(`sfx:${s.name}`, sfxAudio(s.name))
}

function addSfx(s: StickerItem): void {
  store.addSfx(s.name)
}

watch(
  () => store.playing,
  (v) => {
    if (v) stopAudition()
  }
)

onBeforeUnmount(() => {
  if (audioEl) audioEl.pause()
})

function bars(seed: string, n = 30): number[] {
  let h = 11
  for (let i = 0; i < seed.length; i++) h = (h * 33 + seed.charCodeAt(i)) >>> 0
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    h = (h * 1103515245 + 12345) >>> 0
    const env = Math.sin(((i + 0.5) / n) * Math.PI) * 0.5 + 0.5
    out.push(Math.max(0.16, ((h % 100) / 100) * env))
  }
  return out
}
</script>

<template>
  <div class="panel">
    <div class="panel-body pb-top">
      <h3 class="section-title first">音乐库 <i class="sec-count">{{ MUSIC_LIST.length }}</i></h3>
      <ul class="music-list">
        <li
          v-for="m in MUSIC_LIST"
          :key="m.name"
          class="music-row"
          :class="{ current: currentMusic === m.name }"
        >
          <div class="music-top">
            <div class="music-meta">
              <span class="music-name">{{ m.name }}</span>
              <span class="music-desc">{{ m.desc }}</span>
            </div>
            <span v-if="currentMusic === m.name" class="using">使用中</span>
            <span v-else class="music-dur num">{{ m.dur }}s</span>
            <button
              class="icon-btn sm"
              :class="{ auditioning: playingKey === `music:${m.name}` }"
              :title="playingKey === `music:${m.name}` ? `停止试听 ${m.name}` : `试听 ${m.name}`"
              @click="auditionMusic(m)"
            >
              <Pause v-if="playingKey === `music:${m.name}`" :size="13" :stroke-width="1.8" />
              <Play v-else :size="13" :stroke-width="1.8" />
            </button>
            <button class="icon-btn sm" :title="`使用「${m.name}」`" @click="store.setMusic(m)">
              <Plus :size="15" :stroke-width="1.8" />
            </button>
          </div>
          <svg class="music-wave" viewBox="0 0 30 10" preserveAspectRatio="none" aria-hidden="true">
            <rect
              v-for="(h, i) in bars(m.name)"
              :key="i"
              :x="i"
              :y="5 - h * 4.5"
              width="0.55"
              :height="Math.max(0.8, h * 9)"
            />
          </svg>
        </li>
      </ul>

      <h3 class="section-title">音效库 <i class="sec-count">{{ SFX_LIST.length }}</i></h3>
      <div class="sfx-grid">
        <div
          v-for="s in SFX_LIST"
          :key="s.name"
          class="sfx-tile"
          :class="{ auditioning: playingKey === `sfx:${s.name}` }"
        >
          <button class="sfx-main" :title="`试听：${s.name}`" @click="auditionSfx(s)">
            <component :is="stickerIcon(s.icon)" :size="16" :stroke-width="1.7" />
            <span class="sfx-name">{{ s.name }}</span>
            <Pause
              v-if="playingKey === `sfx:${s.name}`"
              :size="11"
              :stroke-width="2"
              class="sfx-state"
            />
            <Play v-else :size="11" :stroke-width="2" class="sfx-state" />
          </button>
          <button class="sfx-add" :title="`添加到音效轨：${s.name}`" @click="addSfx(s)">
            <Plus :size="14" :stroke-width="2" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sec-count {
  font-style: normal;
  font-weight: 500;
  color: var(--text-3);
  margin-left: 2px;
}
.music-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.music-row {
  padding: 7px 4px 7px 9px;
  border-radius: 8px;
  transition: background-color 0.12s ease;
}
.music-row:hover {
  background: var(--hover);
}
.music-row.current {
  background: var(--accent-10);
}
.music-top {
  display: flex;
  align-items: center;
  gap: 2px;
}
.music-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.music-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.music-desc {
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.using {
  flex: none;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent);
  padding: 2px 6px;
  border-radius: 999px;
  background: var(--accent-16);
  margin-right: 2px;
}
.music-dur {
  flex: none;
  font-size: 11px;
  color: var(--text-3);
  margin-right: 2px;
}
.icon-btn.sm {
  width: 24px;
  height: 24px;
}
.music-wave {
  display: block;
  width: 100%;
  height: 10px;
  margin-top: 4px;
  opacity: 0.75;
}
.music-wave rect {
  fill: rgba(0, 113, 227, 0.34);
}
.music-row:hover .music-wave rect,
.music-row.current .music-wave rect {
  fill: rgba(0, 113, 227, 0.62);
}
.sfx-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(122px, 1fr));
  gap: 6px;
}
.sfx-tile {
  display: flex;
  align-items: center;
  height: 34px;
  border-radius: 8px;
  background: var(--surface-2);
  box-shadow: inset 0 0 0 1px var(--line-soft);
  color: var(--text-2);
  font-size: 12px;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}
.sfx-tile:hover {
  background: var(--surface);
  box-shadow: inset 0 0 0 1px var(--line-input);
  color: var(--text-1);
}
.sfx-tile.auditioning {
  background: var(--accent-10);
  box-shadow: inset 0 0 0 1px var(--accent-30);
  color: var(--accent);
}
.sfx-main {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 2px 0 8px;
  color: inherit;
  text-align: left;
}
.sfx-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sfx-state {
  flex: none;
  opacity: 0;
  transition: opacity 0.12s;
}
.sfx-tile:hover .sfx-state,
.sfx-tile.auditioning .sfx-state {
  opacity: 0.7;
}
.sfx-add {
  flex: none;
  width: 25px;
  height: 24px;
  margin-right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: var(--text-3);
  transition:
    background 0.12s,
    color 0.12s;
}
.sfx-add:hover {
  background: var(--accent);
  color: #fff;
}
.sfx-tile.auditioning .sfx-add:hover {
  background: var(--accent-hover);
}
.icon-btn.sm.auditioning {
  background: var(--accent-16);
  color: var(--accent);
}
</style>

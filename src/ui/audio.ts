import m1 from '@/assets/audio/music/m1.mp3?url'
import m2 from '@/assets/audio/music/m2.mp3?url'
import m3 from '@/assets/audio/music/m3.mp3?url'
import m4 from '@/assets/audio/music/m4.mp3?url'
import m5 from '@/assets/audio/music/m5.mp3?url'
import m6 from '@/assets/audio/music/m6.mp3?url'
import m7 from '@/assets/audio/music/m7.mp3?url'
import bird from '@/assets/audio/sfx/bird.mp3?url'
import stream from '@/assets/audio/sfx/stream.mp3?url'
import wind from '@/assets/audio/sfx/wind.mp3?url'
import forest from '@/assets/audio/sfx/forest.mp3?url'
import rain from '@/assets/audio/sfx/rain.mp3?url'
import steps from '@/assets/audio/sfx/steps.mp3?url'
import shutter from '@/assets/audio/sfx/shutter.mp3?url'
import whoosh from '@/assets/audio/sfx/whoosh.mp3?url'
import waterfall from '@/assets/audio/sfx/waterfall.mp3?url'
import creek from '@/assets/audio/sfx/creek.mp3?url'
import leaves from '@/assets/audio/sfx/leaves.mp3?url'
import morning from '@/assets/audio/sfx/morning.mp3?url'
import gravel from '@/assets/audio/sfx/gravel.mp3?url'
import splash from '@/assets/audio/sfx/splash.mp3?url'
import night from '@/assets/audio/sfx/night.mp3?url'
import breeze from '@/assets/audio/sfx/breeze.mp3?url'

/** 内置音频：Mixkit 免费音乐与音效，来源见 docs/素材来源.md */
export const MUSIC_AUDIO: Record<string, string> = {
  '木吉他 · 轻快': m1,
  轻钢琴: m2,
  慢节奏氛围: m3,
  '乡间阳光 · 轻快': m4,
  山谷日落: m5,
  林中薄雾: m6,
  轻快微笑: m7
}

export const SFX_AUDIO: Record<string, string> = {
  鸟鸣: bird,
  溪水: stream,
  山风: wind,
  松涛: forest,
  雨声: rain,
  脚步: steps,
  快门: shutter,
  whoosh,
  瀑布: waterfall,
  林溪: creek,
  落叶: leaves,
  晨鸟: morning,
  碎石: gravel,
  水花: splash,
  虫鸣: night,
  微风: breeze
}

export function musicAudio(name?: string): string | null {
  return (name && MUSIC_AUDIO[name]) || null
}

export function sfxAudio(name?: string): string | null {
  return (name && SFX_AUDIO[name]) || null
}

export function clipAudio(clip: { kind: string; name: string; audioSrc?: string }): string | null {
  if (clip.audioSrc) return clip.audioSrc
  return clip.kind === 'audio' ? musicAudio(clip.name) : sfxAudio(clip.name)
}

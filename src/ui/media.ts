import { MEDIA_LIBRARY, type Clip, type MediaAsset } from '@/domain'

import a1Video from '@/assets/media/videos/a1.mp4?url'
import a2Video from '@/assets/media/videos/a2.mp4?url'
import a3Video from '@/assets/media/videos/a3.mp4?url'
import a4Video from '@/assets/media/videos/a4.mp4?url'
import a5Video from '@/assets/media/videos/a5.mp4?url'
import a6Video from '@/assets/media/videos/a6.mp4?url'
import b1Video from '@/assets/media/videos/b1.mp4?url'
import b2Video from '@/assets/media/videos/b2.mp4?url'
import b3Video from '@/assets/media/videos/b3.mp4?url'
import b4Video from '@/assets/media/videos/b4.mp4?url'
import c1Video from '@/assets/media/videos/c1.mp4?url'
import c2Video from '@/assets/media/videos/c2.mp4?url'
import c3Video from '@/assets/media/videos/c3.mp4?url'
import c4Video from '@/assets/media/videos/c4.mp4?url'
import c5Video from '@/assets/media/videos/c5.mp4?url'
import c6Video from '@/assets/media/videos/c6.mp4?url'
import c7Video from '@/assets/media/videos/c7.mp4?url'
import c8Video from '@/assets/media/videos/c8.mp4?url'
import c9Video from '@/assets/media/videos/c9.mp4?url'
import c10Video from '@/assets/media/videos/c10.mp4?url'
import c11Video from '@/assets/media/videos/c11.mp4?url'
import c12Video from '@/assets/media/videos/c12.mp4?url'
import c13Video from '@/assets/media/videos/c13.mp4?url'

import a1Poster from '@/assets/media/posters/a1.jpg'
import a2Poster from '@/assets/media/posters/a2.jpg'
import a3Poster from '@/assets/media/posters/a3.jpg'
import a4Poster from '@/assets/media/posters/a4.jpg'
import a5Poster from '@/assets/media/posters/a5.jpg'
import a6Poster from '@/assets/media/posters/a6.jpg'
import b1Poster from '@/assets/media/posters/b1.jpg'
import b2Poster from '@/assets/media/posters/b2.jpg'
import b3Poster from '@/assets/media/posters/b3.jpg'
import b4Poster from '@/assets/media/posters/b4.jpg'
import c1Poster from '@/assets/media/posters/c1.jpg'
import c2Poster from '@/assets/media/posters/c2.jpg'
import c3Poster from '@/assets/media/posters/c3.jpg'
import c4Poster from '@/assets/media/posters/c4.jpg'
import c5Poster from '@/assets/media/posters/c5.jpg'
import c6Poster from '@/assets/media/posters/c6.jpg'
import c7Poster from '@/assets/media/posters/c7.jpg'
import c8Poster from '@/assets/media/posters/c8.jpg'
import c9Poster from '@/assets/media/posters/c9.jpg'
import c10Poster from '@/assets/media/posters/c10.jpg'
import c11Poster from '@/assets/media/posters/c11.jpg'
import c12Poster from '@/assets/media/posters/c12.jpg'
import c13Poster from '@/assets/media/posters/c13.jpg'

import p1Photo from '@/assets/media/photos/p1.jpg'
import p2Photo from '@/assets/media/photos/p2.jpg'
import p3Photo from '@/assets/media/photos/p3.jpg'
import p4Photo from '@/assets/media/photos/p4.jpg'
import p5Photo from '@/assets/media/photos/p5.jpg'
import p6Photo from '@/assets/media/photos/p6.jpg'
import p7Photo from '@/assets/media/photos/p7.jpg'
import p8Photo from '@/assets/media/photos/p8.jpg'
import p9Photo from '@/assets/media/photos/p9.jpg'
import p10Photo from '@/assets/media/photos/p10.jpg'
import p11Photo from '@/assets/media/photos/p11.jpg'
import p12Photo from '@/assets/media/photos/p12.jpg'
import scene0 from '@/assets/media/photos/scene-0.jpg'
import scene1 from '@/assets/media/photos/scene-1.jpg'
import scene2 from '@/assets/media/photos/scene-2.jpg'
import scene3 from '@/assets/media/photos/scene-3.jpg'
import scene4 from '@/assets/media/photos/scene-4.jpg'
import scene5 from '@/assets/media/photos/scene-5.jpg'

export interface MediaSource {
  poster: string
  video?: string
}

/** 内置素材：Mixkit 免费视频（720p）与 Unsplash 免费照片，授权见 docs/素材来源.md */
export const MEDIA_SOURCES: Record<string, MediaSource> = {
  a1: { poster: a1Poster, video: a1Video },
  a2: { poster: a2Poster, video: a2Video },
  a3: { poster: a3Poster, video: a3Video },
  a4: { poster: a4Poster, video: a4Video },
  a5: { poster: a5Poster, video: a5Video },
  a6: { poster: a6Poster, video: a6Video },
  b1: { poster: b1Poster, video: b1Video },
  b2: { poster: b2Poster, video: b2Video },
  b3: { poster: b3Poster, video: b3Video },
  b4: { poster: b4Poster, video: b4Video },
  c1: { poster: c1Poster, video: c1Video },
  c2: { poster: c2Poster, video: c2Video },
  c3: { poster: c3Poster, video: c3Video },
  c4: { poster: c4Poster, video: c4Video },
  c5: { poster: c5Poster, video: c5Video },
  c6: { poster: c6Poster, video: c6Video },
  c7: { poster: c7Poster, video: c7Video },
  c8: { poster: c8Poster, video: c8Video },
  c9: { poster: c9Poster, video: c9Video },
  c10: { poster: c10Poster, video: c10Video },
  c11: { poster: c11Poster, video: c11Video },
  c12: { poster: c12Poster, video: c12Video },
  c13: { poster: c13Poster, video: c13Video },
  p1: { poster: p1Photo },
  p2: { poster: p2Photo },
  p3: { poster: p3Photo },
  p4: { poster: p4Photo },
  p5: { poster: p5Photo },
  p6: { poster: p6Photo },
  p7: { poster: p7Photo },
  p8: { poster: p8Photo },
  p9: { poster: p9Photo },
  p10: { poster: p10Photo },
  p11: { poster: p11Photo },
  p12: { poster: p12Photo }
}

/** 6 套模板对应的竖版场景图 */
export const SCENE_IMAGES: string[] = [scene0, scene1, scene2, scene3, scene4, scene5]

export function assetPoster(id: string): string {
  return MEDIA_SOURCES[id]?.poster ?? SCENE_IMAGES[0]
}

export function assetImage(asset: MediaAsset): string {
  return asset.src ?? assetPoster(asset.id)
}

export function assetVideo(id: string): string | null {
  return MEDIA_SOURCES[id]?.video ?? null
}

export function clipImage(clip: Clip | null | undefined): string {
  if (!clip) return SCENE_IMAGES[0]
  if (clip.src) return clip.src
  const hit = MEDIA_LIBRARY.find((m) => m.name === clip.name)
  if (hit && MEDIA_SOURCES[hit.id]) return MEDIA_SOURCES[hit.id].poster
  return SCENE_IMAGES[Math.abs(clip.hue ?? 0) % SCENE_IMAGES.length]
}

export function clipVideo(clip: Clip | null | undefined): string | null {
  if (!clip || clip.kind !== 'video') return null
  if (clip.videoSrc) return clip.videoSrc
  const hit = MEDIA_LIBRARY.find((m) => m.name === clip.name)
  return hit ? assetVideo(hit.id) : null
}

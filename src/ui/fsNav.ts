import { convertFileSrc, invoke } from '@tauri-apps/api/core'

export interface MediaPlace {
  name: string
  path: string
}

export interface MediaDirEntry {
  name: string
  path: string
  isDir: boolean
  kind: 'dir' | 'video' | 'photo' | 'other'
  size: number
  modified: number
}

export interface MediaDirInfo {
  path: string
  parent: string | null
  name: string
  home: string
  places: MediaPlace[]
  entries: MediaDirEntry[]
}

export function inTauri(): boolean {
  return '__TAURI_INTERNALS__' in window
}

export function listMediaDir(path?: string | null): Promise<MediaDirInfo> {
  return invoke<MediaDirInfo>('list_media_dir', { path: path || null })
}

export function listMediaDrives(): Promise<MediaPlace[]> {
  return invoke<MediaPlace[]>('list_media_drives')
}

/** 本地媒体文件 → 自定义协议地址，直接流式交给 img / video / fetch */
export function mediaUrl(path: string): string {
  return convertFileSrc(path, 'ridgereel')
}

export function formatBytes(n: number): string {
  if (!n) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 * 10 ? 1 : 0)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

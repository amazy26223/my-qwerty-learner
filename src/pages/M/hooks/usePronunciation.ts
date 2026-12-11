import { generateWordSoundSrc, prefetchPronunciation } from '@/hooks/usePronunciation'
import type { MobileSpeakType } from '@/utils/mobile'
import { useCallback, useEffect, useRef } from 'react'

/**
 * 手机端发音播放器
 *
 * 与电脑端（`src/hooks/usePronunciation.ts`）共用同一个 URL 生成器：
 *   - 美音 = 有道 `type=2`，英音 = 有道 `type=1`
 *   - 词形清洗（括号/引号/&）也复用桌面那份，避免 "don't" 之类读不出来
 *
 * 手机端的差异：
 *   - 这里是「按词播放」而不是「绑定当前词」的 hook（错词朗读、自动发音、结果页朗读都要用）
 *   - 同一个 URL 复用同一个 Audio 实例（LRU 上限 6），切词时不会重复下载
 *   - 自动播放被浏览器策略拦掉时（NotAllowedError）延迟 220ms 重试一次，
 *     首次播放发生在用户点「开始」之后，正常都能放出来
 */

const CACHE_LIMIT = 6

type CacheEntry = {
  audio: HTMLAudioElement
  lastUsedAt: number
}

const audioCache = new Map<string, CacheEntry>()

function evictIfNeeded() {
  if (audioCache.size <= CACHE_LIMIT) return
  let oldestKey = ''
  let oldestAt = Number.POSITIVE_INFINITY
  audioCache.forEach((entry, key) => {
    if (entry.lastUsedAt < oldestAt) {
      oldestAt = entry.lastUsedAt
      oldestKey = key
    }
  })
  if (!oldestKey) return
  const entry = audioCache.get(oldestKey)
  audioCache.delete(oldestKey)
  if (entry) {
    entry.audio.pause()
    entry.audio.removeAttribute('src')
    entry.audio.load()
  }
}

function getAudio(src: string): HTMLAudioElement {
  const cached = audioCache.get(src)
  if (cached) {
    cached.lastUsedAt = Date.now()
    return cached.audio
  }

  const audio = new Audio()
  // 不要设 crossOrigin：有道不带 CORS 头，设了反而取不到音频
  audio.preload = 'auto'
  audio.volume = 1
  audio.src = src
  audio.load()
  audioCache.set(src, { audio, lastUsedAt: Date.now() })
  evictIfNeeded()
  return audio
}

export function usePronunciation(type: MobileSpeakType = 'us') {
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const stop = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.pause()
    audioRef.current = null
  }, [])

  const play = useCallback(
    /**
     * @param word 要朗读的单词
     * @param typeOverride 临时口音（切换美音/英音时立即用新口音试听，不用等 state 更新）
     */
    (word: string, typeOverride?: MobileSpeakType) => {
      stop()
      const src = generateWordSoundSrc(word, typeOverride ?? type)
      if (!src) return

      const audio = getAudio(src)
      audioRef.current = audio

      const attempt = (retriesLeft: number) => {
        audio.currentTime = 0
        audio.play().catch((error: unknown) => {
          // 自动播放被拦 / 播放被下一次切词打断：稍后重试一次通常就能响
          if (retriesLeft > 0) {
            window.setTimeout(() => attempt(retriesLeft - 1), 220)
            return
          }
          // 静默失败：不影响答题
          void error
        })
      }
      attempt(1)
    },
    [stop, type],
  )

  /** 预取下一个词的音频，换题时自动发音不用等下载 */
  const prefetch = useCallback(
    (word?: string) => {
      if (!word) return
      prefetchPronunciation(generateWordSoundSrc(word, type))
    },
    [type],
  )

  useEffect(() => () => stop(), [stop])

  return { play, stop, prefetch }
}

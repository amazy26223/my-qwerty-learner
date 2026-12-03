import { useCallback, useEffect, useRef } from 'react'

const YOUDAO_AUDIO_BASE = 'https://dict.youdao.com/dictvoice'

/**
 * 发音：每类单词都新建一个 Audio，播放新词前先暂停上一段。
 * 卸载时也会暂停，避免离开页面后声音继续放（手机端尤其明显）。
 */
export function usePronunciation() {
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const stop = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.pause()
    audioRef.current = null
  }, [])

  const play = useCallback(
    (word: string) => {
      stop()
      if (!word) return
      const audio = new Audio(`${YOUDAO_AUDIO_BASE}?audio=${encodeURIComponent(word)}&type=2`)
      audioRef.current = audio
      // 移动端可能因为自动播放策略拒绝，静默失败即可，不影响答题
      audio.play().catch(() => undefined)
    },
    [stop],
  )

  useEffect(() => stop, [stop])

  return { play, stop }
}

import { Volume2 } from 'lucide-react'

type Props = {
  onClick: () => void
  label?: string
}

/** 48px 圆形喇叭按钮，练习页两个模式共用 */
export default function SpeakerButton({ onClick, label = '播放发音' }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 transition active:scale-95 dark:bg-indigo-500/20 dark:text-indigo-300"
    >
      <Volume2 className="h-5 w-5" aria-hidden="true" />
    </button>
  )
}

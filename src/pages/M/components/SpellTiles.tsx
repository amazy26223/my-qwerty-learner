import type { SpellTile } from '@/utils/mobile'

type Props = {
  tiles: SpellTile[]
  usedIds: ReadonlySet<string>
  /** 判题反馈期间禁用整片字母块，防止连点 */
  disabled: boolean
  onPick: (tile: SpellTile) => void
}

/**
 * 字母块网格。
 * 重复字母必须靠 tile.id 判断是否用过，不能按字符判断，否则 "apple" 的两个 p 会一起变灰。
 */
export default function SpellTiles({ tiles, usedIds, disabled, onPick }: Props) {
  return (
    <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5" role="group" aria-label="字母块">
      {tiles.map((tile) => {
        const used = usedIds.has(tile.id)
        return (
          <button
            key={tile.id}
            type="button"
            data-tile=""
            data-char={tile.char}
            onClick={() => onPick(tile)}
            disabled={disabled || used}
            aria-label={`字母 ${tile.char}`}
            className={[
              'h-14 min-w-[3rem] rounded-2xl border-2 text-2xl font-semibold transition',
              'disabled:cursor-not-allowed',
              used
                ? 'border-gray-200 bg-gray-100 text-gray-300 opacity-40 dark:border-gray-800 dark:bg-gray-800/60 dark:text-gray-600'
                : 'border-gray-200 bg-white text-gray-900 shadow-sm active:scale-95 active:border-indigo-400 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100',
            ].join(' ')}
          >
            {tile.char}
          </button>
        )
      })}
    </div>
  )
}

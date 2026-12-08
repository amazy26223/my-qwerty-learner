import type React from 'react'

/**
 * 页脚（个人修改版）
 *
 * 原版页脚是上游项目的社区入口 + 捐赠入口 + 备案号 + 各种外链图标。
 * 这个修改版不需要这些，只保留：
 *   - GPL-3.0 要求的上游署名（本项目是基于 RealKai42/qwerty-learner 的修改版）
 *   - 构建 commit（部署验收时会看这里的 Build 是否为新提交）
 */
const Footer: React.FC = () => {
  return (
    <footer className="w-full pb-2 text-center text-xs text-gray-400 dark:text-gray-500">
      <p>
        基于{' '}
        <a
          href="https://github.com/RealKai42/qwerty-learner"
          target="_blank"
          rel="noreferrer"
          className="underline decoration-dotted underline-offset-2 hover:text-gray-600 dark:hover:text-gray-300"
        >
          Qwerty Learner
        </a>{' '}
        {`(GPL-3.0) 修改 · 个人使用版`}
      </p>
      <span className="mt-1 inline-block select-none rounded bg-slate-200/70 px-1 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
        Build <span className="select-all">{LATEST_COMMIT_HASH}</span>
      </span>
    </footer>
  )
}

export default Footer

import react from '@vitejs/plugin-react'
import { promises as fs } from 'fs'
import { getLastCommit } from 'git-last-commit'
import jotaiDebugLabel from 'jotai/babel/plugin-debug-label'
import jotaiReactRefresh from 'jotai/babel/plugin-react-refresh'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { visualizer } from 'rollup-plugin-visualizer'
import Icons from 'unplugin-icons/vite'
import { defineConfig } from 'vite'
import type { Plugin, PluginOption } from 'vite'

function offlineShell(): Plugin {
  return {
    name: 'qwerty-offline-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const sha256 = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex')
        const entries = new Map<string, string>()
        for (const [name, file] of Object.entries(bundle)) {
          if (name === 'index.html' || name.startsWith('assets/')) {
            entries.set(name, sha256(file.type === 'chunk' ? file.code : file.source))
          }
        }
        if (!entries.has('index.html') || !Object.values(bundle).some((file) => file.type === 'chunk' && file.isEntry)) {
          throw new Error('Cannot build the offline shell without the application entry')
        }
        const publicDir = path.resolve(__dirname, 'public')
        for (const name of [
          'manifest.json',
          'favicon.ico',
          'android-chrome-192x192.png',
          'android-chrome-512x512.png',
          'dicts/CET4_T.json',
          'dicts/CET6_T.json',
          'dicts/CET6_plus_CET4Core.json',
        ]) {
          entries.set(name, sha256(await fs.readFile(path.join(publicDir, name))))
        }
        const worker = await fs.readFile(path.join(publicDir, 'sw.js'), 'utf8')
        const manifest = JSON.stringify(Array.from(entries.entries()).sort(([a], [b]) => a.localeCompare(b)))
        if (!worker.includes('/* build-precache */ []') || !worker.includes('/* build-release */ null')) {
          throw new Error('Cannot insert the offline shell into the service worker')
        }
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker
            .replace('/* build-precache */ []', () => manifest)
            .replace('/* build-release */ null', () => JSON.stringify(sha256(worker + manifest).slice(0, 20))),
        })
      },
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig(async ({ mode }) => {
  const latestCommitHash = await new Promise<string>((resolve) => {
    return getLastCommit((err, commit) => (err ? 'unknown' : resolve(commit.shortHash)))
  })
  return {
    plugins: [
      offlineShell(),
      react({ babel: { plugins: [jotaiDebugLabel, jotaiReactRefresh] } }),
      visualizer() as PluginOption,
      Icons({
        compiler: 'jsx',
        jsx: 'react',
        customCollections: {
          'my-icons': {
            xiaohongshu: () => fs.readFile('./src/assets/xiaohongshu.svg', 'utf-8'),
          },
        },
      }),
    ],
    build: {
      minify: true,
      outDir: 'build',
      sourcemap: false,
      rollupOptions: {
        output: {
          /**
           * 拆分基础依赖, 避免产出单个 ~1.6MB 的入口包。
           * 原因: GitHub Pages 在国内网络下大文件下载容易被中断(ERR_CONNECTION_CLOSED → 白屏),
           * 拆成多个小包后浏览器可并行下载, 单个包中断也只影响局部, 且配合 index.html 的重试脚本能自愈。
           *
           * 注意: 不要给所有 node_modules 兜底成一个 vendor chunk —— 那样会把只被懒加载页面
           * (如「数据分析」用的 echarts) 的大库提前塞进入口包, 反而拖慢首屏。
           * 这里只显式拆出框架级依赖, 其余交给 Rollup 跟随实际导入点分配。
           */
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            const rest = id.split('node_modules/')[1] ?? ''
            const pkg = rest.startsWith('@') ? rest.split('/').slice(0, 2).join('/') : rest.split('/')[0]

            if (['react', 'react-dom', 'scheduler'].includes(pkg)) return 'react-vendor'
            if (pkg.startsWith('@radix-ui') || pkg.startsWith('@headlessui') || pkg.startsWith('@floating-ui')) return 'ui-vendor'
            if (['howler', 'use-sound'].includes(pkg)) return 'audio-vendor'
            if (['mixpanel-browser'].includes(pkg)) return 'analytics-vendor'
            if (['dexie', 'dexie-export-import', 'dexie-react-hooks', 'pako', 'file-saver'].includes(pkg)) return 'data-vendor'
            return undefined
          },
        },
      },
    },
    esbuild: {
      drop: mode === 'development' ? [] : ['console', 'debugger'],
    },
    define: {
      REACT_APP_DEPLOY_ENV: JSON.stringify(process.env.REACT_APP_DEPLOY_ENV),
      LATEST_COMMIT_HASH: JSON.stringify(latestCommitHash + (process.env.NODE_ENV === 'production' ? '' : ' (dev)')),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    css: {
      modules: {
        localsConvention: 'camelCaseOnly',
      },
    },
  }
})

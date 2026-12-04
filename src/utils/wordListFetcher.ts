import { getDeployBasePath } from './deployBase'
import type { Word } from '@/typings'

export async function wordListFetcher(url: string): Promise<Word[]> {
  const response = await fetch(getDeployBasePath() + url)
  if (!response.ok) {
    throw new Error(`词典加载失败 (${response.status})`)
  }
  const words: Word[] = await response.json()
  return words
}

import type { ChoiceQuestion, MobileMode, MobileQuestion, SpellQuestion, SpellTile } from './types'
import type { Word } from '@/typings'

/**
 * 点按题目的生成（纯函数，方便在 node 里直接断言）
 *
 * 设计取舍：
 * - 拼词模式保留「主动输出 + 逐字母确认」，只是把键盘换成大字母块；
 *   干扰字母优先取元音（a/e/i/o/u），因为中国学习者最常见的拼写错误就是元音混淆。
 * - 四选一模式的干扰项优先取「同词性 + 不同释义」的词，避免一眼排除。
 */

/** 拼词干扰字母优先池：元音最容易混，其次是与目标字母形近的几组 */
const DISTRACTOR_PRIORITY = 'aeiou'

export function shuffle<T>(input: T[]): T[] {
  const result = input.slice()
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}

/** 取出单词里的字母（小写，去掉空格/连字符/数字） */
export function lettersOf(word: string): string[] {
  return word
    .toLowerCase()
    .split('')
    .filter((char) => char >= 'a' && char <= 'z')
}

/** 从释义里提取词性标记，如 "(vt.)" / "（n.）" */
function partOfSpeechOf(trans: string): string {
  const match = trans.match(/[（(]\s*([a-z]+\.)\s*[)）]/i)
  return match ? match[1].toLowerCase() : ''
}

/** 挑 n 个干扰字母：优先元音，且不能是答案里已经用满的字母 */
function pickDistractors(answer: string[], count: number): string[] {
  const used = new Map<string, number>()
  for (const char of answer) used.set(char, (used.get(char) ?? 0) + 1)

  const candidates: string[] = []
  for (const char of DISTRACTOR_PRIORITY) candidates.push(char)
  for (let code = 97; code <= 122; code++) candidates.push(String.fromCharCode(code))

  const picked: string[] = []
  for (const char of candidates) {
    if (picked.length >= count) break
    // 答案里没有的字母才适合当干扰项；同一干扰字母最多出现一次
    if (used.has(char) || picked.indexOf(char) !== -1) continue
    picked.push(char)
  }
  return picked
}

export function buildSpellQuestion(word: Word, distractorCount = 2): SpellQuestion {
  const answer = lettersOf(word.name)
  const baseTiles: SpellTile[] = answer.map((char, index) => ({ id: `a-${index}`, char, distractor: false } as SpellTile))
  const distractorTiles: SpellTile[] = pickDistractors(answer, distractorCount).map((char, index) => ({
    id: `d-${index}`,
    char,
    distractor: true,
  }))

  return {
    mode: 'spell',
    word,
    answer,
    tiles: shuffle<SpellTile>(baseTiles.concat(distractorTiles)),
  }
}

export function buildChoiceQuestion(word: Word, pool: Word[], optionCount = 4): ChoiceQuestion {
  const targetText = word.trans[0] ?? ''
  const targetPos = partOfSpeechOf(targetText)

  const samePos: Word[] = []
  const others: Word[] = []
  for (const candidate of pool) {
    if (candidate.name === word.name) continue
    const text = candidate.trans[0] ?? ''
    if (!text || text === targetText) continue
    if (targetPos && partOfSpeechOf(text) === targetPos) samePos.push(candidate)
    else others.push(candidate)
  }

  const picked: Word[] = []
  for (const candidate of shuffle(samePos).concat(shuffle(others))) {
    if (picked.length >= optionCount - 1) break
    if (picked.some((item) => item.trans[0] === candidate.trans[0])) continue
    picked.push(candidate)
  }

  const options = shuffle(
    picked.map((candidate) => ({ text: candidate.trans[0] ?? '', correct: false })).concat({ text: targetText, correct: true }),
  )

  return { mode: 'choice', word, options }
}

/**
 * 生成一轮题目。
 * @param words 本轮要考的单词
 * @param mode 模式
 * @param pool  干扰项来源（通常传整个词库）
 */
export function buildRound(words: Word[], mode: MobileMode, pool: Word[] = words): MobileQuestion[] {
  return words.map((word) => (mode === 'spell' ? buildSpellQuestion(word) : buildChoiceQuestion(word, pool)))
}

/** 从词库里随机抽 n 个不重复的单词（原型阶段用；接数据后换成错词队列） */
export function pickRandomWords(pool: Word[], count: number): Word[] {
  return shuffle(pool).slice(0, Math.min(count, pool.length))
}

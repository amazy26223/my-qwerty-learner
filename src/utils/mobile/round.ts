import { splitSyllables } from './syllable'
import type {
  ChoiceQuestion,
  ChunkQuestion,
  ChunkTile,
  MistakeProfile,
  MobileMode,
  MobileQuestion,
  QuestionMeta,
  SpellQuestion,
  SpellTile,
} from './types'
import type { Word } from '@/typings'

/**
 * 点按题目的生成（纯函数，方便在 node 里直接断言）
 *
 * 三种模式的设计取舍：
 * - 音节词块（chunk，推荐）：用 splitSyllables 按音节分块，点按次数比逐字母少一半，
 *   且用用户桌面/手机历史错因生成 2 个「错因陷阱块」（例如常把 e 打成 i 时把 te 变形为 ti）。
 * - 字母块拼词（spell）：保留逐字母主动输出；干扰字母优先取个人历史易混字母，再取元音。
 * - 四选一（choice）：看词选义；干扰项优先取「同词性 + 不同释义」的词，避免一眼排除。
 */

/** 拼词干扰字母兜底优先池：元音最容易混 */
const DISTRACTOR_PRIORITY = 'aeiou'

/** 英语常见形近/音近字母替换表（兜底生成音节陷阱块用） */
const FALLBACK_CHAR_SWAPS: Record<string, string[]> = {
  e: ['i', 'a'],
  i: ['e', 'y'],
  a: ['e', 'o'],
  o: ['u', 'a'],
  u: ['o', 'e'],
  y: ['i', 'e'],
  c: ['s', 'k'],
  s: ['c', 'z'],
  k: ['c'],
  z: ['s'],
  f: ['v', 'p'],
  v: ['f', 'w'],
  p: ['b'],
  b: ['p', 'd'],
  d: ['t', 'b'],
  t: ['d'],
  m: ['n'],
  n: ['m'],
  r: ['l'],
  l: ['r'],
}

/** 英语常见易混后缀/字母组合替换（生成高度逼真的音节陷阱） */
const CHUNK_PATTERN_SWAPS: Array<[string, string]> = [
  ['tion', 'sion'],
  ['sion', 'tion'],
  ['ance', 'ence'],
  ['ence', 'ance'],
  ['able', 'ible'],
  ['ible', 'able'],
  ['ie', 'ei'],
  ['ei', 'ie'],
  ['ea', 'ee'],
  ['ee', 'ea'],
  ['ou', 'ow'],
  ['au', 'aw'],
  ['ph', 'f'],
  ['gh', 'g'],
  ['ck', 'k'],
  ['er', 'or'],
  ['or', 'er'],
  ['ar', 'er'],
]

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

/** 从释义里提取词性标记，如 "(vt.)" / "（n.）" / "v. ..." */
function partOfSpeechOf(trans: string): string {
  const parenMatch = trans.match(/[（(]\s*([a-z]+\.)\s*[)）]/i)
  if (parenMatch) return parenMatch[1].toLowerCase()
  const prefixMatch = trans.match(/^\s*([a-z]+\.)/i)
  return prefixMatch ? prefixMatch[1].toLowerCase() : ''
}

/** 挑 n 个干扰字母：优先取用户历史易错字母，其次元音，最后按字母表补齐 */
function pickDistractors(answer: string[], count: number, wordName?: string, profile?: MistakeProfile): string[] {
  const used = new Set(answer)
  const candidates: string[] = []

  // 1) 该词自身历史打错过的字母优先
  if (profile && wordName) {
    const wordPairs = profile.wordConfusions[wordName.toLowerCase()] ?? []
    for (const pair of wordPairs) {
      if (pair.actual.length === 1 && pair.actual >= 'a' && pair.actual <= 'z') {
        candidates.push(pair.actual)
      }
    }
  }
  // 2) 全局易混字母（针对答案里出现过的字母）
  if (profile) {
    for (const ch of answer) {
      const confused = profile.globalConfusions[ch]
      if (confused) candidates.push(...confused)
    }
  }
  // 3) 兜底：元音 + 全字母表
  for (const char of DISTRACTOR_PRIORITY) candidates.push(char)
  for (let code = 97; code <= 122; code++) candidates.push(String.fromCharCode(code))

  const picked: string[] = []
  for (const char of candidates) {
    if (picked.length >= count) break
    if (used.has(char) || picked.includes(char)) continue
    picked.push(char)
  }
  return picked
}

export function buildSpellQuestion(word: Word, distractorCount = 2, mistakeProfile?: MistakeProfile, meta?: QuestionMeta): SpellQuestion {
  const answer = lettersOf(word.name)
  const baseTiles: SpellTile[] = answer.map((char, index) => ({ id: `a-${index}`, char, distractor: false }))
  const distractorTiles: SpellTile[] = pickDistractors(answer, distractorCount, word.name, mistakeProfile).map((char, index) => ({
    id: `d-${index}`,
    char,
    distractor: true,
  }))

  return {
    mode: 'spell',
    word,
    answer,
    tiles: shuffle<SpellTile>(baseTiles.concat(distractorTiles)),
    ...meta,
  }
}

/** 用替换规则对某个音节块生成一个变形陷阱；若与已有块重复则返回 null */
function replaceCharInChunk(chunk: string, expected: string, actual: string): string | null {
  const idx = chunk.indexOf(expected)
  if (idx === -1 || expected === actual) return null
  return chunk.slice(0, idx) + actual + chunk.slice(idx + 1)
}

/** 为音节词块题生成 count 个逼真的陷阱块（优先利用用户历史错因） */
function buildTrapChunks(
  chunks: string[],
  wordName: string,
  count: number,
  profile?: MistakeProfile,
): { text: string; trapReason?: string }[] {
  const forbidden = new Set(chunks)
  const traps: { text: string; trapReason?: string }[] = []

  const tryAdd = (text: string | null | undefined, trapReason?: string): boolean => {
    if (!text || text.length === 0) return false
    if (forbidden.has(text)) return false
    forbidden.add(text)
    traps.push({ text, trapReason })
    return traps.length >= count
  }

  // 优先选长度 >= 2 的块来变形（单字母块变形辨识度太低）
  const orderedChunks = chunks.slice().sort((a, b) => b.length - a.length)

  // 1) 该词自身历史错因（桌面 mistakes / 手机 wrongLetters）
  if (profile) {
    const wordPairs = profile.wordConfusions[wordName.toLowerCase()] ?? []
    for (const pair of wordPairs) {
      for (const chunk of orderedChunks) {
        const mutated = replaceCharInChunk(chunk, pair.expected, pair.actual)
        if (tryAdd(mutated, `历史错因 ${pair.expected}→${pair.actual}`)) return traps
      }
    }

    // 2) 全局高频易混字母对
    for (const chunk of orderedChunks) {
      for (let i = 0; i < chunk.length; i++) {
        const expected = chunk[i]
        const confused = profile.globalConfusions[expected]
        if (!confused) continue
        for (const actual of confused) {
          const mutated = chunk.slice(0, i) + actual + chunk.slice(i + 1)
          if (tryAdd(mutated, `易混 ${expected}→${actual}`)) return traps
        }
      }
    }
  }

  // 3) 英语常见易混组合（tion/sion, ie/ei, ance/ence 等）
  for (const chunk of orderedChunks) {
    for (const [from, to] of CHUNK_PATTERN_SWAPS) {
      if (chunk.includes(from)) {
        if (tryAdd(chunk.replace(from, to))) return traps
      }
    }
  }

  // 4) 音近/形近单字母替换（优先元音）
  for (const chunk of orderedChunks) {
    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i]
      const swaps = FALLBACK_CHAR_SWAPS[ch]
      if (!swaps) continue
      for (const alt of swaps) {
        const mutated = chunk.slice(0, i) + alt + chunk.slice(i + 1)
        if (tryAdd(mutated)) return traps
      }
    }
  }

  // 5) 相邻字母换位（如 te → et、rio → roi）
  for (const chunk of orderedChunks) {
    for (let i = 0; i + 1 < chunk.length; i++) {
      if (chunk[i] === chunk[i + 1]) continue
      const swapped = chunk.slice(0, i) + chunk[i + 1] + chunk[i] + chunk.slice(i + 2)
      if (tryAdd(swapped)) return traps
    }
  }

  // 6) 极端兜底（极短词如 "a" / "ox"）
  const base = orderedChunks[0] ?? 'e'
  for (const ch of 'eiaounrs') {
    if (tryAdd(base.length > 1 ? ch + base.slice(1) : ch)) return traps
  }

  return traps
}

export function buildChunkQuestion(word: Word, distractorCount = 2, mistakeProfile?: MistakeProfile, meta?: QuestionMeta): ChunkQuestion {
  const chunks = splitSyllables(word.name)
  const baseTiles: ChunkTile[] = chunks.map((text, index) => ({
    id: `c-${index}`,
    text,
    distractor: false,
  }))
  const trapTiles: ChunkTile[] = buildTrapChunks(chunks, word.name, distractorCount, mistakeProfile).map((trap, index) => ({
    id: `t-${index}`,
    text: trap.text,
    distractor: true,
    trapReason: trap.trapReason,
  }))

  return {
    mode: 'chunk',
    word,
    chunks,
    tiles: shuffle<ChunkTile>(baseTiles.concat(trapTiles)),
    ...meta,
  }
}

export function buildChoiceQuestion(word: Word, pool: Word[], optionCount = 4, meta?: QuestionMeta): ChoiceQuestion {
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

  return { mode: 'choice', word, options, ...meta }
}

export type BuildRoundOptions = {
  mistakeProfile?: MistakeProfile
  metas?: (QuestionMeta | undefined)[]
}

/**
 * 生成一轮题目。
 * @param words   本轮要考的单词
 * @param mode    模式（chunk / spell / choice）
 * @param pool    干扰项来源（通常传整个词库）
 * @param options 可选：个人错因画像 + 每题来源元信息
 */
export function buildRound(words: Word[], mode: MobileMode, pool: Word[] = words, options?: BuildRoundOptions): MobileQuestion[] {
  return words.map((word, index) => {
    const meta = options?.metas?.[index]
    if (mode === 'chunk') return buildChunkQuestion(word, 2, options?.mistakeProfile, meta)
    if (mode === 'spell') return buildSpellQuestion(word, 2, options?.mistakeProfile, meta)
    return buildChoiceQuestion(word, pool, 4, meta)
  })
}

/** 从词库里随机抽 n 个不重复的单词 */
export function pickRandomWords(pool: Word[], count: number): Word[] {
  return shuffle(pool).slice(0, Math.min(count, pool.length))
}

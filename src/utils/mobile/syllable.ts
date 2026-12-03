/**
 * 英文单词音节切分（面向手机端"按块点选"）。纯函数、无依赖、O(n)。
 *
 * 启发式规则：
 *  1. 输入统一转小写；长度 <= 3 → 整词一块。
 *  2. 含非字母字符（连字符/空格/数字等）：按 [a-z]+ / 非字母 拆 token，
 *     非字母 token 并入前一块（开头则并入后一块），字母 token 各自再切分，保证 join 回原词。
 *  3. 字母段：先找「元音组」（aeiou 连续；y 在词首/元音之间且后跟元音时视为辅音，其余视为元音）。
 *     元音连读 ia/io/ua/uo/eo/iu 在非 c/g/s/t/x 之后拆成两个音节（ri|o|rate）。
 *     hiatus 后半元音后若只跟 1 个辅音，该辅音做它的韵尾（vi|ol|ent）。
 *     另：-ue-+辅音（cru|el, flu|ent）、-ui-+辅音+元音（ge|nu|ine）、r+eat/eal+元音（cre|ate, re|al|ize）同样拆开。
 *     另：-ient（非 c/t 之后）拆为 i|ent（obe|di|ent）。
 *  4. 相邻元音组之间的辅音串 C 的断点：
 *     - 1 个辅音：V|CV（把它给后一个音节作声母）；
 *     - 2 个辅音：双写或普通组合 → 在两者之间断开（com|mit）；
 *       但 th/ch/sh/ph/wh/gh/ck/ng 等二合字母不拆，和 "辅音+l/r"（bl, tr...）作为声母整体后移；
 *     - 3 个及以上：若后部能构成合法声母（str, spr, thr, ...）则整体后移，否则第 1 个辅音留前，其余后移，
 *       若后移部分仍不合理则多留一个。
 *  5. 不发音结尾：词尾单个 e（辅音+e）、辅音+ed/es（非 t/d/s/x/z/c/g 后）的元音组并入前一音节，
 *     因此不会产生 'e' 碎片（tune → tune）。
 *     例外：辅音+le（tum|ble, sta|ble）le 是一个独立音节，不并入。
 *  6. 词尾 -tion/-sion/-cian 等：'io' 属于元音组，前面的辅音作声母 → ...|tion。
 *  7. 过长块（>5）：先按常见后缀（-ment/-ness/-ing/-ful 等）拆出，仍 >=5 则在元音后/辅音前的中间位置断开。
 *  8. 后处理：单字母块并入相邻块（仅允许词首元音 a/e/i/o 单字母块且后面块 >= 2（u 同理），如 a|bandon）；
 *     词尾过短（1 字母）块并入前一块。
 */

const VOWELS = 'aeiou'
const DIGRAPHS = new Set(['th', 'ch', 'sh', 'ph', 'wh', 'gh', 'ck', 'ng', 'qu'])
// 注意：s+辅音（sp/st/sc...）在词中不作声母后移（dis|miss, pas|ture），仅词首/ONSET3 中出现
const ONSET2 = new Set(['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'tr', 'tw'])
const ONSET3 = new Set(['str', 'spr', 'spl', 'scr', 'thr', 'shr', 'sch', 'squ'])

function isVowelAt(s: string, i: number): boolean {
  const c = s[i]
  if (VOWELS.includes(c)) return true
  if (c === 'y') {
    // 词首 y+元音、或夹在两个元音之间（lo-y-al）的 y 视为辅音
    const nextV = i + 1 < s.length && VOWELS.includes(s[i + 1])
    return !(nextV && (i === 0 || VOWELS.includes(s[i - 1])))
  }
  return false
}

/** 辅音串 c 在两个元音组之间时，返回前半（韵尾）长度 */
function codaLen(c: string): number {
  const n = c.length
  if (n <= 1) return 0
  if (n === 2) {
    if (c === 'ck' || c === 'gh') return 2 // ck/gh 属前一音节韵尾（nick|el, through|out）
    if (DIGRAPHS.has(c) && c !== 'ng') return 0
    if (ONSET2.has(c)) return 0
    return 1
  }
  const tail3 = c.slice(-3)
  if (ONSET3.has(tail3)) return n - 3
  const tail2 = c.slice(-2)
  if (DIGRAPHS.has(tail2) || ONSET2.has(tail2)) return n - 2
  return n - 1
}

function splitAlpha(s: string): string[] {
  const n = s.length
  if (n <= 3) return [s]
  // 1. 元音组 [start, end)
  const groups: Array<[number, number]> = []
  let i = 0
  while (i < n) {
    if (isVowelAt(s, i)) {
      let j = i + 1
      while (j < n && isVowelAt(s, j)) j++
      groups.push([i, j])
      i = j
    } else i++
  }
  // 'qu' 中的 u 不作元音
  for (let g = 0; g < groups.length; g++) {
    const [a, b] = groups[g]
    if (s[a] === 'u' && a > 0 && s[a - 1] === 'q') {
      if (b - a === 1) {
        groups.splice(g, 1)
        g--
      } else groups[g] = [a + 1, b]
    }
  }
  // 元音连读裂开（hiatus）：ia/io/ua/uo/eo/iu 分成两个音节，
  // 但在 c/g/s/t/x 之后（-cia-, -tio-, -sio- 等发 sh 音）以及 -ion/-ious/-eous 不拆
  const hiatusSecond = new Set<number>() // 记录 hiatus 后半元音的起点
  for (let g = 0; g < groups.length; g++) {
    const [a, b] = groups[g]
    if (b - a !== 2) continue
    const pair = s.slice(a, b)
    const ientHiatus =
      pair === 'ie' &&
      (s.startsWith('nt', b) || (s[b] === 't' && b + 1 === n - 1) || s.startsWith('ty', b)) &&
      a > 0 &&
      s[a - 1] !== 'c' &&
      s[a - 1] !== 't'
    const eateHiatus =
      pair === 'ea' && a > 0 && s[a - 1] === 'r' && (s[b] === 't' || s[b] === 'l') && b + 1 < n && VOWELS.includes(s[b + 1])
    const ueHiatus =
      (pair === 'ue' || pair === 'ui') &&
      a > 0 &&
      !'qg'.includes(s[a - 1]) &&
      b < n - 1 &&
      !VOWELS.includes(s[b]) &&
      /[aeiouy]/.test(s.slice(b + 1)) &&
      (pair === 'ue' || (b + 2 < n && VOWELS.includes(s[b + 1])))
    const reinHiatus = pair === 'ei' && a === 1 && s[0] === 'r' && s[b] === 'n' && n - b >= 3 // re|in|force
    if (!reinHiatus && !['ia', 'io', 'ua', 'uo', 'eo', 'iu', 'oe', 'ao'].includes(pair) && !ientHiatus && !eateHiatus && !ueHiatus) continue
    if ((pair === 'ia' || pair === 'io') && a > 0 && 'cgstxq'.includes(s[a - 1])) continue
    if ((pair === 'oe' || pair === 'ao') && b + 1 >= n) continue // shoes/chaos 之类词尾不拆
    if (!reinHiatus && !ientHiatus && !eateHiatus && !ueHiatus && b < n && (s[b] === 'n' || s[b] === 'u')) continue
    groups.splice(g, 1, [a, a + 1], [a + 1, b])
    hiatusSecond.add(a + 1)
    g++
  }
  // 2. 不发音结尾：并入前一音节
  if (groups.length >= 2) {
    const [a, b] = groups[groups.length - 1]
    const tail = s.slice(a)
    const prevCons = s[a - 1]
    const syllabicLe = tail === 'e' && prevCons === 'l' && a >= 2 && !isVowelAt(s, a - 2)
    const silentE = b === n && tail === 'e' && !VOWELS.includes(prevCons) && !syllabicLe
    const silentEd = tail === 'ed' && b === n - 1 && !'tdsxzcg'.includes(prevCons) && !VOWELS.includes(prevCons)
    const silentEs = tail === 'es' && b === n - 1 && !'sxzcgh'.includes(prevCons) && !VOWELS.includes(prevCons)
    if (silentE || silentEd || silentEs) groups.pop()
  }
  if (groups.length <= 1) return fixSmall(splitLong([s]))
  // 3. 断点
  const cuts: number[] = []
  for (let g = 0; g + 1 < groups.length; g++) {
    const end = groups[g][1]
    const start = groups[g + 1][0]
    const cons = s.slice(end, start)
    // hiatus 后半元音后面只跟 1 个辅音时，让它做韵尾（vi|ol|ent），避免产生单元音块
    cuts.push(end + (cons.length === 1 && hiatusSecond.has(groups[g][0]) ? 1 : codaLen(cons)))
  }
  const chunks: string[] = []
  let prev = 0
  for (const c of cuts) {
    chunks.push(s.slice(prev, c))
    prev = c
  }
  chunks.push(s.slice(prev))
  return fixSmall(splitLong(chunks))
}

const SUFFIXES = ['ment', 'ness', 'less', 'ful', 'ing', 'able', 'ible', 'ship', 'ward', 'tion', 'sion', 'ous', 'ly']

/** 拆分过长块（>5 字符） */
function splitLong(chunks: string[]): string[] {
  const out: string[] = []
  for (const c of chunks) {
    if (c.length <= 3) {
      out.push(c)
      continue
    }
    let done = false
    for (const suf of SUFFIXES) {
      if (c.endsWith(suf) && c.length - suf.length >= 2 && /[aeiouy]/.test(c.slice(0, c.length - suf.length))) {
        out.push(c.slice(0, c.length - suf.length), suf)
        done = true
        break
      }
    }
    if (done) continue
    if (c.length >= 4) {
      // 在中间附近找「元音 | 辅音」边界后的位置（辅音留前，保证两边各 >= 2）
      const mid = c.length >> 1
      let cut = -1
      for (let d = 0; d <= mid && cut < 0; d++) {
        for (const p of [mid + d, mid - d]) {
          if (
            p >= 2 &&
            p <= c.length - 2 &&
            isVowelAt(c, p - 1) &&
            !isVowelAt(c, p) &&
            !DIGRAPHS.has(c.slice(p - 1, p + 1)) &&
            /[aeiouy]/.test(c.slice(0, p)) &&
            /[aeiouy]/.test(c.slice(p).replace(/e$/, '')) &&
            !/^[^aeiouy]+(e|es|ed)$/.test(c.slice(p))
          ) {
            cut = p
            break
          }
        }
      }
      if (cut > 0) {
        out.push(c.slice(0, cut), c.slice(cut))
        continue
      }
    }
    out.push(c)
  }
  return out
}

/** 后处理：消除单字母块 */
function fixSmall(chunks: string[]): string[] {
  const out: string[] = []
  let carry = ''
  for (let k = 0; k < chunks.length; k++) {
    const c = carry + chunks[k]
    carry = ''
    if (c.length === 1 && out.length > 0) {
      // 中间的单字母块并入前一块（ri|o|rate → rio|rate）
      out[out.length - 1] += c
    } else out.push(c)
  }
  if (carry) out.push(carry)
  // 词首单字母：仅当是元音且后一块 >= 2 时保留，否则并入后一块
  if (
    out.length > 1 &&
    out[0].length === 1 &&
    !(('aeio'.includes(out[0]) && out[1].length >= 2) || (out[0] === 'u' && out[1].length >= 2))
  ) {
    out[1] = out[0] + out[1]
    out.shift()
  }
  // 词尾过短（1 字母）并入前一块（上面已处理，此处兜底）
  if (out.length > 1 && out[out.length - 1].length === 1) {
    const last = out.pop() as string
    out[out.length - 1] += last
  }
  return out
}

export function splitSyllables(word: string): string[] {
  const w = (word ?? '').toLowerCase()
  if (w.length === 0) return []
  if (w.length <= 3) return [w]
  const tokens = w.match(/[a-z]+|[^a-z]+/g) as string[]
  if (tokens.length === 1 && /^[a-z]+$/.test(w)) return splitAlpha(w)
  const out: string[] = []
  let pending = '' // 开头的非字母 token，并入后一块
  for (const t of tokens) {
    if (/^[a-z]/.test(t)) {
      const parts = splitAlpha(t)
      parts[0] = pending + parts[0]
      pending = ''
      out.push(...parts)
    } else if (out.length > 0) out[out.length - 1] += t
    else pending += t
  }
  if (pending) out.push(pending)
  return out
}

/** 把块拼回单词 */
export function joinChunks(chunks: string[]): string {
  return chunks.join('')
}

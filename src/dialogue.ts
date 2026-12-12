import { identify, supplied, SOCIAL, type Cue, type Mode } from './reader.ts'

/** All speaker and message identifiers stay in the local selector. */
export interface Turn {
  speaker: string
  name?: string
  id?: string
  body: string
  media?: boolean
}
export const MAX_TURNS = 32
export const quote = /^(?:@\S{1,64}\s+)?\[回复#(-?\d{1,22})\]/
const asks =
  /到底|之前|刚才|上回|原来|后来|捋|最后|各自|谁|现在|还要|轮到|记得|哪天|什么|啥|来着|多少|确认|[?？吗嘛呢]/
const handoff =
  /对换|调换|交换|换[了回班成完]|改[到成回口了]|改一下[，,、 ]|交班|顶[到班]|负责|分工|取消|替.{0,7}[做拿上去摆]|轮流|不用带|还给|自己来|我自己|临时变|接手/
const correction = /说错|写错|打错|搞错|反了|更正|口误|说反|弄反|记反|纠正|以这条为准/
const boundary = /先别说|别让.{1,10}知道|别跟.{0,10}说|别告诉|替我保密|保密哦|秘密|只跟你说/
const hidden =
  /视线外|背对|没(?:有)?看见|没(?:有)?听见|听不见|看不见|背着你|没注意到|瞒着你|心想|心里想|趁.{0,6}不注意|暗地里|不在场/
const problem =
  /迟到|没来|还没(?:到|来|回|给)|鸽了|又忘|等了|等你|失约|放鸽子|爽约|没回|才来|欠我|没赶上|忘了|不算数|白等|晚到/
const dry =
  /真准时|可真|真是有心|挺靠谱|太贴心|太准时|您可|劳您|多谢您|辛苦您|真体贴|好一个|好样的|好准时|好贴心|好快啊|你还知道|可算|总算来了|还挺早|您终于|真棒呢|真谢谢|真有空|效率真高|真靠谱/
const indirect =
  /不用等|习惯了|你忙(?:吧|你的)|当我没说|我自己来也行|算了吧|没事啦|不麻烦了|你开心就好|就这样吧|都行吧|下次一定|不用你管/
const objectPlace =
  /(?:在|落|搁|放|丢|留|收|拿|借|带|寄|还|交给).{0,10}(?:你那|我这|谁[那手]|哪[里儿边]|哪了|谁[拿收带]|是谁)|(?:谁|哪个人).{0,6}(?:手里|拿着|带走|保管)|还在.{0,10}(?:吗|么|嘛|不|[?？])/
const references =
  /他俩|她俩|哪位|哪一个|哪个我|同名|分清|分得清|说的谁|谁说|谁刚|谁在|谁问|谁要|谁让|是我[么吗]|是他[么吗]|是她[么吗]|到底谁/
const recap =
  /捋一下|捋捋|理一理|各(?:自|读|演|要|拿|做|带|管|负责|去)|还(?:要|用|得)(?:我|你)?[带拿做管送发搬去]|几[时点]发|什么时候发|谁演|谁读/
const callback =
  /前面|之前|刚才|刚刚|原来|刚说|来着|上次|上回|那件|那条|那句|那个|那天|那边|这事|后来|最后|到底|还记得|轮到|改到|各自/

export function linkedTurns(history: Turn[], last: Turn) {
  const chain: Turn[] = []
  let end = history.length
  let target = last
  for (let hop = 0; hop < 3; hop++) {
    const id = quote.exec(target.body.trim())?.[1]
    if (!id) break
    const prev = history.slice(0, end)
    const hit = prev.findIndex((x) => x.id === id)
    if (hit < 0 || prev.slice(hit + 1).some((x) => x.id === id)) break
    target = prev[hit]
    chain.unshift(target)
    end = hit
  }
  return chain
}

// Match shared words, skipping common two-character question fragments.
function words(body: string) {
  const cleaned = body.replace(
    /\[回复#[\d-]+\]|@\S{1,50}|(?:怎么|哪个|到底|结果|时候|什么|那个|这个|还有|后来|现在|一个|没有|我们|你们|他们|可以|一下|了没|知道|不是|上次|之前|在哪|那边|谁的|哪儿|刚才|今天|明天|来着|刚刚|这次|那次)/gu,
    ' ',
  )
  const out = new Set<string>()
  for (const block of cleaned.match(/[\p{Script=Han}]{2,}|[a-zA-Z0-9]{3,}/gu) ?? []) {
    if (/^[a-z0-9]/i.test(block)) out.add(block.toLowerCase())
    else for (let i = 1; i < block.length; i++) out.add(block.slice(i - 1, i + 1))
  }
  return out
}
function overlap(keys: Set<string>, body: string) {
  if (!keys.size) return false
  for (const word of words(body)) if (keys.has(word)) return true
  return false
}

function read(turns: Turn[], own: string, mode: Mode): Cue | undefined {
  const last = turns.at(-1)
  if (!last || mode === 'off' || !last.body.trim() || last.body.length > 600) return
  const history = turns.slice(-MAX_TURNS, -1)
  const chain = linkedTurns(history, last)
  const raw = last.body.trim()
  const line = raw
    .replace(quote, '')
    .replace(/[“「『"][^”」』"\n]{1,160}[”」』"]/gu, '…')
    .trim()
  if (!line) return
  const linked = Boolean(chain.length)
  const same = history.filter((t) => t.speaker === last.speaker)
  const current = same
    .slice(-4)
    .map((t) => t.body)
    .join('\n')
  const subject = words(line + ' ' + chain.map((t) => t.body.slice(-200)).join(' '))
  const related = history.filter((t) => chain.includes(t) || overlap(subject, t.body.slice(-600)))
  const focus = history.filter((t) => related.includes(t) || same.slice(-3).includes(t)).slice(-7)
  const earlier = focus.map((t) => t.body.slice(-240)).join('\n')
  const around = history
    .slice(-4)
    .map((t) => t.body)
    .join('\n')
  const recent = (earlier + '\n' + current.slice(-320)).slice(-1400)
  const previous = (linked ? chain.map((t) => t.body).join('\n') : current).slice(-500)
  const continues =
    linked ||
    related.length > 0 ||
    callback.test(line) ||
    recap.test(line) ||
    /轮到|谁[来去做接拿带管]|负责|那[么个]|这[事件次]|上面|说好|分工|现在谁|他俩|她俩|接戏|转身|走进|抬头|回头/.test(
      line,
    )
  const cue = identify(raw, previous, mode)
  if (cue && SOCIAL.has(cue) && cue !== 'catch') return cue
  if (cue === 'refer') return cue
  const asking = asks.test(line)
  const prior = (previous + '\n' + own.slice(-200)).slice(-700)
  const adverse = problem.test(prior) || problem.test(line)
  if (mode !== 'scene') {
    if (adverse && (dry.test(line) || indirect.test(line))) {
      if (
        !linked &&
        /你(?:答应|说|讲|约|承诺|保证)|等你|跟你约/.test(
          previous.replace(/[“「『"][^”」』"\n]{1,160}[”」』"]/gu, ''),
        )
      )
        return 'promise'
      return 'between'
    }
    if (
      cue === 'catch' &&
      (adverse ||
        /说好的|真有你的|可真行/.test(line) ||
        (/说好|答应|一定|保证|准时/.test(own.slice(-200)) && /呵呵|您这|您可/.test(line)))
    )
      return 'catch'
    if (/是夸|阴阳|话外音|反话|挖苦|嘲讽/.test(line) && /[?？吗呢]|是不是/.test(line)) return 'irony'
  }
  if (mode === 'social') return

  if (asking && /私[下聊]|悄悄|偷偷|公开|群里能说/.test(line) && boundary.test(earlier)) return 'aside'
  if (cue === 'aside' && continues) return cue
  if (cue === 'sight' || (hidden.test(line) && /旁白|剧情|心声|内心|角色|【|（|\(|接戏/.test(raw)))
    return 'sight'
  if (
    continues &&
    (asking || /抬|望|走|转身|回头|接戏|【|（/.test(line)) &&
    hidden.test(earlier) &&
    (/旁白|接戏|【|（/.test(earlier) || linked || related.length)
  )
    return 'sight'

  if (
    asking &&
    (linked || /谁|哪[个位]|分清/.test(line)) &&
    references.test(line) &&
    !/谁[带拿管值做接去来搬]|分工|负责/.test(line)
  )
    return 'voices'
  if (
    asking &&
    last.name &&
    history.some((t) => t.name === last.name && t.speaker !== last.speaker) &&
    /我|谁|刚才|刚刚|轮到|说过|他说|她说/.test(line)
  )
    return 'voices'
  const scene = identify(raw, continues ? recent : '', 'scene')
  if (cue === 'media' || scene === 'media') {
    const evidence = focus.some((t) => t.media) || last.media || supplied(recent + '\n' + raw, own)
    return evidence ? undefined : 'media'
  }
  if (
    asking &&
    /谁[带拿管值做接去来搬]|值班|分工|负责|交班|轮到/.test(line) &&
    (handoff.test(earlier) || correction.test(earlier) || handoff.test(line))
  )
    return 'change'
  if (cue === 'many' || scene === 'many') return 'many'
  if (objectPlace.test(line) && asking) return 'where'
  if (asking && ((continues && correction.test(earlier)) || correction.test(line))) return 'revise'
  if (asking && ((continues && handoff.test(earlier)) || handoff.test(line))) return 'change'
  if (
    asking &&
    ((callback.test(line) && /交班|负责|分工|接[手班]|谁带|轮到|谁拿|谁来|谁管|谁去|谁接|改到/.test(line)) ||
      recap.test(line)) &&
    history.some((t) => handoff.test(t.body) || correction.test(t.body))
  )
    return 'change'
  if (linked && (asking || /接着|他说|她说|这句|这条|他说的|什么意思/.test(line))) return 'thread'
  if (scene) return scene
  if (asking && callback.test(line) && (related.length || same.length > 3)) return 'recall'
  if (/私聊|群里|换个场合/.test(line) && boundary.test(around) && asking) return 'aside'
  return undefined
}

export function selectCue(turns: Turn[], own: string, mode: Mode): Cue | undefined {
  const cue = read(turns, own, mode)
  if (!cue || (mode === 'social' && !SOCIAL.has(cue)) || (mode === 'scene' && SOCIAL.has(cue))) return
  return cue
}

import { linkedTurns, MAX_TURNS, quote, selectCue, type Turn } from './dialogue.ts'
import { note, SOCIAL, type Cue, type Mode } from './reader.ts'

/**
 * Slot names, messages and identities stay local. Only small counters, positions
 * in the question and phrases from this file may cross the hint boundary.
 * Positions count incoming lines in this conversation, back from the question.
 */
export type Advice = { key: Cue; text: string; grounded: boolean }
type Slot = {
  item: string
  verb: string
  owners: Map<string, number>
  proposed: boolean
  dropped: boolean
  unclear: boolean
}
const historical = /最初|一开始|原(?:来|本|先|定)|起初|最早|先前|之前|改[口期]前|当初|本来/
const topic = /(?:周|星期|礼拜)[一二三四五六日天]|今天|明天|后天|昨晚|今晚|明晚/g
const adjust = /我改(?!口)|更正|不对|说反|改一下|改成|改为|口误|说错|换成|改带|弄反|改拿|纠正|以这条为准/
const maybe =
  /要不|提议|建议|打算|可能|好像|或许|如果|假如|不如|应该|能否|能不能|似乎|据说|听说|据悉|说是|比如|例如|假设|要是|不确定|[?？吗嘛吧]|行不行|可以不|怎么样|好不好/
const privateStage =
  /心想|心里|内心|想着|偷偷|悄悄|没(?:有)?看见|没(?:有)?听见|背着你|背对|听不见|看不见|趁.{0,6}不注意|心声|旁白(?!稿|词|文案|台词|脚本)|保密|秘密|别告诉|别跟|不在场|视线外|暗地里|瞒着|独白|【|（|\(/
const quoting = /[“”「」『』"'<>《》\x60]|转述|原文|转发|[：:]\s*我/
const questionVerb =
  /谁(?:来|去|要|会)?(负责|准备|购买|保管|带|拿|买|做|送|管|搬|接|交|订|写|读|演)(?:了)?([\p{L}\p{N}_·-]{1,16})/gu
const retroVerb =
  /^([\p{L}\p{N}_·-]{1,16}?)(?:由|归|是)?谁(?:来|去|要|会)?(负责|准备|购买|保管|带|拿|买|做|送|管|搬|接|交|订|写|读|演)(?:的)?$/u
const ownerVerb =
  /^(?:好[的啊呀]?|那就?|还是|最后|就|这次|改成|换成|改为|现在|更正|我更正|说错了|对){0,3}(?:我(?:自己|负责|来|去|会|来负责|改|就)?)(负责|准备|购买|保管|带|拿|买|做|送|管|搬|接|交|订|写|读|演)([\p{L}\p{N}_·-]{1,16})$/u
const prefix =
  /^(?:那|到底|后来|最后|最终|所以|现在|这次|明天|今天|后天|今晚|明晚|周[一二三四五六日天]|麻烦|问一下|请问|到时|咱们|大家|值班|聚餐|野餐|出门|然后|还|和|以及|还有)+/
const suffix = /(?:来着|呢|呀|啊|啦|哦|嘛|了|的|吧|哈|哟)+$/
function lineOf(t: Turn) {
  return t.body
    .trim()
    .replace(quote, '')
    .replace(/^@\S{1,64}\s+/, '')
    .trim()
}
function slotsOf(line: string) {
  const slots: Slot[] = []
  for (const part of line.split(/[，,、？?。！!；;\s]+/u)) {
    if (!part) continue
    const phrase = part.replace(prefix, '').replace(suffix, '')
    const direct = [...phrase.matchAll(questionVerb)]
    const reverse = retroVerb.exec(phrase)
    if (direct.length !== 1 && !reverse) {
      if (/谁|[哪何]|什么|几[个位]/.test(phrase)) return []
      continue
    }
    const verb = reverse ? reverse[2] : direct[0][1]
    const item = reverse ? reverse[1] : direct[0][2]
    if (!item || /谁|什么|哪|还是|[要了的和或跟也去]/.test(item) || slots.some((s) => s.item === item))
      return []
    slots.push({ item, verb, owners: new Map(), proposed: false, dropped: false, unclear: false })
  }
  return slots.length <= 3 ? slots : []
}
function dates(s: string) {
  return (s.match(topic) ?? []).map((d) => d.replace(/星期|礼拜/, '周').replace('周天', '周日'))
}
function decline(slot: Slot, speaker: string) {
  if (slot.owners.delete(speaker)) slot.dropped = true
}
function normalized(s: string) {
  return s
    .replace(/^(?:周|星期|礼拜)[一二三四五六日天]|^(?:今天|明天|后天|今晚|明晚)/, '')
    .replace(suffix, '')
}
function ownership(piece: string, slot: Slot) {
  const p = normalized(piece)
  const ordinary = ownerVerb.exec(p)
  if (ordinary?.[1] === slot.verb && ordinary[2] === slot.item) return true
  if (!p.startsWith(slot.item)) return false
  const tail = p.slice(slot.item.length)
  return (
    tail === '我' + slot.verb ||
    tail === '我来' + slot.verb ||
    tail === '我自己' + slot.verb ||
    tail === '由我' + slot.verb ||
    tail === '归我' ||
    tail === '交给我' ||
    tail === '我负责'
  )
}
function matchingTurn(history: Turn[], turn: Turn, slots: Slot[]) {
  if (!quote.test(turn.body.trim())) return
  const ref = linkedTurns(history, turn).at(-1)
  if (!ref || ref.speaker === turn.speaker || quoting.test(ref.body) || privateStage.test(lineOf(ref))) return
  const body = lineOf(ref)
  const mentioned = ref.body.match(/(?:^|\s)@(\S{1,64})\s/)
  if (mentioned && mentioned[1] !== turn.name) return
  if (/如果|要是|假如|假设|或者|能不能不|没法|不用|你不|[，,。].{1,20}[吗呢?？]/.test(body)) return
  const targets = slots.filter((s) => body.includes(s.item) && body.includes(s.verb))
  if (
    targets.length !== 1 ||
    !/你|[?？]|要不|可以|能不能/.test(body) ||
    /[或还]是|哪个|我来|你别|不用|不要|不带/.test(body)
  )
    return
  const target = targets[0]
  // “小满你带？”不能由引用这条消息的另一位代为答应。
  const prompt = body.replace(/^(?:要不|还是|明天|今天|那就?|请|麻烦|可以|不如|这次|能不能)+/, '')
  const named = turn.name && prompt.startsWith(turn.name) ? turn.name : ''
  if (!named && !mentioned && quote.test(ref.body.trim())) {
    const listener = linkedTurns(history.slice(0, history.indexOf(ref)), ref).at(-1)
    if (!listener || listener.speaker !== turn.speaker) return
  }
  const addressed = prompt.slice(named.length)
  if (named && history.some((t) => t.name === turn.name && t.speaker !== turn.speaker)) return
  if (!named && !addressed.startsWith('你')) return
  if (!addressed.replace(/^你?(?:来|去)?/, '').startsWith(target.verb + target.item)) return
  return target
}

// Only a direct continuation or a unique reply to one's own line can inherit a missing subject.
function antecedent(history: Turn[], i: number) {
  const t = history[i]
  const prev = quote.test(t.body.trim()) ? linkedTurns(history.slice(0, i), t).at(-1) : history[i - 1]
  return prev?.speaker === t.speaker ? prev : undefined
}

function restoreSubject(history: Turn[], i: number, text: string) {
  if (maybe.test(text)) return text
  const change =
    /^(?:(?:不对|说错了|更正|口误)[，, ]*)?(?:我)?改(成|为)?([\p{L}\p{N}_·-]{1,18})[。！!]*$/u.exec(text)
  if (!change) return text
  const prior = antecedent(history, i)
  if (!prior) return text
  const base = lineOf(prior).replace(/[。！!]+$/, '')
  if (maybe.test(base) || privateStage.test(base) || quoting.test(base)) return text
  const earlier = ownerVerb.exec(normalized(base))
  if (!earlier) return text
  const verb = earlier[1]
  const item = change[2].startsWith(verb) ? change[2].slice(verb.length) : change[1] ? change[2] : ''
  if (!item || /^(?:你|他|她|不|没|明天|今天|周|下次)/.test(item)) return text
  return '更正，我' + verb + item
}

/** Transient, for the local rehearsal only. The World returns render()'s text, never this structure. */
export function assignments(turns: Turn[]) {
  const last = turns.at(-1)
  if (!last) return []
  const line = lineOf(last)
  if (
    !line.includes('谁') ||
    historical.test(line) ||
    line.length > 120 ||
    privateStage.test(line) ||
    quoting.test(line)
  )
    return []
  const slots = slotsOf(line)
  if (!slots.length) return []
  const datesAsked = dates(line)
  if (new Set(datesAsked).size > 1) return []
  const encountered = new Set<string>()
  const history = turns.slice(-MAX_TURNS, -1)
  for (const [i, t] of history.entries()) {
    const text = lineOf(t)
    if (text.length > 600 || !text || privateStage.test(text) || quoting.test(text)) continue
    const raw = restoreSubject(history, i, text)
    const here = dates(raw === text ? text : lineOf(antecedent(history, i)!))
    if (datesAsked.length && here.some((d) => d !== datesAsked[0])) continue
    if (slots.some((s) => raw.includes(s.item))) for (const date of here) encountered.add(date)
    const ref =
      /^(?:好[呀啊的]?|行[呀啊]?|可以|没问题|我来|包在我身上|算我一个|我来吧|交给我)[。！!~～]*$/.test(raw)
        ? matchingTurn(history.slice(0, i), t, slots)
        : undefined
    const offset = history.length - i
    if (/^(?:今天|那天)?(?:我)?(?:临时)?(?:来不了|不来了|去不了)[了啦]?[。！!]*$/.test(raw)) {
      for (const s of slots) if (s.owners.has(t.speaker)) s.unclear = true
    }
    const corrected = adjust.test(raw)
    const clauses = raw.split(/[，,。！!；;？?\n]+/u)
    const turnBack = clauses.findLastIndex((s) => adjust.test(s.trim()))
    const hasPrior =
      turnBack > 0 && clauses.slice(0, turnBack).some((s) => ownerVerb.test(normalized(s.trim())))
    const pieces = raw
      .split(/(?:[，,。！!；;\n]+|(?<=[？?]))/)
      .map((s) => s.trim())
      .filter(Boolean)
    const commitments = new Set<Slot>()
    const discarded =
      hasPrior &&
      !maybe.test(raw) &&
      clauses.slice(turnBack).some((s) => ownerVerb.test(normalized(s.trim())) || /^改[带拿]/.test(s.trim()))
        ? new Set(clauses.slice(0, turnBack).map((s) => s.trim()))
        : new Set<string>()
    const open =
      /假如|如果|例如|假设|要是|比如|听说|^(?:要不|不如)[，,]|[，,](?:好不好|怎么样|行吗|可以吗|还是.{0,25}[?？吗])/.test(
        raw,
      )
    for (const slot of slots) {
      if (ref === slot) commitments.add(slot)
      for (const piece of pieces) {
        if (!piece.includes(slot.item)) continue
        const doubtful = maybe.test(piece) || open || (pieces.length === 1 && maybe.test(raw))
        if (discarded.has(piece) && ownership(piece, slot)) {
          decline(slot, t.speaker)
          slot.dropped = true
          continue
        }
        const denied =
          /(?:我(?:自己)?(?:临时|就|实在)?(?:不|没法|不能|不用|不再|没空|不想|没办法)|我.{0,3}不(?:了|动|成|来)|我取消|我撤回|我没(?:有)?说(?:过)?我)/.test(
            piece,
          ) ||
          (slot.owners.has(t.speaker) &&
            piece.startsWith(slot.item + slot.verb + '不') &&
            /不(?:了|动|成|来)/.test(piece))
        if (!doubtful && denied && piece.includes(slot.verb)) {
          commitments.delete(slot)
          decline(slot, t.speaker)
          slot.dropped = true
          continue
        }
        if (!doubtful && (ownership(piece, slot) || (piece === '改' + slot.verb + slot.item && hasPrior))) {
          commitments.add(slot)
          continue
        }
        if (!piece.includes(slot.verb) && !/负责|换人|改为|取消/.test(piece)) continue
        if (!doubtful && corrected && !piece.includes('我')) decline(slot, t.speaker)
        if (!doubtful && /取消|不用|不带了|换人/.test(piece) && slot.owners.size) slot.unclear = true
        slot.proposed = true
      }
    }
    if (corrected && commitments.size === 1 && !/另外|还要|也要|加上|再带|也带|顺便|一起/.test(raw)) {
      const [next] = commitments
      const old = slots.filter((s) => s.owners.has(t.speaker) && !commitments.has(s) && s.verb === next.verb)
      if (old.length === 1) decline(old[0], t.speaker)
      else for (const s of old) s.unclear = true
    }
    const cancel =
      /^(?:刚才那句|我刚才说的|上条|我那份)?(?:撤回|作废|说错了|不算了|当我没说|我不去了|我取消了|我(?:不|不能|没法)?(?:带|拿|买|送|负责|准备)(?:不了)?[了啦])[。！!]*$/.test(
        raw,
      )
    if (cancel && !/^我(?:带|拿|买|送|负责|准备)[了啦][。！!]*$/.test(raw)) {
      const explicit = quote.test(t.body.trim())
      const previous = explicit
        ? linkedTurns(history.slice(0, i), t).at(-1)
        : history.slice(0, i).findLast((s) => s.speaker === t.speaker)
      if (previous && previous.speaker === t.speaker) {
        const delta = history.length - history.indexOf(previous)
        for (const s of slots) if (s.owners.get(t.speaker) === delta) decline(s, t.speaker)
      }
    }
    if (/[，,。](?:算了|当我没说|作废|还是我不带了)[。！!]*$/.test(raw)) {
      for (const s of commitments) {
        decline(s, t.speaker)
        s.dropped = true
      }
      commitments.clear()
    }
    // A one-item question can omit the replacement. Never revive its superseded promise.
    if (corrected && !commitments.size && !open && !maybe.test(raw)) {
      for (const p of pieces) {
        const replacement = ownerVerb.exec(normalized(p))
        if (!replacement) continue
        for (const s of slots)
          if (s.verb === replacement[1] && s.item !== replacement[2]) decline(s, t.speaker)
      }
    }
    for (const s of commitments) {
      s.owners.set(t.speaker, offset)
      s.unclear = false
    }
  }
  if (encountered.size > 1) return []
  return slots.some((s) => s.owners.size || s.proposed || s.dropped) ? slots : []
}

export function stateOf(s: Slot) {
  if (s.unclear || s.owners.size > 1) return '有分歧，待核对'
  if (s.owners.size === 1) return '已认领'
  if (s.proposed) return '仅提过，待确认'
  if (s.dropped) return '已撤回，待确认'
  return '未见确认'
}
function render(slots: Slot[], brief: boolean) {
  const parts = slots.map((slot, i) => {
    const status = stateOf(slot)
    const offset = Array.from(slot.owners.values())[0]
    return (
      (slots.length > 1 ? '第' + (i + 1) + '项' : '这项') +
      (status === '已认领' ? '由前' + offset + '条的发言人认领' : status)
    )
  })
  return (
    (brief ? '按问序往前数来信，' : '按所问顺序，从提问往前只数本会话来信。') +
    parts.join('，') +
    '。' +
    (brief ? '' : '对照原话，用名字答。')
  )
}

function positions(history: Turn[], last: Turn, brief: boolean) {
  const chain = linkedTurns(history, last)
  const target = chain.at(-1)
  const offset = (t: Turn) => '前' + (history.length - history.indexOf(t)) + '条'
  const count = brief ? '倒数来信，' : '从这句往前数本会话来信，'
  if (target) {
    const original = lineOf(target)
    if (quoting.test(original) || privateStage.test(original)) return
    const addressee = chain.at(-2)
    const direct = /(?:^|\]\s*)@\S{1,64}\(你\)(?:\s|$)/.test(target.body.trim())
    const mention = target.body.includes('@')
    const who = target.speaker === last.speaker ? '提问者本人' : offset(target) + '的发言人'
    let you = ''
    if (/你(?!们)/.test(original) && !/对.{1,12}说|转告|他说|她说|听说|如果/.test(original)) {
      if (direct) you = '，那句“你”指被点名的角色'
      else if (addressee && !mention && target.speaker !== addressee.speaker)
        you = '，那句“你”先对照' + offset(addressee) + '的发言人'
      else you = '，“你”看原收件人，缺了就留待确认'
    }
    return count + '引用的是' + offset(target) + '，原话里的“我”是' + who + you + '。'
  }
  if (quote.test(last.body.trim())) return
  for (const row of [last, ...history.slice(-4).reverse()]) {
    if (row.speaker !== last.speaker || !/[“「『"]/.test(row.body)) continue
    const before = row.body.split(/[“「『"]/)[0]
    if (/给我|对我说|跟我说|问我|私信我|告诉我|发我/.test(before))
      return '这是别人对提问者说的。引文里的“你”指提问者，“我”指原作者。'
    if (/我(?:刚刚?|昨天|今天|当时)?(?:发给|对|跟|告诉|问|私信)/.test(before))
      return '这句由提问者说给别人听。引文里的“我”是提问者，“你”看当时的收件人。'
    if (/^[^：:，,]{1,18}(?:对|给|跟)[^：:，,]{1,18}(?:说|写|发|问)(?:了)?[：:，,]?\s*$/.test(before))
      return '引号前点出了两个人。原话里的“我”对应说话人，“你”对应当时听话的那位。'
  }
  const sameName = last.name && history.findLast((t) => t.name === last.name && t.speaker !== last.speaker)
  if (sameName) return count + offset(sameName) + '和提问者同名，是两个人。分开看各自说过的话。'
  return
}

function view(history: Turn[], last: Turn, brief: boolean) {
  const utterances = [...history.slice(-4), last]
  for (const row of utterances.reverse()) {
    const line = lineOf(row)
    if (!privateStage.test(line) || (quoting.test(line) && !/旁白|心想|内心/.test(line))) continue
    const inner = /心想|心里|内心|心声|独白|暗自|默念|脑海/.test(line)
    const unseen =
      /视线外|背对|背着你|没(?:有)?看见|不在场|没注意到|暗地里|看不到|看不见|趁.{0,6}不注意/.test(line)
    const silent = /没(?:有)?听见|隔音|听不见|听不到|无声|不在场/.test(line)
    const visible = /你(?:能|只|正好|亲眼|恰好)?(?:看到|看见|瞧见)|当着你的面|在你眼前/.test(line)
    const audible = /你(?:能|只|正好|亲耳|恰好)?(?:听到|听见)|对你说|大声喊|出声说/.test(line)
    const loc =
      row === last ? '这句' : '从现在往前数，本会话第' + (history.length - history.indexOf(row)) + '条来信'
    const hidden = [inner ? '心声' : '', unseen ? '视线外的动作' : '', silent ? '没听到的话' : ''].filter(
      Boolean,
    )
    if (!hidden.length) continue
    const known = [visible ? '亲眼看到的动作' : '', audible ? '亲耳听到的话' : ''].filter(Boolean)
    return (
      loc +
      '里的' +
      hidden.join('和') +
      '留在旁白。' +
      (known.length ? '从' + known.join('和') + '接戏。' : brief ? '' : '从角色此刻能感知的地方接起。')
    )
  }
  return
}

const dayWord = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
function schedule(history: Turn[], line: string) {
  if (!/哪天|周几|星期几|礼拜几|哪一天/.test(line) || historical.test(line)) return
  const q = line.replace(
    /(?:最后|后来|到底|现在|更正|改[到成在]|定[到在]|到底是|安排在|请问|原来|之前|[是在呢啊呀哦吗？?，,。]|哪天|周几|星期几|礼拜几|哪一天)/g,
    '',
  )
  if (!/^[\p{L}\d]{2,12}$/u.test(q)) return
  const by = new Map<string, number>()
  const dropped = new Set<string>()
  let proposed = false
  const mentioned = new Set<Turn>()
  for (const [i, t] of history.entries()) {
    const body = lineOf(t)
    if (body.length > 80 || quoting.test(body) || privateStage.test(body)) continue
    if (!body.includes(q)) {
      const previous = antecedent(history, i)
      if (
        !previous ||
        !mentioned.has(previous) ||
        !/^(?:(?:不对|更正|改期)[，, ]*)?(?:(?:改[为成在到]|换成|定在|改期到)(?:周|星期|礼拜)[一二三四五六日天]|取消了?|作废)(?:了)?[。！!]*$/.test(
          body,
        )
      )
        continue
    }
    mentioned.add(t)
    const days = dates(body)
    if (maybe.test(body)) {
      proposed = true
      continue
    }
    if (/取消|不去了|作废|改天|待定|另行通知/.test(body)) {
      by.delete(t.speaker)
      dropped.add(t.speaker)
      continue
    }
    if (days.length !== 1 || /不|未|没|多半|听|别人|他|她|报名|截止|预计|暂定/.test(body)) return
    const d = dayWord.indexOf(days[0])
    if (d < 0 || !/(?:定[在好到]|改[成到在为]|安排在|说好|确定|换成|敲定|改期到|更正)/.test(body)) return
    by.set(t.speaker, d)
    dropped.delete(t.speaker)
  }
  if (by.size && new Set(by.values()).size === 1 && !dropped.size)
    return '当事人最后明确说定的是' + dayWord[Array.from(by.values())[0]] + '。按这次的安排接。'
  if (by.size || proposed || dropped.size)
    return (
      '时间还需确认。' +
      (by.size ? '几种说法没对上。' : dropped.size ? '原来的安排已撤下。' : '目前只有提议。')
    )
  return
}

/** Completed handovers only. A promise to bring an object is not possession. */
function custody(history: Turn[], question: string) {
  if (privateStage.test(question) || quoting.test(question)) return
  const line = question
    .trim()
    .replace(/(?:[?？呀啊呢嘛。]|来着)+$/, '')
    .replace(prefix, '')
  const item =
    /^([\p{L}\p{N}_·-]{1,16}?)(?:现在|最后|到底|目前|还)?在谁(?:那|那里|那儿|手上|手里|那边)$/u.exec(
      line,
    )?.[1] ?? /^谁(?:还)?拿着([\p{L}\p{N}_·-]{1,16})$/u.exec(line)?.[1]
  if (!item) return
  for (let i = history.length - 1; i >= 0; i--) {
    const t = history[i]
    const text = lineOf(t).replace(/[。！!啦~～]+$/, '')
    if (
      !text.includes(item) ||
      text.length > 100 ||
      quoting.test(text) ||
      privateStage.test(text) ||
      maybe.test(text)
    )
      continue
    if (/明天|之后|打算|准备|等会|一会|等下|要把|会把|到时候|约好|回头|下次/.test(text)) continue
    const tail = text.slice(text.indexOf(item) + item.length)
    const before = text.slice(0, text.indexOf(item))
    const here =
      (/^(?:现在|刚才|目前|刚刚|刚|已经)?我(?:刚才|刚刚|刚|已经)?(?:拿到|收到了?|接过了?|拿着|拿到了|接到|接到了)$/.test(
        before,
      ) &&
        /^(?:了)?$/.test(tail)) ||
      (/^(?:现在|目前|还是|已经)?$/.test(before) &&
        /^(?:现在|还|目前|已经)?(?:在我这(?:里|儿|边)?|在我手(?:里|上)|我收到了|我拿到了)(?:了)?$/.test(tail))
    if (here)
      return (
        '从提问往前数，本会话前' + (history.length - i) + '条的发言人亲口确认拿到了。按最后一次交接看去向。'
      )
    const sent =
      /^(?:我(?:已经|刚|刚刚)?把|我已将)$/.test(before) && /^(?:还|交|递|转)?给(?:了你|你了)$/.test(tail)
    if (sent && !t.body.includes('@')) {
      const target = linkedTurns(history.slice(0, i), t).at(-1)
      if (target && target.speaker !== t.speaker)
        return (
          '从提问往前数，本会话前' +
          (history.length - i) +
          '条说已交出，对应的收件人看前' +
          (history.length - history.indexOf(target)) +
          '条。有没有接到，看本人回话。'
        )
    }
    if (/丢|给|交|拿|放|找不到|不在|还了|收|寄|转手|落在/.test(text)) return
  }
  return
}

function socialTarget(history: Turn[], last: Turn) {
  const prior = history
    .filter((t) => t.speaker === last.speaker)
    .slice(-4)
    .reverse()
  for (const t of prior) {
    const text = lineOf(t)
    if (!/等你|你说[好过]|答应|迟到|等了|又没来|没赶上/.test(text) || quoting.test(text)) continue
    if (/@\S{1,64}\(你\)/.test(t.body)) return
    const target = linkedTurns(history.slice(0, history.indexOf(t)), t).at(-1)
    if (target && target.speaker !== t.speaker && /你/.test(text) && !t.body.includes('@'))
      return '先前那句在回复另一位发言人。对照原收件人，听听提问者白等的委屈。'
    if (/(?:他|她|对方)(?:又|已经|先前|昨天|明明|明明说)?(?:说|答应|迟到|没来)|等(?:他|她)/.test(text))
      return '对方说起第三个人失约。先陪他聊聊白等这件事。'
    return
  }
  return
}

function evidence(key: Cue | undefined, turns: Turn[], brief: boolean) {
  const last = turns.at(-1)!
  const history = turns.slice(0, -1)
  const line = lineOf(last)
  if (key === 'promise' || key === 'between' || key === 'catch') {
    const text = socialTarget(history, last)
    if (text) return { key: 'between' as const, text }
  }
  if (key && (SOCIAL.has(key) || key === 'aside' || key === 'media')) return
  if (key === 'sight') {
    const text = view(history, last, brief)
    if (text) return { key, text }
    return
  }
  if (
    historical.test(line) &&
    /谁|哪天|周几|星期几|礼拜几/.test(line) &&
    /定|改|带|准备|负责|交|订|写|保管|拿|买/.test(line)
  ) {
    return {
      key: 'change' as const,
      text: '问的是改动前的安排。找最早那次明确说定的内容，后来改成什么可以分开讲。',
    }
  }
  const where = custody(history, line)
  if (where) return { key: 'where' as const, text: where }
  const slots = assignments(turns)
  if (slots.length) return { key: 'change' as const, text: render(slots, brief) }
  if (
    key === 'refer' ||
    key === 'voices' ||
    key === 'thread' ||
    (quote.test(last.body.trim()) && /(?:我|你|谁)(?:[”」』"])?(?:是|指|说|问|答应)|这句|原话/.test(line))
  ) {
    const text = positions(history, last, brief)
    if (text) return { key: key === 'thread' || key === 'voices' ? key : ('refer' as const), text }
  }
  const date = schedule(history, line)
  if (date) return { key: 'change' as const, text: date }
  return
}

/** Shared entry point for both World adapters and the offline playground. */
export function advise(
  input: Turn[],
  own: string,
  mode: Mode,
  brief = false,
  grounded = true,
): Advice | undefined {
  const turns = input.slice(-MAX_TURNS)
  const last = turns.at(-1)
  if (!last || !last.body.trim() || last.body.length > 600 || mode === 'off') return
  const key = selectCue(turns, own, mode)
  if (grounded && (mode === 'scene' || mode === 'auto')) {
    const hint = evidence(key, turns, brief)
    if (hint && hint.text.length <= 112)
      return { key: hint.key, text: '〔本轮接话参考〕' + hint.text, grounded: true }
  }
  return key ? { key, text: note(key, brief), grounded: false } : undefined
}

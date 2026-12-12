import Schema from '@deepseek-ai/schemastery'
import { MAX_TURNS, type Turn } from './dialogue.ts'
import { advise } from './evidence.ts'
import { SCENES, type Mode } from './reader.ts'

export const name = 'huiyi'
export const inject = ['agents', 'systemPrompt'] as const

interface Options {
  mode?: Mode
  brief?: boolean
  grounded?: boolean
  sessionIds?: string[]
}
export const Config = Schema.object({
  mode: Schema.union(['auto', 'social', 'scene', 'off'])
    .default('auto')
    .description('自动、分寸、情境或关闭'),
  brief: Schema.boolean().default(false).description('尽量精简提示'),
  grounded: Schema.boolean()
    .default(true)
    .description('按当前会话的来信顺序核对分工、引用与改口。关闭仅用固定提示。'),
  sessionIds: Schema.array(Schema.string()).default([]).description('留空作用于主会话，或填入指定会话 ID'),
})
interface Message {
  id?: string
  role?: string
  source?: { kind?: string }
  content?: readonly { type?: string; text?: string }[]
}
interface Event {
  type: string
  time: number
  seq: number
  data: Message & { message?: Message; interrupted?: boolean }
}
interface Session {
  id: string
  seq: number
  inheritedEventCount?: number
  header?: { origin?: string; delegationDepth?: number }
  eventAt: (seq: number) => Event | undefined
  surface?: { nodes: readonly number[]; contentGeneration?: number }
}
interface Agent {
  id: string
  session: Session
}
type Decision = { kind: 'reject' } | { kind: 'enter'; messages: Message[] }
interface Host {
  agents: { roots?: () => Agent[] }
  systemPrompt: {
    context: (definition: {
      name: string
      order: number
      interpolate: boolean
      text: (c: { agent?: Agent; signal?: AbortSignal }) => string
    }) => unknown
  }
  on: (name: string, handler: (...args: any[]) => unknown) => unknown
}
const HISTORY_MS = 20 * 60_000
const SKIP = /^(?:[\/#！!]\S+|\x60\x60\x60|diff --git |Traceback \(|\{\s*"|\[\s*\{)/
const skip = (text: string) => SKIP.test(text) && !/^#-?\d{1,22}\s+[\p{L}\p{N}_·-]{1,18}：/u.test(text)
function plain(m: Message | undefined, role: 'user' | 'assistant') {
  if (
    !m ||
    m.role !== role ||
    m.source?.kind !== (role === 'user' ? 'user' : 'model') ||
    !Array.isArray(m.content)
  )
    return ''
  return m.content
    .filter((b) => b?.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim()
}
function lines(m: Message): Turn[] {
  const raw = plain(m, 'user')
  if (!raw || raw.length > 2400 || skip(raw) || raw.includes('\x60\x60\x60')) return []
  const chunks = raw
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (chunks.length > MAX_TURNS || chunks.some((x) => x.length > 600 || skip(x))) return []
  // Multi-speaker transcripts use explicit Chinese labels. No implicit tagging of URLs or ordinary prose.
  return chunks.map((body) => {
    const named = /^#(-?\d{1,22})\s+(.+)$/u.exec(body)
    const pair = /^([\p{L}\p{N}_·-]{1,18})：(.+)$/u.exec(named?.[2] ?? body)
    if (
      pair &&
      chunks.length > 1 &&
      !/^(?:注意|提示|说明|文件|任务|问题|要求|输入|输出|示例|例如|时间|地点|系统|备注|内容)$/.test(pair[1])
    ) {
      return { id: named?.[1], speaker: 'name:' + pair[1], name: pair[1], body: pair[2].trim() }
    }
    return { speaker: 'self', body }
  })
}
function decide(turns: Turn[], own: string, opts: Options) {
  const mode = opts.mode ?? 'auto'
  if (!['auto', 'social', 'scene'].includes(mode)) return
  const cue = advise(turns, own, mode, opts.brief === true, opts.grounded !== false)
  if (cue) return { key: cue.key, title: SCENES[cue.key][0], text: cue.text }
}
/** 离线试句。只返回场景名和本轮提示，无需登录或模型。 */
export function preview(text: string, history: string[] = [], opts: Options = {}) {
  const parse = (s: string) =>
    lines({ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: s }] })
  const current = parse(text)
  if (!current.length) return
  return decide([...history.slice(-MAX_TURNS).flatMap(parse), ...current], '', opts)
}
function recent(session: Session) {
  const turns: Turn[] = []
  let own = ''
  const floor = Math.max(session.inheritedEventCount ?? 0, session.seq - 256, 0)
  const surface = session.surface?.nodes
  const onScreen = surface ? new Set(surface.slice(-180)) : undefined
  const now = Date.now()
  for (let i = session.seq - 1; i >= floor && turns.length < MAX_TURNS - 1; i--) {
    const ev = session.eventAt(i)
    if (!ev) continue
    if (now - ev.time > HISTORY_MS) break
    if (onScreen && !onScreen.has(i)) continue
    if (ev.type === 'user/message' && ev.data?.source?.kind === 'user') {
      const t = lines(ev.data)
      if (!t.length) break
      turns.unshift(...t)
    } else if (ev.type === 'assistant/message' && !ev.data?.interrupted && !own) {
      own = plain(ev.data?.message, 'assistant').slice(-400)
    }
  }
  return { turns, own }
}
export function apply(ctx: Host, opts: Options = {}) {
  if (opts.mode === 'off') return
  const allowed = new Set((opts.sessionIds ?? []).map((x) => x.trim()).filter(Boolean))
  if (opts.sessionIds?.length && !allowed.size) throw new Error('会意 sessionIds 需要有效的会话编号')
  const live = new WeakMap<Agent, { signal: AbortSignal; text: string }>()
  ctx.systemPrompt.context({
    name: 'huiyi',
    order: 560,
    interpolate: false,
    text: ({ agent, signal }) => {
      if (!agent) return ''
      const entry = live.get(agent)
      return entry && entry.signal === signal && !signal?.aborted ? entry.text : ''
    },
  })
  ctx.on(
    'agent/pre-step',
    async ({ agent, signal }: { agent: Agent; signal: AbortSignal }, next: () => Promise<Decision>) => {
      live.delete(agent)
      // 先让宿主和其它插件决定这一轮是否准入。保留原决定对象及所有消息。
      const result = await next()
      if (result.kind !== 'enter' || signal.aborted) return result
      try {
        const s = agent.session
        if (!s || s.id !== agent.id || (allowed.size && !allowed.has(agent.id))) return result
        if (s.header?.origin === 'subagent' || (s.header?.delegationDepth ?? 0) > 0) return result
        if (ctx.agents.roots && !ctx.agents.roots().includes(agent)) return result
        const sources = result.messages.filter((m) => m.role === 'user' && m.source?.kind === 'user')
        if (!sources.length || sources.length > MAX_TURNS) return result
        const latest = lines(sources.at(-1)!)
        if (!latest.length) return result
        const { turns, own } = recent(s)
        const cue = decide([...turns, ...sources.slice(0, -1).flatMap(lines), ...latest], own, opts)
        if (cue) live.set(agent, { signal, text: cue.text })
      } catch {
        /* 本地分析不影响原会话。 */
      }
      return result
    },
  )
  ctx.on('agent/status', ({ agent, status }: { agent: Agent; status: string }) => {
    if (status === 'idle') live.delete(agent)
  })
  ctx.on('agent/disposed', ({ agent }: { agent: Agent }) => {
    live.delete(agent)
  })
}

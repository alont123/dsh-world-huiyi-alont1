import test from 'node:test'
import assert from 'node:assert/strict'
import { Config, preview, apply } from '../dist/index.js'
const delayed = '你说好八点来，我等你半小时了。'
const dry = '您可真准时啊。'
const stop = '别拿我身高开玩笑了。'
const secret = '（她心想，希望你没发现这朵花。）'
const handoff = '小艾：我带桌布，你带饮料。\n小艾：改一下，桌布小李带。\n我：谁带桌布？'
const message = (text, kind = 'user', role = 'user') => ({
  role,
  source: { kind },
  content: [{ type: 'text', text }],
})
const row = (text, age = 0) => ({ type: 'user/message', time: Date.now() - age, data: message(text) })
function fixture(options = {}, history = []) {
  const listeners = new Map()
  let context
  const a = {
    id: 'a',
    session: {
      id: 'a',
      header: {},
      seq: history.length,
      eventAt: (i) => history[i],
      surface: { nodes: history.map((_, i) => i) },
    },
  }
  const b = { id: 'b', session: { id: 'b', header: {}, seq: 0, eventAt: () => undefined } }
  const roots = [a, b]
  apply(
    {
      agents: { roots: () => roots },
      systemPrompt: {
        context: (obj) => {
          context = obj
        },
      },
      on: (name, cb) => listeners.set(name, cb),
    },
    Config(options),
  )
  async function run(agent, msg, ctrl = new AbortController()) {
    const request = { agent, signal: ctrl.signal }
    const decision = { kind: 'enter', messages: Array.isArray(msg) ? msg : [msg] }
    const snapshot = structuredClone(decision)
    let calls = 0
    const result = await listeners.get('agent/pre-step')(request, async () => {
      calls++
      return decision
    })
    assert.equal(calls, 1)
    assert.equal(result, decision)
    assert.deepEqual(result, snapshot)
    return () => context.text(request)
  }
  const read = (arg) => context.text(arg)
  return { a, b, run, read, listeners, roots }
}
test('只在上下文支持时提示反话，区分换人、内心活动和普通闲聊', () => {
  assert.equal(preview(dry), undefined)
  assert.equal(preview(dry, [delayed]).key, 'promise')
  assert.equal(preview('甲：' + delayed + '\n乙：' + dry), undefined)
  assert.equal(preview('甲：' + delayed + '\n' + dry), undefined)
  assert.equal(preview(handoff).key, 'change')
  assert.equal(preview(secret).key, 'sight')
  assert.equal(preview('今天的云有点像鲸鱼'), undefined)
  assert.equal(preview('我只想吐槽，别给建议').key, 'listen')
})
test('输出为固定提示，不含人名和原话，各模式单独生效', () => {
  const cue = preview(handoff, [], { mode: 'scene' })
  assert.doesNotMatch(cue.text, /小艾|小李|桌布|饮料/)
  assert.equal(preview(handoff, [], { mode: 'social' }), undefined)
  assert.equal(preview(secret, [], { mode: 'social' }), undefined)
  assert.equal(preview(stop, [], { mode: 'scene' }), undefined)
  assert.equal(preview(stop, [], { mode: 'social' }).key, 'stop')
  assert.ok(preview(stop, [], { brief: true }).text.length < preview(stop).text.length)
  assert.equal(preview(stop, [], { mode: 'off' }), undefined)
  assert.equal(fixture({ mode: 'off' }).listeners.size, 0)
  assert.throws(() => fixture({ sessionIds: ['  '] }), /会话编号/)
})
test('本轮消息原样传递。提示跟随会话、请求、中断和销毁', async () => {
  const { a, b, run, read, listeners } = fixture({ sessionIds: ['a'] }, [row(delayed)])
  const first = await run(a, message(dry))
  assert.equal(first(), preview(dry, [delayed]).text)
  assert.equal(read({ agent: a, signal: new AbortController().signal }), '')
  assert.equal((await run(b, message(stop)))(), '')
  assert.ok(first())
  assert.equal((await run(a, message('嘿嘿早呀')))(), '')
  assert.equal(first(), '')
  const ctrl = new AbortController()
  const hint = await run(a, message(stop), ctrl)
  assert.ok(hint())
  ctrl.abort()
  assert.equal(hint(), '')
  const last = await run(a, message(stop))
  listeners.get('agent/disposed')({ agent: a })
  assert.equal(last(), '')
})
test('不把插件、工具、隐藏推理、已撤回和超时的发言当成证据', async () => {
  const events = [row(delayed)]
  const { a, run } = fixture({}, events)
  for (const kind of ['plugin', 'runtime-context', 'tool', 'model']) {
    assert.equal((await run(a, message(stop, kind)))(), '')
    events[0] = { ...row(delayed), data: message(delayed, kind) }
    assert.equal((await run(a, message(dry)))(), '')
  }
  events[0] = {
    type: 'assistant/message',
    time: Date.now(),
    data: { interrupted: true, message: message(delayed, 'model', 'assistant') },
  }
  assert.equal((await run(a, message(dry)))(), '')
  events[0] = { ...row(delayed), data: { ...message(''), content: [{ type: 'thinking', text: delayed }] } }
  assert.equal((await run(a, message(dry)))(), '')
  events[0] = row(delayed, 21 * 60 * 1000)
  assert.equal((await run(a, message(dry)))(), '')
  events[0] = row(delayed)
  a.session.surface.nodes = []
  assert.equal((await run(a, message(dry)))(), '')
  a.session.surface.nodes = [0]
  a.session.inheritedEventCount = 1
  assert.equal((await run(a, message(dry)))(), '')
})
test('只处理主会话，保留上游拒绝和异常，解析故障不影响对话', async () => {
  const { a, b, run, roots, listeners } = fixture({}, [row(delayed)])
  a.session.header.origin = 'subagent'
  assert.equal((await run(a, message(stop)))(), '')
  a.session.header = { delegationDepth: 1 }
  assert.equal((await run(a, message(stop)))(), '')
  roots.pop()
  assert.equal((await run(b, message(stop)))(), '')
  a.session.header = {}
  a.session.eventAt = () => {
    throw new Error('fixture')
  }
  assert.equal((await run(a, message(dry)))(), '')
  const step = listeners.get('agent/pre-step'),
    args = { agent: a, signal: new AbortController().signal },
    rejected = { kind: 'reject' }
  assert.equal(await step(args, async () => rejected), rejected)
  await assert.rejects(
    step(args, async () => {
      throw new Error('original')
    }),
    /original/,
  )
})
test('跳过命令、粘贴的代码和长文，本轮连续消息可一起分析', async () => {
  const { a, run } = fixture()
  for (const raw of [
    '/search ' + stop,
    'diff --git a b\n' + stop,
    '\x60\x60\x60\n' + stop + '\n\x60\x60\x60',
    '长'.repeat(610) + stop,
    Array(35).fill(stop).join('\n'),
  ]) {
    assert.equal(preview(raw), undefined)
  }
  assert.equal((await run(a, [message(delayed), message(dry)]))(), preview(dry, [delayed]).text)
})

test('会意 0.2 通过预览和本轮上下文同步核对，开关可回退', async () => {
  const text = '小满：我带桌布，要不小冬带茶壶？\n小田：最后谁带茶壶，谁带桌布？'
  const cue = preview(text)
  assert.match(cue.text, /第1项仅提过，待确认.*第2项由前1条/)
  assert.doesNotMatch(preview(text, [], { grounded: false }).text, /前1条/)
  const { a, run } = fixture()
  assert.equal((await run(a, message(text)))(), cue.text)
  const quoted = preview(
    '#10 小满：我值班。\n#11 小冬：[回复#10] 你把钥匙给我。\n小田：[回复#11] 那句里的“你”指谁？',
  )
  assert.match(quoted.text, /引用的是前1条.*“你”先对照前2条/)
  assert.doesNotMatch(quoted.text, /#10|#11|小冬|钥匙/)
})

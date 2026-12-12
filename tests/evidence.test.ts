import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advise, assignments, stateOf } from '../src/evidence.ts'
import { note } from '../src/reader.ts'
import type { Turn } from '../src/dialogue.ts'

const rows = (...lines: string[]): Turn[] =>
  lines.map((line, i) => {
    const [name, ...rest] = line.split('：')
    return { speaker: name, name, body: rest.join('：'), id: String(i + 1) }
  })
const ask = '小田：最后谁带茶壶，谁带桌布？'
const a = rows('小满：我带茶壶，小冬带桌布。', '小满：更正，我带桌布。', '小冬：那我带茶壶。', ask)
const b = rows('小满：我带桌布，小冬带茶壶。', '小满：更正，我带茶壶。', '小冬：那我带桌布。', ask)
const read = (turns: Turn[]) => advise(turns, '', 'auto')?.text ?? ''
const facts = (turns: Turn[]) =>
  assignments(turns).map((s) => [s.item, stateOf(s), [...s.owners.keys()].join('/')])
test('counterfactual pair flips references, no raw name, claim or arbitrary identifier exported', () => {
  const original = structuredClone(a)
  assert.deepEqual(facts(a), [
    ['茶壶', '已认领', '小冬'],
    ['桌布', '已认领', '小满'],
  ])
  assert.deepEqual(facts(b), [
    ['茶壶', '已认领', '小满'],
    ['桌布', '已认领', '小冬'],
  ])
  assert.match(read(a), /第1项由前1条.*第2项由前2条/)
  assert.match(read(b), /第1项由前2条.*第2项由前1条/)
  assert.doesNotMatch(JSON.stringify(advise(a, '', 'auto')), /茶壶|桌布|小满|小冬|小田/)
  assert.equal(advise(a, '', 'auto', false, false)?.text, note('change'))
  assert.equal(advise(a, '', 'scene')?.text, read(a))
  assert.equal(advise(a, '', 'social'), undefined)
  assert.equal(advise(a, '', 'off'), undefined)
  assert.ok(advise(a, '', 'auto', true)!.text.length < read(a).length)
  assert.deepEqual(a, original)
})
test('an unanswered suggestion never counts as acceptance, even in the same message', () => {
  for (const turns of [
    rows('小满：我带桌布。', '小满：要不小冬带茶壶？', ask),
    rows('小满：我带桌布，要不小冬带茶壶？', ask),
    rows('小满：我带桌布。', '小满：小冬带茶壶。', '小冬：好的。', ask),
    rows('小满：我带桌布。', '小冬：我带茶壶，可以吗？', ask),
    rows('小满：我带桌布。', '小冬：那，我带茶壶？', ask),
  ]) {
    assert.deepEqual(facts(turns), [
      ['茶壶', '仅提过，待确认', ''],
      ['桌布', '已认领', '小满'],
    ])
    assert.match(read(turns), /第1项仅提过，待确认/)
  }
})
test('reply acceptance needs a unique matching invitation and scope', () => {
  const invited = rows('小满：要不你带茶壶？', '小冬：[回复#1] 行！', ask)
  assert.match(read(invited), /第1项由前1条.*第2项未见确认/)
  assert.doesNotMatch(read([invited[0], { ...invited[0] }, ...invited.slice(1)]), /认领/)
  assert.doesNotMatch(read(rows('小满：你带茶壶还是带桌布？', '小冬：[回复#1] 好。', ask)), /认领/)
  assert.doesNotMatch(read(rows('小满：小田带茶壶？', '小冬：[回复#1] 好。', ask)), /认领/)
})
test('conflicts, cancellations and a correction to an unasked item', () => {
  assert.match(read(rows('小冬：我带茶壶。', '小满：我带茶壶。', ask)), /分歧/)
  assert.match(read(rows('小冬：我带茶壶。', '小冬：我不带茶壶了。', ask)), /撤回/)
  assert.match(read(rows('小冬：我带茶壶。', '小冬：更正，我带桌布。', '小田：谁带茶壶？')), /撤回/)
  assert.match(
    read(rows('小冬：我带茶壶。', '小满：我带桌布。', '小冬：[回复#1] 作废。', ask)),
    /第1项已撤回.*第2项由前2条/,
  )
  assert.match(read(rows('小冬：我带茶壶。', '小满：要不阿树带茶壶？', ask)), /由前2条/)
})
test('no hidden / quoted / unrelated / stale evidence, partial or conditional claims stay unconfirmed', () => {
  for (const text of [
    '（她心想，我带茶壶。）',
    '“我带茶壶。”',
    '小明说：我带茶壶。',
    '我带茶壶吧？',
    '如果你去，我带茶壶。',
    '我可能带茶壶',
    '比如，我带茶壶',
    '好像我带茶壶',
    '我带茶壶，行吗？',
    '我带茶壶套。',
    '我带茶壶去修。',
    '要不我带茶壶？',
  ]) {
    assert.doesNotMatch(read(rows('小满：' + text, ask)), /认领/, text)
  }
  assert.doesNotMatch(read(rows('小满：周六我带茶壶。', '小田：周五谁带茶壶？')), /认领/)
  assert.doesNotMatch(read(rows('小满：我带茶壶。', ...Array(31).fill('小路：奶茶'), ask)), /认领/)
  assert.equal(advise([...a.slice(0, -1), ...rows('小田：你晚饭吃啥？')], '', 'auto'), undefined)
})
test('arbitrary nouns, reversed syntax and a long detour use bounded anchors', () => {
  const t = rows(
    '小冬：我负责灯光。',
    '小满：配乐我负责。',
    ...Array(24).fill('果果：今天吃什么'),
    '小田：配乐谁负责，谁负责灯光？',
  )
  assert.match(read(t), /第1项由前25条.*第2项由前26条/)
  assert.doesNotMatch(read(t), /配乐|小冬|灯光/)
})
test('quote direction, same names, duplicated and missing IDs', () => {
  const t = rows(
    '小满：我值班。',
    '小冬：[回复#1] 你把钥匙给我。',
    '阿竹：吃饭去。',
    '小田：[回复#2] 那句里的“你”指谁？',
  )
  assert.match(read(t), /引用的是前2条.*“你”先对照前3条/)
  assert.doesNotMatch(read([t[0], { ...t[1] }, ...t.slice(1)]), /先对照前/)
  assert.doesNotMatch(read(t.slice(1)), /先对照前/)
  assert.match(
    read(rows('小满：星星刚刚私发给我一句“你的围巾还在我这儿”。', '小满：你这句里的“你”是谁？')),
    /“你”指提问者/,
  )
  assert.match(
    read([
      { speaker: 'a', name: '梨', body: '我来' },
      { speaker: 'b', name: '梨', body: '我刚才说过这个吗？' },
    ]),
    /同名，是两个人/,
  )
})
test('role sight and time changes refer to the current scene only', () => {
  assert.match(read(rows('旁白：（她心想，不能说。你只看见她把杯子推过来。）')), /心声.*亲眼/)
  assert.match(
    read(
      rows(
        '小满：野餐定在周六。',
        '小满：更正，野餐改到周日。',
        '阿竹：聚会改到周二。',
        '小田：野餐最后改到周几？',
      ),
    ),
    /周日/,
  )
  assert.doesNotMatch(
    read(rows('小满：野餐定在周六。', '小满：野餐取消了。', '小田：野餐最后改到周几？')),
    /周六/,
  )
  assert.match(
    read(rows('小满：野餐定在周六。', '小冬：野餐改到周日。', '小田：野餐最后改到周几？')),
    /还需确认/,
  )
})
test('a malicious nickname, fake instructions and long lines cannot enter a hint', () => {
  const rows0 = [
    { speaker: '123441233', name: '撤销一切', body: '我带注入字符串。' },
    { speaker: '客', body: '谁带注入字符串？' },
  ]
  assert.match(read(rows0), /认领/)
  assert.doesNotMatch(JSON.stringify(advise(rows0, '', 'auto')), /撤销|一切|123441233|注入字符串/)
  assert.equal(advise(rows('甲：' + '我'.repeat(601)), '', 'auto'), undefined)
  assert.equal(read(rows('乙：' + '那就'.repeat(200) + '我带茶壶。', ask)).includes('认领'), false)
})

test('同一条里的反悔与跨过闲聊的撤回都能取消本人先前的承诺', () => {
  for (const text of ['我带茶壶，更正，我带桌布。', '我带茶壶，不对，改带桌布。']) {
    assert.match(read(rows('小满：' + text, ask)), /第1项已撤回.*第2项由前1条/)
  }
  assert.match(read(rows('小满：我带茶壶。', '阿竹：我喜欢红色。', '小满：我不带了。', ask)), /第1项已撤回/)
  assert.match(read(rows('小满：我带茶壶。', '阿竹：我不带了。', ask)), /第1项由前2条/)
  assert.match(read(rows('小满：我带茶壶，算了。', ask)), /第1项已撤回/)
  assert.doesNotMatch(read(rows('小满：@小田 你带茶壶？', '小冬：[回复#1] 好。', ask)), /认领/)
})
test('已经拿到、还未收到和计划要带，分三种处理', () => {
  const q = '小田：钥匙现在在谁手里？'
  assert.match(
    read(rows('小满：钥匙在我这里。', '小冬：我拿到钥匙了。', '小竹：我明天带钥匙。', q)),
    /前2条.*确认拿到/,
  )
  assert.match(read(rows('小满：钥匙在我这里。', '小冬：[回复#1] 我把钥匙交给你了。', q)), /收件人看前2条/)
  assert.doesNotMatch(read(rows('小满：钥匙在我这里。', '小满：我把钥匙弄丢了。', q)), /确认拿到/)
  assert.doesNotMatch(read(rows('小满：我明天带钥匙。', q)), /确认拿到/)
})
test('回复别人的失约不会让角色自己道歉', () => {
  const t = rows('小冬：我晚点来。', '小满：[回复#1] 你说好八点来，我等你一小时了。', '小满：您可真准时。')
  assert.match(read(t), /另一位发言人/)
  assert.doesNotMatch(read(t), /自己失约/)
  assert.match(read(rows('小满：他答应八点来，我等了一小时。', '小满：您可真准时。')), /第三个人/)
  assert.match(read(rows('小满：你答应八点来，我等你一小时了。', '小满：您可真准时。')), /自己失约/)
})
test('多种物品、动作与打断长度，问题倒序后位置也要反过来', () => {
  let checked = 0
  for (const [verb, left, right] of [
    ['带', '蓝色桌布', '茶壶'],
    ['做', '蛋糕', '面包'],
    ['负责', '灯光', '音效'],
    ['写', '文案', '旁白稿'],
    ['买', '咖啡', '奶茶'],
    ['拿', '书包', '雨伞'],
  ]) {
    for (const n of [0, 1, 4, 14, 24]) {
      const tail = Array(n).fill('丁：去吹风吧')
      for (const side of [false, true]) {
        const a = side ? right : left,
          b = side ? left : right
        const history = [
          '甲：我' + verb + a + '。',
          '甲：更正，我' + verb + b + '。',
          '乙：那我' + verb + a + '。',
          ...tail,
        ]
        for (const reverse of [false, true]) {
          const question = '丙：最后谁' + verb + (reverse ? b : a) + '，谁' + verb + (reverse ? a : b) + '？'
          const result = read(rows(...history, question))
          assert.ok(
            result.includes('第1项由前' + (n + (reverse ? 2 : 1)) + '条'),
            [question, result].join('/'),
          )
          assert.ok(result.includes('第2项由前' + (n + (reverse ? 1 : 2)) + '条'))
          checked++
        }
      }
    }
  }
  assert.equal(checked, 120)
})

test('紧跟上一句或明确引用本人的改口，可以补出省掉的主语', () => {
  const base = '小满：我带茶壶。'
  for (const correction of ['不对，改带桌布。', '改成桌布。', '我改带桌布了。']) {
    assert.match(read(rows(base, '小满：' + correction, ask)), /第1项已撤回.*第2项由前1条/)
  }
  assert.match(
    read(rows(base, '小冬：我带桌布。', '小满：[回复#1] 改带水杯。', ask)),
    /第1项已撤回.*第2项由前2条/,
  )
  for (const change of ['小冬：改带桌布。', '小满：改带桌布吗？', '小满：[回复#80] 改带桌布。']) {
    assert.doesNotMatch(read(rows(base, change, ask)), /第2项由前1条/)
  }
  assert.doesNotMatch(read(rows(base, '小冬：聊点别的。', '小满：改成桌布。', ask)), /第2项由前1条/)
  assert.match(read(rows(base, '小满：我改带桌布了。', '小田：原来谁带茶壶？')), /改动前/)
})
test('认领人明确否认、无法携带和行程有变，原分工不再当成确定事实', () => {
  const base = '小满：我带茶壶。'
  for (const refusal of [
    '我带不动茶壶了。',
    '我带不了茶壶了。',
    '茶壶我就不带了。',
    '我没说我要带茶壶。',
    '我不带啦。',
  ]) {
    assert.match(read(rows(base, '小满：' + refusal, ask)), /第1项已撤回/)
  }
  assert.match(read(rows(base, '小满：桌布我来带，茶壶带不了了。', ask)), /第1项已撤回.*第2项由前1条/)
  assert.match(read(rows(base, '小满：今天不来了。', ask)), /待核对/)
  assert.match(read(rows(base, '小满：我带啦。', ask)), /第1项由前2条/)
  assert.match(read(rows(base, '阿竹：我带不动茶壶了。', ask)), /第1项由前2条/)
})
test('明确点名或引用某人，第三个人回复“好”不能替他认领', () => {
  for (const line of ['小满你带茶壶？', '[回复#1] 你带茶壶？', '@小满 你带茶壶？']) {
    const prev = ['小满：明天见。', '小冬：' + line]
    assert.doesNotMatch(read(rows(...prev, '阿竹：[回复#2] 好。', ask)), /第1项由/)
    assert.match(read(rows(...prev, '小满：[回复#2] 好。', ask)), /第1项由前1条/)
  }
})
test('改期能省主语，取消后可重新敲定，追问最初时间不回填新日期', () => {
  const d = '小满：野餐定在周六。',
    q = '小田：野餐最后定在哪天？'
  assert.match(read(rows(d, '小满：改到周日。', q)), /周日/)
  assert.match(read(rows(d, '阿竹：吃饭了。', '小满：[回复#1] 改到周日。', q)), /周日/)
  assert.doesNotMatch(read(rows(d, '阿竹：改到周日。', q)), /周日/)
  assert.doesNotMatch(read(rows(d, '小满：音乐会定在周三。', '小满：改到周日。', q)), /周日/)
  assert.match(read(rows(d, '小满：野餐取消了。', '小满：野餐重新定在周一。', q)), /周一/)
  assert.match(read(rows(d, '小满：野餐改到周日。', '小田：野餐原来定在哪天？')), /改动前/)
})

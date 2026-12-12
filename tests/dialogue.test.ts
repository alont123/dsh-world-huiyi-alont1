import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectCue, type Turn } from '../src/dialogue.ts'
import { note, SCENES, SOCIAL, type Mode, type Cue } from '../src/reader.ts'

function line(body: string, speaker = 1, id?: number, name = '小树' + speaker): Turn {
  return { body, speaker: String(speaker), name, id: id?.toString() }
}
const run = (turns: Turn[], mode: Mode = 'auto', own = '') => selectCue(turns, own, mode)
const chatter = (n: number) => Array.from({ length: n }, (_, i) => line('一起吃红豆饼呀。', i + 200, 100 + i))
test('the last agreement can survive 24 off-topic messages', () => {
  const history = [
    line('周五我拿茶壶，栗子拿桌布。', 1, 2),
    line('周五更正，桌布我自己拿，茶壶栗子来带。', 1, 3),
    ...chatter(24),
    line('周五值班谁带茶壶、谁带桌布？', 3, 77),
  ]
  const snapshot = structuredClone(history)
  assert.equal(run(history), 'change')
  assert.equal(run(history, 'social'), undefined)
  assert.deepEqual(history, snapshot)
})
test('three levels of replies, signed ids, duplicates and expired targets', () => {
  const question = line('[回复#4] 后来怎么样了？', 9, 42)
  const refs = [line('茶壶交给小乐负责。', 1, 2), line('[回复#2] 好呀。', 2, 3), line('[回复#3] 嗯。', 3, 4)]
  assert.equal(run([...refs, ...chatter(14), question]), 'change')
  assert.equal(run([...refs, line('另一个话题', 8, 4), question]), 'status')
  assert.equal(run([...refs, ...chatter(32), question]), 'status')
  assert.equal(
    run([line('花盆放在门口。', 1, -42), ...chatter(9), line('@阿蓝(你) [回复#-42] 这条什么意思？', 4, 66)]),
    'thread',
  )
})
test('same display name does not imply same identity', () => {
  assert.equal(
    run([line('我刚答应换班。', 11, 2, '小明'), line('我刚才说过这个吗？', 12, 9, '小明')]),
    'voices',
  )
  assert.equal(run([line('刚被拒绝了。', 11), line('算了', 12)]), undefined)
  assert.equal(run([line('刚被拒绝了。', 11), ...chatter(14), line('算了', 11)]), 'hurt')
  assert.equal(run([line('我在等你。', 11), line('你忙吧', 12)]), undefined)
  assert.equal(run([line('看了我的视频没？', 11), line('哪张更好看？', 12)]), undefined)
})
test('broken promise, sarcasm and affection', () => {
  const context = [line('八点你说会来，可我等你一个小时了。', 1), ...chatter(18), line('您可真准时啊。', 1)]
  assert.equal(run(context, 'social'), 'promise')
  assert.equal(run(context, 'scene'), undefined)
  assert.equal(run([line('我又迟到了。', 22), line('你忙吧', 11)]), undefined)
  assert.equal(run([line('我已经等了很久。'), line('你忙吧')]), 'between')
  assert.equal(run([line('刚才他是夸我还是在说反话？')]), 'irony')
  assert.equal(run([line('你说要来。'), line('别再提那件事了！')]), 'stop')
  assert.equal(run([line('你还挺早，路上小心')]), undefined)
})
test('storytelling, quotations and possession', () => {
  assert.equal(
    run([line('（旁白：他把东西藏在你视线外。）'), ...chatter(12), line('我走进来，抬头望着你。')]),
    'sight',
  )
  assert.equal(run([line('上回的帐篷在谁手里来着？')]), 'where')
  assert.equal(run([line('“别闹了”')]), undefined)
  assert.equal(run([line('他让我转告“别拿我开玩笑”')]), undefined)
  assert.equal(run([line('前面咖啡馆最后改到星期几？')], 'off'), undefined)
  assert.equal(run([line('别停，继续损，越欠越好')]), 'play')
  assert.equal(run([line('你这句里的“你”是谁？')]), 'refer')
  assert.equal(run([line('先替我保密。'), line('私下说的能公开吗？')]), 'aside')
})
test('each mode selects only its own cues, both styles use a single fixed line', () => {
  const samples: [string, Cue][] = [
    ['别再拿我身高开玩笑了', 'stop'],
    ['发错了，打扰了', 'exit'],
    ['陪我吐槽一下就好', 'listen'],
    ['帮我给这盘糊掉的饼起个名', 'play'],
    ['那结果怎么样了？', 'status'],
    ['哪张照片好看？', 'media'],
    ['他问你这句话指的是谁？', 'refer'],
    ['我说错了，是我去拿。记得吗？', 'revise'],
    ['公交卡在你那儿吗？明天去不去？', 'many'],
  ]
  for (const [body, cue] of samples) {
    const turns = [line(body)]
    assert.equal(run(turns), cue, body)
    assert.equal(run(turns, 'social'), SOCIAL.has(cue) ? cue : undefined)
    assert.equal(run(turns, 'scene'), SOCIAL.has(cue) ? undefined : cue)
    assert.equal(run(turns, 'off'), undefined)
  }
  for (const cue of Object.keys(SCENES) as Cue[]) {
    assert.match(note(cue), /^〔本轮接话参考〕[^\n]+。$/)
    assert.ok(note(cue, true).length < note(cue).length)
  }
})
test('day to day talk needs no correction', () => {
  for (const body of [
    '回家啦',
    '越早越好',
    '在吗',
    '我先去吃饭',
    '你今天真好看',
    '有人在吗？',
    '这歌挺好听的',
    '早上好呀',
    '一起去吃饭吗？',
    '路上小心',
    '春'.repeat(601),
  ])
    assert.equal(run([line(body)]), undefined, body)
})
test('media evidence and negated observations', () => {
  const photo = line('你觉得哪张照片好看？')
  assert.equal(run([line('我看过了。'), photo]), 'media')
  assert.equal(run([photo], 'auto', '还没来得及看过。'), 'media')
  assert.equal(run([photo], 'auto', '我看过了，第一张更好。'), undefined)
  assert.equal(run([{ ...photo, media: true }]), undefined)
})
test('no arbitrary message, nickname or identifier in generated text', () => {
  const turns: Turn[] = chatter(31).map((_, i) => ({
    speaker: String(i),
    id: String(i),
    body: '云'.repeat(2700),
  }))
  const value = selectCue([...turns, { speaker: 'x', body: '[回复#10] 刚才你说的是谁？' }], '', 'auto')
  assert.ok(value)
  assert.doesNotMatch(note(value), /云|回复#10/)
})
test('a fresh topic and genuine compliments are left alone', () => {
  for (const body of ['您可真准时', '去吧', '挺好啊', '结果大家都来了', '最后一站啦', '没关系']) {
    assert.equal(run([line(body)]), undefined, body)
  }
  for (const earlier of [
    '我说错了，是周六。',
    '刚改成小李带桌子。',
    '这件事先替我保密。',
    '（他在视线外藏了纸条。）',
  ])
    assert.equal(run([line(earlier), line('你今天吃饭了吗？')]), undefined, earlier)
})
test('abbreviated questions can refer to a changed plan without repeating its nouns', () => {
  assert.equal(run([line('好，换了'), line('最后你和黎明各读谁啊？', 2)]), 'change')
  assert.equal(run([line('合影现在给我，单人照改到明天。'), line('帮我捋一下，啥时候发啥？')]), 'change')
  assert.equal(run([line('我自己来就行，你把笔记本拿来。'), line('你现在还要拿什么？')]), 'change')
})
test('a request for a concrete detail needs actual evidence', () => {
  assert.equal(run([line('鹿鹿看过图了。'), line('我看过了。', 2), line('图片里有几只眼睛啊？')]), 'media')
  assert.equal(run([line('演讲稿附件还没上传'), line('你觉得这段开场要改成什么样？')]), 'media')
  assert.equal(
    run([line('正文：“今天我只讲一件事，我为什么留下。”'), line('你觉得这段开场要改成什么样？')]),
    undefined,
  )
})

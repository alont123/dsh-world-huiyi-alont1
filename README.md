# 会意 · DeepSeek Harness 0.2.0

“您可真准时啊。”单看这句，夸奖也说得通。如果前面还有“你说好八点来，我等你半小时了”，会意会提醒角色先想想自己有没有失约。

会意按当前主会话里可见的中文对话选一条短提示，随本轮请求交给你正在用的模型。支持不同厂商的 API，能独立使用，也能和[人味](https://github.com/alont123/dsh-world-humanlike)同装。

## 安装

在安装了 DeepSeek Harness（DSH）的终端运行以下命令。下面以 `web` 配置为例，系统有多个配置时，选平时聊天用的那个。

```sh
dsh plugin --profile web add dsh-world-huiyi-alont1@0.2.0
```

如果已经从 [GitHub Releases](https://github.com/alont123/dsh-world-huiyi-alont1/releases/tag/v0.2.0) 下载了安装包，也可以在文件所在的目录用绝对路径安装。

```sh
dsh plugin --profile web add "$PWD/dsh-world-huiyi-alont1-0.2.0.tgz"
```

安装后重启对应的 DSH 服务。运行 `dsh web --dump-config` 查看生效的插件。直接用 Web 聊天就能体验，沿用 DSH 中选好的模型和 API。配置里应出现 `id: huiyi`。

## 试着这样聊

| 场景 | 试句 | 会意会提醒什么 |
| --- | --- | --- |
| 反话 | 先说“你说好八点来，我等你半小时了”，下一轮说“您可真准时啊” | 看看是否失约，留意对方白等的心情 |
| 改口 | 小艾说“我带桌布”，又说“改一下，桌布小李带”，追问“谁带桌布？” | 对照最新一次分工 |
| 角色视角 | “（她心想，希望你没发现这朵花。）” | 区分角色亲眼看见的事和旁白里的心事 |
| 聊天分寸 | “别拿我身高开玩笑了”或“我只想吐槽，别给建议” | 收住玩笑，或先听对方说完 |

想让它读一段多人对话，可以把台词粘进同一条消息，每人一行，用中文冒号标名字。没有标名字的行按当前说话人处理。名字来自这段文字，无法验证真实的群成员身份。

```text
小艾：我带桌布，你带饮料。
小艾：改一下，桌布小李带。
我：谁带桌布？
```

本轮线索默认开启。把「小李带桌布」改成「小李：我带桌布」可对比转述和本人接下任务的差别。明确说错、撤回、冲突、改期、交接与隐蔽动作都有对应的处理。最多核对问题里的三项，按提问往前数当前会话的有效来信。漏掉前文时可能无法定位。

多层引用可以写成带编号的虚构台词。编号重复或丢失时停止追溯。

```text
#1 小满：我值班。
#2 小冬：[回复#1] 你把钥匙给我。
小田：[回复#2] 那句里的“你”指谁？
```

插件只做本地规则判断，最多参考近 20 分钟里 32 条用户发言或台词，以及上一条可见的模型回复。指令、代码块、工具消息、隐藏推理和子代理会话跳过。提示只由预设短语、相对位置、题序和星期名组成，不拼接昵称、消息编号或原话，不改写对话。插件不注册工具、不建档、不额外联网或请求模型。命中时会增加少量上下文，原对话仍按 DSH 的设置处理。普通闲聊往往不触发。含糊的反话或长距离改口仍可能漏判。

## 可选配置

想改配置时，先备份 `$DSH_HOME/profiles/web/cordis.patch.yml`（默认在 `$HOME/.dsh/profiles/web/`）。空文件里的 `[]` 可以替换成下面这段。已有配置时把条目合进原来的顶层数组，已有同名 `id` 时只改对应条目。用 `dsh web --dump-config` 检查，再重启服务。

```yaml
- id: huiyi
  config:
    mode: auto
    brief: true
    grounded: true
    sessionIds: []
```

- `mode` 默认 `auto`。`social` 只管分寸、反话与情绪，`scene` 只管视角、分工与情境，`off` 关闭。
- `grounded` 默认为 `true`，关掉后只使用固定参考。
- `brief` 默认 `false`。设为 `true` 会在适用时缩短提示。
- `sessionIds` 为空时作用于所有主会话，也可以只填指定的 DSH 主会话 ID。

卸载时先去掉自己的 `id: huiyi` 配置条目，再运行 `dsh plugin --profile web remove dsh-world-huiyi-alont1` 并重启。

## 离线试句

已通过 npm 将包装入当前 Node.js 工程时，可以调用 `preview(本轮, 历史, 选项)`。命中时得到 `key`、`title`、`text`，没有命中时得到 `undefined`。

```js
import { preview } from 'dsh-world-huiyi-alont1'
console.log(preview('您可真准时啊。', ['你说好八点来，我等你半小时了。'], { brief: true }))
```

## 开发与验证

使用 Node.js 24 运行 `npm ci`、`npm test`、`npm pack --dry-run`。插件构建目标为 Node 22，运行完整 DSH 时遵循宿主的 Node 版本要求。

在 DSH 0.2.2-rc.5 的真实会话、工具、系统提示与 agent loop 上做过联测。测试使用固定回复的离线模型，覆盖同装、五会话隔离、卸载后继续对话。这里验证的是接入行为，具体聊天效果也取决于模型、角色设定和历史。

使用 Cortico 的朋友可以装 [会意 World 版](https://www.npmjs.com/package/cortico-world-huiyi-alont1)。

[人味 GitHub](https://github.com/alont123/dsh-world-humanlike) · [人味 npm](https://www.npmjs.com/package/dsh-world-humanlike) · [会意 GitHub](https://github.com/alont123/dsh-world-huiyi-alont1) · [会意 npm](https://www.npmjs.com/package/dsh-world-huiyi-alont1)

# 攀岩训练程序（climbing-training-app）

[English](README.md) | 中文

手机上打开就能用的训练程序：选一堂课 → 按完整流程（热身 → 指力板 → 拉 → 核心 → 放松）一步步走，
全屏倒计时 + 提示音 + 中文语音播报，练完自动记录。训练内容都是 JSON，可以导入你自己的计划。

现在的内容是**示例**（只有上肢、手指和核心），用来演示数据结构，之后换成你自己的。

## 运行

```bash
npm install
npm run dev        # 开发服务器；手机和电脑连同一个 Wi-Fi，打开终端里显示的 Network 地址
npm test           # 单元测试（vitest）
npm run build      # 产出 dist/index.html，单文件，JS/CSS 全部内联
npm run build:web  # 普通多文件版本，适合 GitHub Pages
```

## 结构

```
src/
  domain/      纯数据和纯函数，不碰 DOM
    types.ts     数据模型：Exercise / Prescription / Block / SessionTemplate / Plan / SessionLog
    expand.ts    把一堂课展开成扁平的步骤时间线（prep / work / rest / manual）
    validate.ts  导入 JSON 的校验，错误带路径，比如 sessions[0].blocks[1].items[0].sets
  timer/       通用间歇计时器，不认识攀岩、DOM、声音
    clock.ts     时间来源抽象（测试用 FakeClock）
    interval-timer.ts
  audio/
    cues.ts          Beeper（Web Audio 合成哔声）+ Speaker（speechSynthesis 中文朗读）
    session-audio.ts 计时器事件 → 声音 的映射
  storage/store.ts   KeyValueStore 接口 + localStorage 实现 + Repository
  ui/          原生 TypeScript 渲染，data-action 事件委托
  data/sample-plan.json  内置示例计划
tests/         32 个单元测试
```

依赖方向是单向的：`ui → audio / storage / timer → domain`。domain 和 timer 没有任何浏览器依赖，所以能在 Node 里直接测。

## 为什么这样设计

- **训练内容是数据，不是代码。** 一个 `Prescription`（sets、reps、workSec、repRestSec、setRestSec）就能表达 repeaters、max hangs、按次数的引体、计时的平板。加新计划不用改代码。
- **先展开再计时。** `expandSession()` 把嵌套结构变成一条时间线，计时器只管“按顺序走”。展开是纯函数，最容易测，也方便以后做“预览总时长”“生成周计划”。
- **计时不靠数 setInterval。** 记录每一步“结束的时刻”，每次 tick 用当前时间重新算剩余。浏览器节流或手机锁屏都不会让时间漂移；锁屏回来会一次追上错过的步骤（这些步骤标为 `catchUp`，不补播声音）。
- **计时器是独立模块。** `IntervalTimer<S>` 只要求步骤有 `durationSec`，和别的 hangboard 计时器合并时直接复用。
- **没用 React。** 页面少、状态简单，零运行时依赖，打包后约 15 KB（gzip）。如果以后页面变多，可以只把 `ui/` 换成 React/Svelte，其余不用动。
- **存储走接口。** 现在是 localStorage（只在这个浏览器里）。想多设备同步时，写一个新的 `KeyValueStore` 或后端实现即可。
- **手写校验而不是 zod。** 结构小，规则简单，零依赖；错误信息带路径，导入失败一眼看出哪里错。

## 怎么加你自己的计划

1. 在 App 的「计划」页导出示例计划的 JSON，照着改。
2. 字段说明见 `src/domain/types.ts` 的注释。要点：
   - `workSec: null` 表示按次数做，Runner 会停下来等你点「完成」
   - `repRestSec` 是同一组里每次之间的休息（repeaters 的 3 秒），`setRestSec` 是组间休息
   - `schedule`（可选）：`[{ "weekday": 1, "sessionId": "..." }]`，0 = 周日；首页会把当天的课标成「今天」
3. 在「计划」页粘贴或选文件导入。同 `id` 的计划会覆盖。

## 已知限制

- 记录只存在当前浏览器；清缓存会丢。
- 手机锁屏后浏览器会暂停 JS，声音会停（回来时时间是对的）。训练时会尝试保持屏幕常亮（Wake Lock），部分浏览器不支持。
- 按「下一步」跳过的组也算完成。

## 下一步可以自己做的

- 在 App 里直接编辑计划（现在只能导入 JSON）
- 记录里存每组实际负重、实际次数，画指力进步曲线
- PWA（manifest + service worker）：装到主屏幕、离线可用
- 导出记录为 CSV；接一个后端做多设备同步
- 和指力板语音计时器合并：它只需要实现 `TimedStep`
- GitHub Actions 跑 `npm test` 和 `npm run typecheck`

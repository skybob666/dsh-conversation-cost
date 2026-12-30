# 对话费用 · Conversation cost

在输入框下方统计行的**最右侧**（上下文占用百分比之后）加一个费用读数，例如 `≈ ¥0.938`。它是当前对话从第一条消息到现在的**估算花费**，随对话进行实时更新。点击读数可打开明细面板：输入（缓存未命中）、输入（缓存命中）、缓存写入、输出各自 token 数与金额，以及请求次数、模型和计价说明。

> 这是按公开列表价计算的**估算值**，不是官方账单。实际扣费以 DeepSeek 账单为准。

![状态行最右侧的对话费用读数](docs/cost-bar.png)

![点击后的费用明细](docs/cost-detail.png)

## 安装

要求 DeepSeek Harness `^0.4.0-rc.1`。

1. 下载或克隆本仓库。
2. 在 DSH 的 Plugins 页通过本地插件入口选择本目录，并启用「对话费用」。
3. 若当前会话已打开，生效后统计行会即时出现读数；没有出现时刷新一次页面。

安装后无需任何配置：内置价目表覆盖 `deepseek-account` / `deepseek-official` 的 `deepseek-flash` 与 `deepseek-v4-pro`。

## 计价口径

- 只统计当前会话的模型调用用量，与内置 `tokenUsage`（“126K tok · 缓存命中 77%”）使用同一套语义：`assistant/message` 与 `assistant/attempt` 上报的用量；同一步内后续样本替换前一样本，`llm/retry-started` 之后的尝试另行累加。
- 费用按**每次请求实际使用的 provider/model** 计价；对话中途切换模型时，各模型分别累计。
- 时段按每次请求尝试开始时的北京时间判断：首次尝试取该步的 `step/start`，重试取 `llm/retry-started` 的时间。周一至周五（不含法定节假日）09:00–12:00、14:00–18:00 为高峰；其余为闲时。闲时价为高峰价的一半。
- 不包含：会话标题生成、子代理（各自为独立会话）、搜索/抓取、文件解析、语音等按次计费项，以及任何非 token 费用。

### 内置单价（人民币 / 百万 tokens）

价格读取于 **2026-12-14**，来源：[DeepSeek 官方「模型 & 价格」](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)。官方调价后需要更新 `cost-model.js` 或使用 `priceOverrides` 覆盖。

| 模型 | 缓存命中 闲时/高峰 | 缓存未命中 闲时/高峰 | 输出 闲时/高峰 |
| --- | --- | --- | --- |
| `deepseek-flash` | 0.02 / 0.04 | 1 / 2 | 4 / 8 |
| `deepseek-v4-pro` | 0.15 / 0.30 | 4.5 / 9 | 13.5 / 27 |

- 适用 provider：`deepseek-account` 与 `deepseek-official`。
- 官方说明旧模型名 `deepseek-v4-flash`、`deepseek-v4-flash-vision-exp` 也按 Flash 价格计费，已一并纳入。
- 缓存写入默认按缓存未命中价计费（官方 Flash/Pro 目前不上报缓存写入）。
- 内置 2026、2027 年国务院节假日安排中的工作日假期（[2026 年通知](https://www.gov.cn/zhengce/content/202511/content_7047090.htm)、[2027 年通知](https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm)）；周末全天空闲。其他年份可用 `holidayDates` 额外补充。

## 配置

插件行 id 是 `dsh-conversation-cost`。默认无需配置；要给它没有内置价格的模型（比如自定义中转 provider）补单价，可在 profile 的 `cordis.patch.yml` 里追加一条针对该行的配置（不要改本插件包内的 `cordis.patch.yml`）：

```yaml
- id: dsh-conversation-cost
  name: dsh-conversation-cost
  config:
    priceOverrides:
      # 完整路由：provider/model；也可以只写 model 作为所有 provider 的默认
      "your-provider/your-model":
        cacheHit: 0.024     # 元 / 百万 tokens
        cacheMiss: 1.2
        output: 4.8
        # cacheWrite 可省略，默认等于 cacheMiss
      "another-provider/some-model":
        peak:
          cacheHit: 0.04
          cacheMiss: 2
          output: 8
        offPeak:
          cacheHit: 0.02
          cacheMiss: 1
          output: 4
    holidayDates:           # 可选：额外的法定节假日（北京时间日期）
      - "2028-01-03"
```

- `priceOverrides` 的键优先匹配 `provider/model`，其次匹配裸 `model`，最后用内置价。
- 上面 `your-provider/your-model` 的数值只是示意；请按你所用 provider 的实际价格填写。
- 高峰/闲时字段（`peak` / `offPeak`）与平铺字段（`cacheHit`、`cacheMiss`、`output`）二选一；平铺表示全天同价。`cacheWrite` 可选。
- 未配置价格的模型不会假装免费：读数显示 `未定价` / `Unpriced`（部分未定价时在金额后加 `+`），明细里会列出未定价用量。
- 修改配置后重新加载插件（Plugins 页禁用再启用，或重启）即可生效；投影会重新折叠整个会话。

## 开发与验证

```sh
npm test                                  # 12 项计价与折叠测试（node:test，无需安装依赖）
node scripts/verify-session-cost.mjs      # 可选：拿本机一份 DSH 会话日志离线对账
```

验证脚本默认读取 `$DSH_HOME/sessions` 下最近修改的会话日志，也可传入会话文件路径、工作区目录或 session id；它会把费用折叠得到的 token 合计与独立实现的 `tokenUsage` 口径逐桶比对。

## 位置与交互

- 注册在 `conversation.composer.dock` 的独立条目 `conversation-cost`（order 2），与内置“轮/步 · tok/s”“tok · 缓存命中”“上下文 %”并列；通过 `order: 1` 排在内置上下文占用读数之后。
- 点击读取值打开明细面板；`Esc`、点击面板外或再次点击读数关闭。读数和面板都带 `aria-label` / `role="dialog"`。
- 面板用宿主主题变量，跟随浅色/深色主题。无用量或插件刚加载尚无投影值时该条目渲染为空，不占位。
- 投影键 `conversationCost` 只在展开的会话读取，`summary: false` 不进入会话列表摘要。若页面在安装前已打开，可能需要刷新页面才出现。

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.js` | Host 插件：注册 `conversationCost` 会话投影（stateVersion 2） |
| `cost-model.js` | 纯函数：价目表、北京时间高峰判断、用量折叠、视图与校验 |
| `client.js` | 浏览器端：`conversation.composer.dock` 读数与明细面板、双语字典 |
| `cordis.patch.yml` | 默认插入一行插件条目 |
| `icon.svg`、`locale/*.json` | 插件管理器的图标与中英文标题/说明 |
| `tests/`、`scripts/` | `node:test` 测试与本机会话日志对账脚本 |
| `docs/`、`LICENSE`、`.gitignore` | README 截图、MIT 许可证与忽略规则 |

## 已知限制

- 不是官方账单；尝试开始时间刚好卡在时段边界（`llm/retry-started` 记录在重试真正发出之前）、官方改价或缓存计费规则变化时都可能产生偏差。
- 视觉顺序通过 CSS `order` 排在宿主上下文占用读数之后；宿主没有为上下文读数提供独立 slot，因此 Tab 顺序仍先到费用读数、再到上下文占用读数。费用读数与明细面板通过 `aria-controls` 关联，打开时焦点移入面板，`Esc` 后回到读数。
- 节假日内置只覆盖 2026–2027；其他年份的法定节假日按工作日高峰处理，除非在 `holidayDates` 中补充。
- 多模型明细按模型名称分行显示，可能换行；金额四舍五入到便于阅读的位数，明细各分项之和与总金额可能有极小显示误差。
- 不统计其他会话（包括子代理）或非 token 计费项目。
- 定价为人民币（CNY），不支持其他币种。
- 仅添加读数与明细弹层，不提供全量用量仪表盘；需要预算、余额、配额或图表时，可搭配下面更完整的同类项目。

## 同类项目

调研于 2026-12-15，DeepSeek Harness 社区已有一些用量/费用插件：

- [leecisen/dsh-token-bill](https://github.com/leecisen/dsh-token-bill) — 估算每个对话的费用并在侧边栏显示
- [Han-1413141/dsh-cost-meter](https://github.com/Han-1413141/dsh-cost-meter) — 会话/模型成本、预算、供应商余额、套餐配额等完整功能
- [kenz1117/dsh-ui-usage-billing](https://github.com/kenz1117/dsh-ui-usage-billing) — 侧边栏成本指标与用量账单面板
- [littlefish04/dsh-turn-price](https://github.com/littlefish04/dsh-turn-price) — 每轮回复下方显示该轮花费及明细
- [raphael-y7/dsh-desktop-statusbar](https://github.com/raphael-y7/dsh-desktop-statusbar) — 可配置的桌面统计行，包含费用估算

本插件有意保持最小：**只在现有统计行最右侧加一个读数，点开才显示明细**；不替换原统计行、不新增页面、零构建、无第三方依赖。需要更完整的仪表盘或预算管理时，优先考虑上面的项目。

## 更新记录

- **1.0.1** — 适配 DeepSeek Harness `0.4.0-rc.1`：把 `engines.dsh` 从 `^0.3.0-rc.2` 更新为 `^0.4.0-rc.1`。已核对 0.3.0-rc.2 → 0.4.0-rc.1 升级说明，本插件使用的 `sessionProjections`、`conversation.composer.dock` 和 `useProjection` 接口未变。

卸载/停用：Plugins 页停用「对话费用」或卸载 `dsh-conversation-cost`，会话投影、槽位条目、字典与样式会一起移除。

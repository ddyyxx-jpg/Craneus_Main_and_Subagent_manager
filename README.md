# dsh-api-hub — API 中枢

给 DSH Harness 增加一个左侧栏入口「API 中枢」：集中管理所有已接入的 API 服务商、
Token 套餐额度与使用优先级。既能在网页里手动管理，也能让 AI 通过工具自动管理
（查询、导入、排序、记录用量、重置额度、切换默认模型）。

- 左侧栏图标 + 中央面板（Slot：`sidebar.panellist` / `main`）
- 宿主服务 `apiHub`：状态持久化、RPC（手写 typert 描述，无生成器）
- 14 个 AI 工具：`api_hub_overview`、`api_hub_provider_upsert`、
  `api_hub_provider_remove`、`api_hub_priority_set`、`api_hub_profile_upsert`、
  `api_hub_profile_remove`、`api_hub_list_models`、`api_hub_plan_upsert`、
  `api_hub_plan_remove`、`api_hub_usage_record`、`api_hub_usage_reset`、
  `api_hub_policy_set`、`api_hub_import_detected`、`api_hub_select_default`
- 模型套餐：每个套餐定义主模型链与子 agent 模型链（均支持顺序降级），
  注册为虚拟 LLM 路由 `apihub`，可直接在对话的模型选择器中选用
- 自动检测：读取正在运行的 LLM 运行时（`llm.listProviders()` /
  `llm.listConfigurableProviders()`）与默认模型（`agentDefaultModel`），一键导入为服务商

## 数据与界面

状态文件：`$DSH_HOME/api-hub/state.json`（默认 `~/.dsh/api-hub/state.json`），
原子写入（临时文件 + rename）。结构：

```json
{
  "providers": [{ "id", "name", "type", "baseURL", "credentialRef", "models",
                  "enabled", "priority", "notes", "detectedFrom", "createdAt", "updatedAt" }],
  "plans":     [{ "id", "name", "providerId", "quota", "used", "unit",
                  "resetPeriod", "resetAt", "priority", "enabled", "notes", "updatedAt" }],
  "usage":     [{ "id", "at", "providerId", "planId", "model",
                  "inputTokens", "outputTokens", "cost", "note" }],
  "settings":  { "policy": "priority-first|cheapest|fastest", "note": "" }
}
```

- `quota = 0` 表示不限量；套餐按 `unit`（tokens / usd / requests）累计。
- 用量历史最多保留 300 条；`api_hub_usage_reset` 只清计数、保留历史。
- 面板每 4 秒拉取一次快照；所有修改都通过宿主 RPC 落到状态文件。
- 面板内容：当前推荐（含设默认模型）、Harness 检测到的接入（单个/全部导入）、
  服务商表（优先级上下移、编辑、启用、设默认、删除）、预警、Token 套餐
  （进度条、记录用量、重置、编辑、删除）、最近用量、策略说明、状态文件路径。

## 策略语义

`settings.policy` 告诉 AI 如何选服务商，并随 `api_hub_overview` 一起返回
`guidance`：

- `priority-first`（默认）：按 priority 升序；跳过停用服务商与余量为 0 的套餐，
  在单个服务商内部选 priority 最小的有余量套餐。
- `cheapest` / `fastest`：同上顺序，但以成本 / 速度备注为准。
- `settings.note` 是自由文本，AI 会优先遵守。

## 安装

本插件是普通 DSH bundle（无第三方依赖，`@deepseek-ai/*` 由 dsh 安装目录解析）：

```bash
plugin_manager action=install_bundle target="/home/ddyyxx/文档/deepseek-harness/default-workspace/dsh-api-hub"
```

`cordis.patch.yml` 插入一行 `api-hub`，`package.json` 的 `dsh.bundle.patch` /
`dsh.client` 负责宿主与客户端两半。发布时也可以 `pnpm pack` 后用生成的
`.tgz` 作为 target 安装。

### 本机当前的特殊安装方式（重要）

正在运行的 3080 进程在插件早期调试阶段缓存过一个**失败**的 ESM 模块
（旧的工作区路径），而 HMR 只会驱逐 profile 目录内的失败模块，所以此后
无论重装/换版本/改行名，live 进程都会重放旧错误。绕开办法是给插件换一个
模块标识（别名），让进程从未见过该 URL：

- `/home/ddyyxx/.dsh/profiles/web/bundles/dsh-api-hub` —— 规范源码副本
- `/home/ddyyxx/.dsh/profiles/web/bundles/dsh-api-hub-live` —— 别名包
  （package.json 的 name、client.js 的 `id`/`PKG`、index.js 的 `PKG`、
  cordis.patch.yml 的 row id/name 全部改写为 `dsh-api-hub-live`）

```bash
bash scripts/sync-live.sh     # 源码 → 两个 profile 目录副本
# 然后 plugin_manager 对 dsh-api-hub-live 执行一次 disable + enable 触发热重载
```

确认 `~/.dsh/web-server.log` 不再出现 `failed to import` 后，页面左侧栏即出现
「API 中枢」。重启 DSH 后也可以直接安装规范包（别名仅为绕过当前进程缓存）。

## 接入自定义 API 服务商（两条线，缺一不可）

API Hub 面板里的「服务商」是**管理台账**；真正让 Harness 的模型选择器/新会话
能用上某个第三方 API，还必须在 profile patch 里给 `llm-pi-ai` 注册 route
（官方「设置 → 模型 → 添加自定义服务商」做的就是这件事）。只填面板不会注册
route，模型选择里依旧选不到。

以超算互联网（OpenAI 兼容 + 一次性 Token Plan）为例，`cordis.patch.yml` 需要：

```yaml
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      scnet:                                  # route id，小写短横线
        displayName: 超算互联网
        api: openai-completions               # 协议：openai-completions / openai-responses / anthropic-messages
        baseURL: https://api.scnet.cn/api/llm/v1
        apiKeyEnv: SCNET_API_KEY              # credentials 文件里的引用名，不要写明文
        models:
          - id: DeepSeek-V4.1-Flash-1017-Event  # 超算 Token Plan 只认带 -Event 的模型 id
            name: DeepSeek V4.1 Flash (超算互联网 Token Plan)
            contextWindow: 131072
            maxTokens: 8192
```

密钥放 `~/.dsh/.credentials.yaml`：

```yaml
version: 1
refs:
  SCNET_API_KEY: "sk-..."    # 文件权限保持 600
records: {}
```

要点：

- 自定义 route 必须声明 `api` 与 `baseURL`；改完 patch 需要重载一次
  （面板里对 bundle 做一次 disable/enable，或重启 dsh），`llm-pi-ai` 会重新
  注册 route 并出现在模型选择器里。
- 手写 profile 的模型**没有推理能力**：`agent-default-model` 不要再带
  `reasoningEffort: high`，否则新会话直接报
  `UNSUPPORTED_REASONING_EFFORT`。API 中枢的「设为默认模型」已做兼容处理
  （0.1.6 起会自动去掉目标模型不支持的推理档位）。
- **回复被截断（末尾突然中断）通常是 `maxTokens` 太小**：route 里给模型写的
  `maxTokens` 就是每次请求的输出上限（`max_tokens` 字段），推理内容也计入这个
  预算。默认 32768；旧配置写成 8192 时，长回复会在 8192 token 处被硬切，界面
  表现为「说到一半没了」。实测超算 `DeepSeek-V4.1-Flash-1017-Event` 单次可输出
  约 60K token（`max_tokens: 65536` 时自然结束于 59621 tokens），所以 32768 是
  安全值，想更长可调到 65536。
- 第三方 token plan 常限制模型 id 后缀（如超算只认 `-Event`），以
  `GET {baseURL}/models` 的实际返回为准。

## 手工测试路径

1. 打开 `http://127.0.0.1:3080`，点击左侧栏「API 中枢」。
2. 在「本 Harness 检测到的接入」里点「全部导入」。
3. 在服务商表里用 ↑ / ↓ 调整优先级，或让 AI 调 `api_hub_priority_set`。
4. 「添加套餐」绑定到某个服务商，填 quota / unit / 重置周期。
5. 记录一次用量（或 `api_hub_usage_record`），观察进度条与「最近用量」。
6. 「设置默认模型」会调用 `agentDefaultModel.saveSelection`。

## 文件

| 文件 | 作用 |
| --- | --- |
| `index.js` | 宿主插件：`Store`、`apiHub` 服务 + 手写 typert manifest、14 个工具 |
| `client.js` | Web 客户端：侧栏入口、面板、RPC 调用、zh/en 字典 |
| `profiles.js` | 模型套餐：规范化、链路解析与 `ProfileRouterAdapter` 失败切换路由 |
| `cordis.patch.yml` | bundle 插入行（`api-hub`） |
| `locale/en.json` `locale/zh.json` | 插件卡片标题/描述 |
| `icon.svg` | 侧栏/插件卡片图标 |
| `scripts/sync-live.sh` | 本机别名安装的同步脚本 |

版本：0.2.5

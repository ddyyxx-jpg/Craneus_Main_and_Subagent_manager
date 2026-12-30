# dsh-api-hub — API 中枢

在 DeepSeek Harness（DSH）里给主 Agent 和子 Agent 分别选模型、设置备用顺序。左侧栏的「API 中枢」可集中管理已接入的 API 服务商、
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

## 使用边界

- 插件在自己的 DSH 环境中运行。模型请求使用你配置的服务商，无需公共中转服务器。跨服务商降级时，备用服务商也会收到请求内容，请只选择可信的服务商。
- 用量由面板或 AI 工具记账，可能与服务商账单有差异。没有可推荐的套餐时不再推荐已耗尽的服务商。记账不会拦截模型请求，费用上限请在服务商侧设置。
- 凭据交给 DSH 管理。credentialRef 只填凭据名称，避免把密钥写进备注、日志或截图。
- 停用模型套餐后，已有会话再次请求该套餐会失败，请切换到启用的套餐。已输出正文、推理或工具调用后发生错误时，不自动重发。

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

本地构建和市场索引可能处于不同版本。要验证当前源码，请使用下方本地打包方式。市场安装以索引中的版本和固定提交为准。

本插件是标准 DSH 组合包（无第三方依赖，`@deepseek-ai/*` 由 DSH 安装目录解析）。仓库自带
标准格式 1 的插件索引 `market/index.json`，可直接作为自定义索引源安装：

1. 打开 DSH Web 的「插件」→「实验性插件」，启用「自定义插件索引」。
2. 进入「发现」→「添加索引源」，填写：

   ```text
   https://raw.githubusercontent.com/ddyyxx-jpg/Craneus_Main_and_Subagent_manager/main/market/index.json
   ```

3. 找到「API 中枢」，确认来源为 Git 仓库后点击安装。

也可以从命令行安装固定提交（提交号可从 `market/index.json` 的 `source.commit` 获取）：

```bash
dsh plugin --profile web add -w "github:ddyyxx-jpg/Craneus_Main_and_Subagent_manager#<commit>"
```

或者先用 `npm pack` 打包再安装本地 tarball：

```bash
npm pack
dsh plugin --profile web add -w ./dsh-api-hub-0.2.7.tgz
```

`package.json` 使用标准 DSH 包字段：`dsh.manifestVersion: 1`、`engines.dsh`
（需要 DSH `^0.2.2-rc.5`）、`dsh.bundle.patch`、`dsh.client`、顶层 `icon`，并导出
`./cordis.patch.yml`、`./locale/*.json`、`./icon` 与 `./package.json`。
`cordis.patch.yml` 插入一行 `api-hub`，由宿主与 Web 客户端两半共同加载。

### 本地开发（可选）

调试本机实时运行时，可以用 `scripts/sync-live.sh` 把源码同步到 profile 的
`bundles/` 目录（含绕过旧进程 ESM 缓存的 `dsh-api-hub-live` 别名副本）：

```bash
bash scripts/sync-live.sh
```

随后在插件管理中对相应 bundle 执行一次 disable + enable，或重启 DSH。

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

## 开发检查

使用 Node.js 24.18 或更高版本运行 npm run check，检查语法、离线路由与记账测试和打包清单。测试使用模拟服务，不会调用付费模型。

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

## Contributors

- [Craneus](https://github.com/ddyyxx-jpg) · 插件开发与维护

版本：0.2.7

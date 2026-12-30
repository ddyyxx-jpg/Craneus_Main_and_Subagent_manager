/**
 * API Hub — Web client half. Registers the left-sidebar entry and the central
 * page, mounts a tiny hand-written Typert contribution so the page can talk to
 * the Host `apiHub` service, and renders the provider/plan/priority manager.
 */

window.__ModuleLoader__.load({
  id: 'dsh-api-hub',
  factory: (require) => {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useState } = React
    const h = React.createElement

    const NS = 'dsh-api-hub'
    const PANEL_ID = 'api-hub'
    const PKG = 'dsh-api-hub'
    const RPC_NAMESPACE = 'apiHub'
    const REFRESH_MS = 4000

    const zh = {
      meta: { title: 'API 中枢', description: '集中管理所有已接入的 API 与 Token 套餐：优先级排序、剩余额度与 AI 可执行的选用规则。' },
      panel: 'API 中枢',
      title: 'API 中枢',
      subtitle: '已接入的 API、Token 套餐、使用优先级与用量——你可以手动管理，也可以交给 AI 管理。',
      refresh: '刷新',
      saving: '保存中…',
      cancel: '取消',
      save: '保存',
      delete: '删除',
      edit: '编辑',
      add: '添加',
      confirmDelete: '确定永久删除？',
      stateFile: '状态文件',
      updatedAt: '更新于',
      detected: '本 Harness 检测到的接入',
      detectedHint: '当前 LLM 运行时已注册的服务商。导入后可为其设置优先级和额度计划。',
      currentDefault: '当前默认模型',
      importDetected: '导入',
      importAll: '全部导入',
      noDetected: '暂未检测到 LLM 服务商。',
      providers: 'API 服务商',
      addProvider: '添加服务商',
      noProviders: '还没有服务商。可以添加一个，或导入上方检测到的接入。',
      priority: '优先级',
      name: '名称',
      type: '类型',
      baseURL: 'Base URL',
      credentialRef: '凭证引用',
      models: '模型',
      notes: '备注',
      enabled: '启用',
      disabled: '已停用',
      moveUp: '上移',
      moveDown: '下移',
      plans: 'Token 套餐',
      addPlan: '添加套餐',
      noPlans: '还没有套餐。',
      provider: '服务商',
      quota: '总额度',
      used: '已用',
      remaining: '剩余',
      unlimited: '不限',
      unit: '单位',
      unitTokens: 'tokens',
      unitUsd: '美元',
      unitRequests: '次数',
      resetPeriod: '重置周期',
      periodNone: '不重置',
      periodDaily: '每天',
      periodWeekly: '每周',
      periodMonthly: '每月',
      resetUsage: '重置用量',
      recordUsage: '记录用量',
      usage: '最近用量',
      noUsage: '还没有用量记录。',
      exhausted: '已用尽',
      nearLimit: '接近上限',
      recommendation: '当前推荐',
      policy: '选用策略',
      policyPriority: '优先级优先',
      policyCheapest: '最便宜优先',
      policyFastest: '最快优先',
      policyNote: '给 AI 的策略说明',
      policyNoteHint: 'AI 在选择服务商/套餐时会读取这段自由文本规则。',
      recordUsageTitle: '记录 Token 用量',
      inputTokens: '输入 tokens',
      outputTokens: '输出 tokens',
      cost: '费用',
      model: '模型',
      plan: '套餐',
      autoPlan: '自动（第一个可用）',
      recordWithoutPlan: '仅记录用量（没有可用套餐）',
      setDefault: '设为默认模型',
      selectDefaultTitle: '设置默认模型',
      reason: '原因',
      reasonNoPlan: '优先级最高且已启用的服务商（尚未建立额度计划）',
      reasonPlanRemaining: '优先级最高的服务商，其生效计划仍有余量',
      reasonUnlimitedPlan: '优先级最高的可用服务商，其生效计划不限量',
      noEnabledProviders: '没有已启用的服务商。',
      noAvailablePlans: '已启用服务商的额度计划均已用尽或停用。',
      warnPlanExhausted: '额度已用尽',
      warnPlanNearLimit: '额度接近用尽',
      warnProviderWithoutPlan: '尚未建立额度计划',
      providerName: '服务商名称',
      planName: '套餐名称',
      typeLlm: 'LLM 路由',
      typeCustom: '自定义 API',
      priorityFirst: '按优先级排序',
      noData: '暂无数据。',
      tokensLabel: 'tokens',
      costLabel: '美元',
      requestsLabel: '次',
      profiles: '模型套餐',
      profileHint:
        '每个套餐定义主模型链与子 agent 模型链，并按顺序自动降级。保存后可在任意对话的模型选择器里直接选用（分组「API 中枢 · 套餐」）。',
      addProfile: '新建套餐',
      noProfiles: '还没有套餐。新建后即可在模型选择器里直接选用。',
      profileEditorTitle: '模型套餐',
      profileName: '套餐名称',
      profileDescription: '说明',
      mainChain: '主模型（按顺序降级）',
      subChain: '子 agent 模型（按顺序降级）',
      fallbacksHint: '降级顺序：从上到下依次尝试，某个模型失败时自动切到下一个。',
      reuseMainChain: '子 agent 复用主模型链',
      subagentBias: '子 agent 倾向',
      biasOff: '不提示',
      biasNormal: '默认',
      biasHigh: '强烈建议委派',
      addFallback: '添加降级模型',
      modelId: '模型 id',
      reasoningEffort: '推理强度',
    }

    const en = {
      meta: { title: 'API Hub', description: 'One place for every connected API provider and token plan: priorities, remaining quota, and AI-managed selection rules.' },
      panel: 'API Hub',
      title: 'API Hub',
      subtitle: 'Connected providers, token plans, priorities and usage — managed by you or by the AI.',
      refresh: 'Refresh',
      saving: 'Saving…',
      cancel: 'Cancel',
      save: 'Save',
      delete: 'Delete',
      edit: 'Edit',
      add: 'Add',
      confirmDelete: 'Delete permanently?',
      stateFile: 'State file',
      updatedAt: 'Updated',
      detected: 'Detected in this Harness',
      detectedHint: 'Providers registered by the running LLM runtime. Import one to manage its priority and plans.',
      currentDefault: 'Current default',
      importDetected: 'Import',
      importAll: 'Import all',
      noDetected: 'No LLM provider detected yet.',
      providers: 'Providers',
      addProvider: 'Add provider',
      noProviders: 'No provider registered. Add one, or import detected providers above.',
      priority: 'Priority',
      name: 'Name',
      type: 'Type',
      baseURL: 'Base URL',
      credentialRef: 'Credential ref',
      models: 'Models',
      notes: 'Notes',
      enabled: 'Enabled',
      disabled: 'Disabled',
      moveUp: 'Move up',
      moveDown: 'Move down',
      plans: 'Token plans',
      addPlan: 'Add plan',
      noPlans: 'No token plan yet.',
      provider: 'Provider',
      quota: 'Quota',
      used: 'Used',
      remaining: 'Remaining',
      unlimited: 'Unlimited',
      unit: 'Unit',
      unitTokens: 'tokens',
      unitUsd: 'USD',
      unitRequests: 'requests',
      resetPeriod: 'Reset period',
      periodNone: 'Never',
      periodDaily: 'Daily',
      periodWeekly: 'Weekly',
      periodMonthly: 'Monthly',
      resetUsage: 'Reset usage',
      recordUsage: 'Record usage',
      usage: 'Recent usage',
      noUsage: 'No usage recorded yet.',
      exhausted: 'Exhausted',
      nearLimit: 'Near limit',
      recommendation: 'Recommended now',
      policy: 'Selection policy',
      policyPriority: 'Priority first',
      policyCheapest: 'Cheapest first',
      policyFastest: 'Fastest first',
      policyNote: 'Policy notes for the AI',
      policyNoteHint: 'Free-form rule the AI reads when it chooses a provider or plan.',
      recordUsageTitle: 'Record token usage',
      inputTokens: 'Input tokens',
      outputTokens: 'Output tokens',
      cost: 'Cost',
      model: 'Model',
      plan: 'Plan',
      autoPlan: 'Auto (first available)',
      recordWithoutPlan: 'Log usage only (no available plan)',
      setDefault: 'Set as default model',
      selectDefaultTitle: 'Set the default model',
      reason: 'Reason',
      reasonNoPlan: 'highest-priority enabled provider (no quota plan yet)',
      reasonPlanRemaining: 'highest-priority provider with quota left on its active plan',
      reasonUnlimitedPlan: 'highest-priority eligible provider with an active unlimited plan',
      noEnabledProviders: 'No providers are enabled.',
      noAvailablePlans: 'The enabled providers’ quota plans are exhausted or disabled.',
      warnPlanExhausted: 'quota exhausted',
      warnPlanNearLimit: 'quota near the limit',
      warnProviderWithoutPlan: 'no quota plan yet',
      providerName: 'Provider name',
      planName: 'Plan name',
      typeLlm: 'LLM route',
      typeCustom: 'Custom API',
      priorityFirst: 'Ordered by priority',
      noData: 'Nothing here yet.',
      tokensLabel: 'tokens',
      costLabel: 'USD',
      requestsLabel: 'req',
      profiles: 'Model profiles',
      profileHint:
        'Each profile defines a main model chain and a subagent model chain with automatic failover. Saved profiles appear directly in every conversation’s model picker under “API 中枢 · 套餐”.',
      addProfile: 'New profile',
      noProfiles: 'No profiles yet. Create one and pick it from the model picker.',
      profileEditorTitle: 'Model profile',
      profileName: 'Profile name',
      profileDescription: 'Description',
      mainChain: 'Main model (ordered failover)',
      subChain: 'Subagent model (ordered failover)',
      fallbacksHint: 'Failover order: tried top to bottom, each one takes over when the previous fails.',
      reuseMainChain: 'Subagents reuse the main chain',
      subagentBias: 'Subagent nudge',
      biasOff: 'No nudge',
      biasNormal: 'Default',
      biasHigh: 'Strongly delegate',
      addFallback: 'Add fallback model',
      modelId: 'model id',
      reasoningEffort: 'reasoning effort',
    }

    /* ------------------------------------------------------------------ *
     * Remote contribution: one namespace (`apiHub`) with eleven methods.
     * ------------------------------------------------------------------ */

    const METHODS = [
      'snapshot',
      'providerSave',
      'providerRemove',
      'planSave',
      'planRemove',
      'prioritySet',
      'usageRecord',
      'usageReset',
      'policySet',
      'importDetected',
      'selectDefault',
      'profileSave',
      'profileRemove',
    ]

    const descriptors = METHODS.map((method) => ({
      id: `${RPC_NAMESPACE}/${method}`,
      service: RPC_NAMESPACE,
      namespace: RPC_NAMESPACE,
      method,
      invocation: { kind: 'direct' },
      parameters:
        method === 'snapshot' || method === 'importDetected'
          ? []
          : [
              {
                name: 'payload',
                wire: 'payload',
                source: 'json',
                codec: { mode: 'strict', typeSymbol: 'json', create: () => ({ parse: (value) => value }) },
              },
            ],
      result: { mode: 'strict', typeSymbol: 'json', create: () => ({ parse: (value) => value }) },
    }))

    const contribution = { package: PKG, descriptors }

    const inject = ['slots', 'locale', 'remote']

    /* ------------------------------------------------------------------ *
     * Presentation helpers
     * ------------------------------------------------------------------ */

    const pageStyle = {
      height: '100%',
      overflowY: 'auto',
      padding: '24px 28px 72px',
      color: 'inherit',
      font: 'inherit',
      lineHeight: 1.5,
      boxSizing: 'border-box',
    }

    const wrapStyle = { maxWidth: 1000, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }

    const cardStyle = {
      border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
      borderRadius: 12,
      padding: '16px 18px',
      background: 'color-mix(in srgb, currentColor 3%, transparent)',
    }

    const rowStyle = { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }

    const titleRowStyle = { ...rowStyle, justifyContent: 'space-between', alignItems: 'flex-start' }

    const sectionTitleStyle = { fontSize: 15, fontWeight: 600, margin: 0 }

    const mutedStyle = { opacity: 0.66, fontSize: 12.5 }

    const buttonStyle = {
      font: 'inherit',
      fontSize: 12.5,
      padding: '5px 10px',
      borderRadius: 8,
      border: '1px solid color-mix(in srgb, currentColor 24%, transparent)',
      background: 'transparent',
      color: 'inherit',
      cursor: 'pointer',
    }

    const WARNING_KEYS = {
      plan_exhausted: 'warnPlanExhausted',
      plan_near_limit: 'warnPlanNearLimit',
      provider_without_plan: 'warnProviderWithoutPlan',
    }

    function warningText(t, warning) {
      const match = /^([a-z_]+):\s*(.*)$/.exec(String(warning))
      if (match === null) return String(warning)
      const key = WARNING_KEYS[match[1]]
      return key === undefined ? String(warning) : `${t(key)} · ${match[2]}`
    }

    function recommendationReason(t, recommendation) {
      if (recommendation.reasonCode === 'no_plan') return t('reasonNoPlan')
      if (recommendation.reasonCode === 'plan_has_remaining') {
        return t(recommendation.remaining === null ? 'reasonUnlimitedPlan' : 'reasonPlanRemaining')
      }
      return recommendation.reason
    }

    const primaryButtonStyle = {
      ...buttonStyle,
      borderColor: 'transparent',
      background: '#2f6feb',
      color: '#ffffff',
      fontWeight: 600,
    }

    const dangerButtonStyle = {
      ...buttonStyle,
      borderColor: 'color-mix(in srgb, #ff5c5c 55%, transparent)',
      color: '#ff7a7a',
    }

    const inputStyle = {
      font: 'inherit',
      fontSize: 13,
      padding: '6px 9px',
      borderRadius: 8,
      border: '1px solid color-mix(in srgb, currentColor 24%, transparent)',
      background: 'transparent',
      color: 'inherit',
      minWidth: 140,
      boxSizing: 'border-box',
    }

    const chipStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 6,
      fontSize: 12,
      padding: '3px 9px',
      borderRadius: 999,
      border: '1px solid color-mix(in srgb, currentColor 20%, transparent)',
      background: 'color-mix(in srgb, currentColor 5%, transparent)',
    }

    const labelStyle = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, opacity: 0.85 }

    const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: 13 }

    const cellStyle = {
      padding: '9px 10px',
      borderTop: '1px solid color-mix(in srgb, currentColor 12%, transparent)',
      verticalAlign: 'top',
      textAlign: 'left',
    }

    const overlayStyle = {
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      zIndex: 40,
    }

    const modalStyle = {
      width: 'min(560px, 92vw)',
      maxHeight: '86vh',
      overflowY: 'auto',
      borderRadius: 14,
      border: '1px solid color-mix(in srgb, currentColor 22%, transparent)',
      background: 'Canvas',
      color: 'CanvasText',
      padding: 20,
      display: 'flex',
      flexDirection: 'column',
      gap: 12,
      boxShadow: '0 24px 70px rgba(0,0,0,0.35)',
    }

    function SidebarIcon({ size = 18 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('rect', { x: 3.2, y: 3.2, width: 17.6, height: 17.6, rx: 4.5, opacity: 0.55 }),
        h('path', { d: 'M7.5 15.6h4.2' }),
        h('path', { d: 'M7.5 11.9h6.2' }),
        h('path', { d: 'M7.5 8.2h9' }),
        h('path', { d: 'M16.6 14.4v4.4m0-4.4 1.7 1.7M16.6 18.8l-1.7-1.7' }),
      )
    }

    function Field(props) {
      return h('label', { style: labelStyle }, h('span', null, props.label), props.children)
    }

    function TextInput(props) {
      return h('input', { type: 'text', ...props, style: { ...inputStyle, ...(props.style ?? {}) } })
    }

    function NumberInput(props) {
      return h('input', { type: 'number', ...props, style: { ...inputStyle, ...(props.style ?? {}) } })
    }

    function Select(props) {
      return h(
        'select',
        { value: props.value, onChange: props.onChange, style: { ...inputStyle, ...(props.style ?? {}) } },
        (props.options ?? []).map((option) =>
          h('option', { key: option.value, value: option.value }, option.label),
        ),
      )
    }

    function Section(props) {
      return h(
        'section',
        { style: cardStyle },
        h(
          'div',
          { style: { ...titleRowStyle, alignItems: 'center', marginBottom: props.rows === false ? 10 : 12 } },
          h(
            'div',
            { style: rowStyle },
            h('h2', { style: sectionTitleStyle }, props.title),
            props.badge !== undefined ? h('span', { style: chipStyle }, props.badge) : null,
          ),
          props.actions ?? null,
        ),
        props.children,
      )
    }

    function formatNumber(value) {
      if (value === null || value === undefined) return '—'
      if (typeof value !== 'number' || !Number.isFinite(value)) return String(value)
      if (Math.abs(value) >= 10000) return value.toLocaleString()
      return String(Math.round(value * 100) / 100)
    }

    function formatTime(value) {
      if (typeof value !== 'string' || value === '') return '—'
      const time = Date.parse(value)
      if (!Number.isFinite(time)) return value
      return new Date(time).toLocaleString()
    }

    const unitLabel = (t, unit) =>
      unit === 'usd' ? t('unitUsd') : unit === 'requests' ? t('unitRequests') : t('unitTokens')

    const periodLabel = (t, period) =>
      period === 'daily'
        ? t('periodDaily')
        : period === 'weekly'
          ? t('periodWeekly')
          : period === 'monthly'
            ? t('periodMonthly')
            : t('periodNone')

    const policyLabel = (t, policy) =>
      policy === 'cheapest' ? t('policyCheapest') : policy === 'fastest' ? t('policyFastest') : t('policyPriority')

    const biasLabel = (t, bias) => (bias === 'high' ? t('biasHigh') : bias === 'off' ? t('biasOff') : t('biasNormal'))

    const typeLabel = (t, type) =>
      type === 'llm' ? t('typeLlm') : type === 'openai-compatible' ? 'OpenAI-compatible' : type === 'anthropic' ? 'Anthropic' : t('typeCustom')

    /* ------------------------------------------------------------------ *
     * Editor modal
     * ------------------------------------------------------------------ */

    function Editor(props) {
      const { editor, snap, t, onClose, onSave, busy } = props
      const [draft, setDraft] = useState(editor.draft ?? {})
      const kind = editor.kind
      const update = (patch) => setDraft((previous) => ({ ...previous, ...patch }))

      const providers = snap?.providers ?? []
      const planOptions = useMemo(() => {
        const providerId = draft.providerId
        const plans = (snap?.plans ?? []).filter((plan) => plan.providerId === providerId)
        const activePlanId = snap?.providers?.find((provider) => provider.id === providerId)?.activePlanId
        return [
          { value: '', label: t(activePlanId == null ? 'recordWithoutPlan' : 'autoPlan') },
          ...plans.map((plan) => ({ value: plan.id, label: `${plan.name} · ${plan.providerId}` })),
        ]
      }, [snap, draft.providerId, t])

      const providerOptions = providers.map((provider) => ({ value: provider.id, label: `${provider.name} (${provider.id})` }))

      let title = editor.title
      let body = null

      if (kind === 'provider') {
        body = [
          h(Field, { key: 'name', label: t('providerName') }, TextInput({ value: draft.name ?? '', onChange: (event) => update({ name: event.target.value }) })),
          h(
            Field,
            { key: 'type', label: t('type') },
            Select({
              value: draft.type ?? 'custom',
              onChange: (event) => update({ type: event.target.value }),
              options: [
                { value: 'llm', label: t('typeLlm') },
                { value: 'openai-compatible', label: 'OpenAI-compatible' },
                { value: 'anthropic', label: 'Anthropic' },
                { value: 'custom', label: t('typeCustom') },
              ],
            }),
          ),
          h(Field, { key: 'base', label: t('baseURL') }, TextInput({ value: draft.baseURL ?? '', onChange: (event) => update({ baseURL: event.target.value }) })),
          h(Field, { key: 'cred', label: t('credentialRef') }, TextInput({ value: draft.credentialRef ?? '', onChange: (event) => update({ credentialRef: event.target.value }) })),
          h(Field, { key: 'models', label: t('models') }, TextInput({ value: draft.models ?? '', onChange: (event) => update({ models: event.target.value }) })),
          h(
            Field,
            { key: 'notes', label: t('notes') },
            h('textarea', {
              value: draft.notes ?? '',
              rows: 3,
              onChange: (event) => update({ notes: event.target.value }),
              style: { ...inputStyle, minHeight: 64, resize: 'vertical' },
            }),
          ),
          h(
            'label',
            { key: 'enabled', style: { ...rowStyle, fontSize: 13 } },
            h('input', { type: 'checkbox', checked: draft.enabled !== false, onChange: (event) => update({ enabled: event.target.checked }) }),
            t('enabled'),
          ),
        ]
      } else if (kind === 'plan') {
        body = [
          h(Field, { key: 'name', label: t('planName') }, TextInput({ value: draft.name ?? '', onChange: (event) => update({ name: event.target.value }) })),
          h(
            Field,
            { key: 'provider', label: t('provider') },
            Select({
              value: draft.providerId ?? '',
              onChange: (event) => update({ providerId: event.target.value }),
              options: [{ value: '', label: '—' }, ...providerOptions],
            }),
          ),
          h(Field, { key: 'quota', label: `${t('quota')} (0 = ${t('unlimited')})` }, NumberInput({ value: draft.quota ?? 0, min: 0, onChange: (event) => update({ quota: Number(event.target.value) }) })),
          h(Field, { key: 'used', label: t('used') }, NumberInput({ value: draft.used ?? 0, min: 0, onChange: (event) => update({ used: Number(event.target.value) }) })),
          h(
            Field,
            { key: 'unit', label: t('unit') },
            Select({
              value: draft.unit ?? 'tokens',
              onChange: (event) => update({ unit: event.target.value }),
              options: [
                { value: 'tokens', label: t('unitTokens') },
                { value: 'usd', label: t('unitUsd') },
                { value: 'requests', label: t('unitRequests') },
              ],
            }),
          ),
          h(
            Field,
            { key: 'period', label: t('resetPeriod') },
            Select({
              value: draft.resetPeriod ?? 'monthly',
              onChange: (event) => update({ resetPeriod: event.target.value }),
              options: [
                { value: 'none', label: t('periodNone') },
                { value: 'daily', label: t('periodDaily') },
                { value: 'weekly', label: t('periodWeekly') },
                { value: 'monthly', label: t('periodMonthly') },
              ],
            }),
          ),
          h(Field, { key: 'notes', label: t('notes') }, TextInput({ value: draft.notes ?? '', onChange: (event) => update({ notes: event.target.value }) })),
          h(
            'label',
            { key: 'enabled', style: { ...rowStyle, fontSize: 13 } },
            h('input', { type: 'checkbox', checked: draft.enabled !== false, onChange: (event) => update({ enabled: event.target.checked }) }),
            t('enabled'),
          ),
        ]
      } else if (kind === 'usage') {
        body = [
          h(
            Field,
            { key: 'provider', label: t('provider') },
            Select({
              value: draft.providerId ?? '',
              onChange: (event) => update({ providerId: event.target.value, planId: '' }),
              options: providerOptions,
            }),
          ),
          h(
            Field,
            { key: 'plan', label: t('plan') },
            Select({ value: draft.planId ?? '', onChange: (event) => update({ planId: event.target.value }), options: planOptions }),
          ),
          h(Field, { key: 'model', label: t('model') }, TextInput({ value: draft.model ?? '', onChange: (event) => update({ model: event.target.value }) })),
          h(Field, { key: 'input', label: t('inputTokens') }, NumberInput({ value: draft.inputTokens ?? 0, min: 0, onChange: (event) => update({ inputTokens: Number(event.target.value) }) })),
          h(Field, { key: 'output', label: t('outputTokens') }, NumberInput({ value: draft.outputTokens ?? 0, min: 0, onChange: (event) => update({ outputTokens: Number(event.target.value) }) })),
          h(Field, { key: 'cost', label: t('cost') }, NumberInput({ value: draft.cost ?? 0, min: 0, step: '0.0001', onChange: (event) => update({ cost: Number(event.target.value) }) })),
        ]
      } else if (kind === 'default') {
        body = [
          h(
            Field,
            { key: 'provider', label: t('provider') },
            Select({ value: draft.provider ?? '', onChange: (event) => update({ provider: event.target.value }), options: providerOptions }),
          ),
          h(Field, { key: 'model', label: t('model') }, TextInput({ value: draft.model ?? '', onChange: (event) => update({ model: event.target.value }) })),
        ]
      }

      return h(
        'div',
        { style: overlayStyle, onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
        h(
          'div',
          { style: modalStyle },
          h('div', { style: titleRowStyle }, h('h3', { style: { ...sectionTitleStyle, fontSize: 16 } }, title), h('button', { style: buttonStyle, onClick: onClose }, t('cancel'))),
          ...body,
          h(
            'div',
            { style: { ...rowStyle, justifyContent: 'flex-end', marginTop: 4 } },
            h('button', { style: buttonStyle, onClick: onClose }, t('cancel')),
            h('button', { style: primaryButtonStyle, disabled: busy, onClick: () => onSave(kind, draft) }, busy ? t('saving') : t('save')),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Model profile editor (套餐)
     * ------------------------------------------------------------------ */

    function FallbackRows(props) {
      const { routes, options, t, onChange } = props
      const rows = routes.map((route, index) =>
        h(
          'div',
          { key: index, style: { ...rowStyle, flexWrap: 'nowrap' } },
          h(Select, {
            value: route.provider,
            options,
            onChange: (event) =>
              onChange(routes.map((entry, position) => (position === index ? { ...entry, provider: event.target.value } : entry))),
          }),
          h(TextInput, {
            value: route.model,
            placeholder: t('modelId'),
            onChange: (event) =>
              onChange(routes.map((entry, position) => (position === index ? { ...entry, model: event.target.value } : entry))),
          }),
          h('button', { style: buttonStyle, onClick: () => onChange(routes.filter((_, position) => position !== index)) }, t('delete')),
        ),
      )
      return h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
        ...rows,
        h(
          'button',
          { style: buttonStyle, onClick: () => onChange([...routes, { provider: options[0]?.value ?? '', model: '' }]) },
          t('addFallback'),
        ),
      )
    }

    function ProfileEditor(props) {
      const { initial, t, snap, busy, onClose, onSave } = props
      const [draft, setDraft] = useState(() => ({
        id: initial?.id,
        name: initial?.name ?? '',
        description: initial?.description ?? '',
        main: initial?.main ?? { provider: '', model: '' },
        mainFallbacks: initial?.mainFallbacks ?? [],
        sub: initial?.sub ?? { provider: '', model: '' },
        subFallbacks: initial?.subFallbacks ?? [],
        reuseMain: initial === undefined || initial.sub === null || initial.sub === undefined,
        subagentBias: initial?.subagentBias ?? 'normal',
        enabled: initial?.enabled !== false,
      }))
      const update = (patch) => setDraft((previous) => ({ ...previous, ...patch }))

      const providerOptions = useMemo(() => {
        const seen = new Map()
        for (const provider of snap?.detected?.providers ?? []) seen.set(provider.id, `${provider.name} (${provider.id})`)
        for (const provider of snap?.providers ?? []) {
          if (!seen.has(provider.id)) seen.set(provider.id, `${provider.name} (${provider.id})`)
        }
        const options = [...seen.entries()].map(([value, label]) => ({ value, label }))
        return options.length === 0 ? [{ value: '', label: '—' }] : options
      }, [snap])

      const biasOptions = [
        { value: 'off', label: t('biasOff') },
        { value: 'normal', label: t('biasNormal') },
        { value: 'high', label: t('biasHigh') },
      ]
      const disabled = busy || draft.name.trim() === '' || draft.main.provider === '' || draft.main.model.trim() === ''
      const routeOf = (route) => {
        const next = { provider: route.provider.trim(), model: route.model.trim() }
        const effort = typeof route.reasoningEffort === 'string' ? route.reasoningEffort.trim() : ''
        if (effort !== '') next.reasoningEffort = effort
        return next
      }
      const cleanRoutes = (routes) => routes.map(routeOf).filter((route) => route.provider !== '' && route.model !== '')

      const submit = () =>
        onSave({
          id: draft.id,
          name: draft.name.trim(),
          description: draft.description.trim(),
          main: routeOf(draft.main),
          mainFallbacks: cleanRoutes(draft.mainFallbacks),
          sub: draft.reuseMain ? null : routeOf(draft.sub),
          subFallbacks: draft.reuseMain ? [] : cleanRoutes(draft.subFallbacks),
          subagentBias: draft.subagentBias,
          enabled: draft.enabled,
        })

      return h(
        'div',
        { style: overlayStyle, onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
        h(
          'div',
          { style: { ...modalStyle, maxHeight: '86vh', overflowY: 'auto' } },
          h(
            'div',
            { style: titleRowStyle },
            h('h3', { style: { ...sectionTitleStyle, fontSize: 16 } }, t('profileEditorTitle')),
            h('button', { style: buttonStyle, onClick: onClose }, t('cancel')),
          ),
          h(Field, { label: t('profileName') }, TextInput({ value: draft.name, onChange: (event) => update({ name: event.target.value }) })),
          h(Field, { label: t('profileDescription') }, TextInput({ value: draft.description, onChange: (event) => update({ description: event.target.value }) })),
          h('div', { style: { ...mutedStyle, marginTop: 12 } }, t('mainChain')),
          h(
            'div',
            { style: { ...rowStyle, flexWrap: 'nowrap' } },
            h(Select, { value: draft.main.provider, options: providerOptions, onChange: (event) => update({ main: { ...draft.main, provider: event.target.value } }) }),
            h(TextInput, { value: draft.main.model, placeholder: t('modelId'), onChange: (event) => update({ main: { ...draft.main, model: event.target.value } }) }),
            h(TextInput, {
              value: draft.main.reasoningEffort ?? '',
              placeholder: t('reasoningEffort'),
              onChange: (event) => update({ main: { ...draft.main, reasoningEffort: event.target.value } }),
            }),
          ),
          h('div', { style: { ...mutedStyle, marginTop: 8 } }, t('fallbacksHint')),
          h(FallbackRows, { routes: draft.mainFallbacks, options: providerOptions, t, onChange: (routes) => update({ mainFallbacks: routes }) }),
          h(
            'label',
            { style: { ...rowStyle, fontSize: 13, marginTop: 12 } },
            h('input', { type: 'checkbox', checked: draft.reuseMain, onChange: (event) => update({ reuseMain: event.target.checked }) }),
            t('reuseMainChain'),
          ),
          draft.reuseMain
            ? null
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                h('div', { style: mutedStyle }, t('subChain')),
                h(
                  'div',
                  { style: { ...rowStyle, flexWrap: 'nowrap' } },
                  h(Select, { value: draft.sub.provider, options: providerOptions, onChange: (event) => update({ sub: { ...draft.sub, provider: event.target.value } }) }),
                  h(TextInput, { value: draft.sub.model, placeholder: t('modelId'), onChange: (event) => update({ sub: { ...draft.sub, model: event.target.value } }) }),
                  h(TextInput, {
                    value: draft.sub.reasoningEffort ?? '',
                    placeholder: t('reasoningEffort'),
                    onChange: (event) => update({ sub: { ...draft.sub, reasoningEffort: event.target.value } }),
                  }),
                ),
                h('div', { style: mutedStyle }, t('fallbacksHint')),
                h(FallbackRows, { routes: draft.subFallbacks, options: providerOptions, t, onChange: (routes) => update({ subFallbacks: routes }) }),
              ),
          h(Field, { label: t('subagentBias') }, Select({ value: draft.subagentBias, options: biasOptions, onChange: (event) => update({ subagentBias: event.target.value }) })),
          h(
            'label',
            { style: { ...rowStyle, fontSize: 13 } },
            h('input', { type: 'checkbox', checked: draft.enabled, onChange: (event) => update({ enabled: event.target.checked }) }),
            t('enabled'),
          ),
          h(
            'div',
            { style: { ...rowStyle, justifyContent: 'flex-end', marginTop: 6 } },
            h('button', { style: buttonStyle, onClick: onClose }, t('cancel')),
            h('button', { style: primaryButtonStyle, disabled, onClick: submit }, busy ? t('saving') : t('save')),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Page
     * ------------------------------------------------------------------ */

    function HubPage(props) {
      const { call, t } = props
      const [snap, setSnap] = useState(null)
      const [error, setError] = useState(null)
      const [busy, setBusy] = useState(false)
      const [editor, setEditor] = useState(null)
      const [profileEditor, setProfileEditor] = useState(null)
      const [note, setNote] = useState('')

      const load = useCallback(async () => {
        try {
          const value = await call('snapshot')
          setSnap(value)
          setError(null)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        }
      }, [call])

      useEffect(() => {
        let cancelled = false
        void load()
        const timer = setInterval(() => {
          if (!cancelled && document.visibilityState !== 'hidden') void load()
        }, REFRESH_MS)
        return () => {
          cancelled = true
          clearInterval(timer)
        }
      }, [load])

      useEffect(() => {
        if (snap !== null) setNote(snap.settings?.note ?? '')
      }, [snap?.settings?.note])

      const run = useCallback(
        async (task) => {
          setBusy(true)
          try {
            await task()
            await load()
            setError(null)
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause))
          } finally {
            setBusy(false)
          }
        },
        [load],
      )

      const providers = snap?.providers ?? []
      const plans = snap?.plans ?? []
      const profiles = snap?.profiles ?? []
      const usage = snap?.usage ?? []
      const detected = snap?.detected ?? { current: null, providers: [], configurable: [] }
      const registered = useMemo(() => new Set(providers.map((provider) => provider.id)), [providers])
      const summary = snap?.summary ?? null
      const recommendation = snap?.recommendation ?? null
      const warnings = snap?.warnings ?? []

      const setPolicy = (policy) => void run(() => call('policySet', { policy }))

      const saveEditor = (kind, draft) => {
        const action = (() => {
          if (kind === 'provider') {
            const models =
              typeof draft.models === 'string'
                ? draft.models.split(',').map((entry) => entry.trim()).filter((entry) => entry !== '')
                : draft.models ?? []
            return call('providerSave', {
              id: draft.id,
              name: draft.name,
              type: draft.type,
              baseURL: draft.baseURL,
              credentialRef: draft.credentialRef,
              models,
              enabled: draft.enabled !== false,
              notes: draft.notes,
            })
          }
          if (kind === 'plan') {
            return call('planSave', {
              id: draft.id,
              name: draft.name,
              providerId: draft.providerId,
              quota: draft.quota ?? 0,
              used: draft.used ?? 0,
              unit: draft.unit,
              resetPeriod: draft.resetPeriod,
              enabled: draft.enabled !== false,
              notes: draft.notes,
            })
          }
          if (kind === 'usage') {
            return call('usageRecord', {
              providerId: draft.providerId,
              planId: draft.planId === '' ? undefined : draft.planId,
              model: draft.model,
              inputTokens: draft.inputTokens ?? 0,
              outputTokens: draft.outputTokens ?? 0,
              cost: draft.cost ?? 0,
            })
          }
          return call('selectDefault', { provider: draft.provider, model: draft.model })
        })()
        void run(async () => {
          await action
          setEditor(null)
        })
      }

      const saveProfile = (draft) => {
        void run(async () => {
          await call('profileSave', draft)
          setProfileEditor(null)
        })
      }

      const removeProfile = (profile) => {
        if (!window.confirm(t('confirmDelete'))) return
        void run(() => call('profileRemove', { id: profile.id }))
      }

      const moveProvider = (index, delta) => {
        const order = providers.map((provider) => provider.id)
        const target = index + delta
        if (target < 0 || target >= order.length) return
        const next = [...order]
        const [moved] = next.splice(index, 1)
        next.splice(target, 0, moved)
        void run(() => call('prioritySet', { ids: next }))
      }

      const toggleProvider = (provider) =>
        void run(() => call('providerSave', { id: provider.id, enabled: !provider.enabled }))

      const removeProvider = (provider) => {
        const message = provider.planCount > 0 ? `${t('confirmDelete')} (${provider.planCount} plan)` : t('confirmDelete')
        if (!window.confirm(message)) return
        void run(() => call('providerRemove', { id: provider.id, cascade: true }))
      }

      const removePlan = (plan) => {
        if (!window.confirm(t('confirmDelete'))) return
        void run(() => call('planRemove', { id: plan.id }))
      }

      const resetPlan = (plan) => void run(() => call('usageReset', { planId: plan.id }))

      const importAll = () => void run(() => call('importDetected'))

      const importOne = (provider) =>
        void run(() =>
          call('providerSave', {
            id: provider.id,
            name: provider.name,
            type: 'llm',
            detectedFrom: 'llm',
            notes: 'Imported from the running LLM runtime.',
          }),
        )

      const saveNote = () => void run(() => call('policySet', { note }))

      const header = h(
        'div',
        { style: titleRowStyle },
        h(
          'div',
          null,
          h('h1', { style: { fontSize: 22, margin: '0 0 4px' } }, t('title')),
          h('p', { style: { ...mutedStyle, margin: 0, maxWidth: 640 } }, t('subtitle')),
        ),
        h(
          'div',
          { style: { ...rowStyle, gap: 8 } },
          h(
            'label',
            { style: { ...rowStyle, fontSize: 12.5, gap: 6 } },
            h('span', null, t('policy')),
            h(
              'select',
              {
                value: snap?.settings?.policy ?? 'priority-first',
                onChange: (event) => setPolicy(event.target.value),
                style: { ...inputStyle, minWidth: 132 },
              },
              h('option', { value: 'priority-first' }, t('policyPriority')),
              h('option', { value: 'cheapest' }, t('policyCheapest')),
              h('option', { value: 'fastest' }, t('policyFastest')),
            ),
          ),
          h('button', { style: buttonStyle, onClick: () => void load() }, t('refresh')),
        ),
      )

      const summaryRow =
        summary === null
          ? null
          : h(
              'div',
              { style: { ...rowStyle, gap: 8 } },
              h('span', { style: chipStyle }, `${t('providers')}: ${summary.enabledProviders}/${summary.providers}`),
              h('span', { style: chipStyle }, `${t('plans')}: ${summary.plans}`),
              summary.exhaustedPlans > 0 ? h('span', { style: { ...chipStyle, color: '#ff8a8a' } }, `${t('exhausted')}: ${summary.exhaustedPlans}`) : null,
              summary.nearLimitPlans > 0 ? h('span', { style: { ...chipStyle, color: '#ffc46b' } }, `${t('nearLimit')}: ${summary.nearLimitPlans}`) : null,
              h('span', { style: chipStyle }, `7d: ${formatNumber(summary.last7d.inputTokens + summary.last7d.outputTokens)} ${t('tokensLabel')}`),
              h('span', { style: chipStyle }, `7d: $${formatNumber(summary.last7d.cost)}`),
            )

      const errorBanner =
        error === null
          ? null
          : h(
              'div',
              { style: { ...cardStyle, borderColor: 'rgba(255,92,92,0.5)', color: '#ff8a8a', fontSize: 13 } },
              error,
            )

      const recommendationCard =
        snap === null
          ? null
          : h(
              Section,
              { title: t('recommendation'), rows: false },
              recommendation === null
                ? h(
                    'div',
                    { style: mutedStyle },
                    t(providers.some((provider) => provider.enabled) ? 'noAvailablePlans' : 'noEnabledProviders'),
                  )
                : h(
                    'div',
                    { style: { ...rowStyle, justifyContent: 'space-between' } },
                    h(
                      'div',
                      null,
                      h(
                        'div',
                        { style: { fontSize: 15, fontWeight: 600 } },
                        recommendation.planName === null
                          ? recommendation.providerName
                          : `${recommendation.providerName} · ${recommendation.planName}`,
                      ),
                      h('div', { style: mutedStyle }, recommendationReason(t, recommendation)),
                    ),
                    h(
                      'div',
                      { style: { ...rowStyle, gap: 8 } },
                      recommendation.remaining !== null
                        ? h('span', { style: chipStyle }, `${t('remaining')}: ${formatNumber(recommendation.remaining)}`)
                        : null,
                      h(
                        'button',
                        { style: buttonStyle, onClick: () => setEditor({ kind: 'default', title: t('selectDefaultTitle'), draft: { provider: recommendation.providerId, model: '' } }) },
                        t('setDefault'),
                      ),
                    ),
                  ),
            )

      const detectedCard = h(
        Section,
        {
          title: t('detected'),
          badge: detected.providers.length > 0 ? String(detected.providers.length) : undefined,
          actions: detected.providers.length > 0 ? h('button', { style: buttonStyle, onClick: importAll }, t('importAll')) : null,
          rows: false,
        },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          detected.current !== null && detected.current !== undefined
            ? h('div', { style: { ...rowStyle, gap: 8 } }, h('span', { style: mutedStyle }, t('currentDefault')), h('span', { style: chipStyle }, `${detected.current.provider ?? '?'} / ${detected.current.model ?? '?'}`))
            : null,
          detected.providers.length === 0
            ? h('div', { style: mutedStyle }, t('noDetected'))
            : h(
                'div',
                { style: { ...rowStyle, gap: 8 } },
                ...detected.providers.map((provider) =>
                  h(
                    'span',
                    { key: provider.id, style: { ...chipStyle, gap: 8 } },
                    `${provider.name} (${provider.id})`,
                    registered.has(provider.id)
                      ? h('span', { style: mutedStyle }, '✓')
                      : h('button', { style: { ...buttonStyle, padding: '1px 7px', fontSize: 11.5 }, onClick: () => importOne(provider) }, t('importDetected')),
                  ),
                ),
              ),
          h('div', { style: mutedStyle }, t('detectedHint')),
        ),
      )

      const providerSection = h(
        Section,
        {
          title: t('providers'),
          badge: providers.length > 0 ? String(providers.length) : undefined,
          actions: h(
            'button',
            { style: primaryButtonStyle, onClick: () => setEditor({ kind: 'provider', title: t('addProvider'), draft: { name: '', type: 'custom', enabled: true } }) },
            t('addProvider'),
          ),
          rows: false,
        },
        providers.length === 0
          ? h('div', { style: mutedStyle }, t('noProviders'))
          : h(
              'table',
              { style: tableStyle },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  [t('priority'), t('name'), t('type'), t('models'), t('enabled'), ''].map((label, index) =>
                    h('th', { key: index, style: { ...cellStyle, borderTop: 'none', ...mutedStyle, fontWeight: 500 } }, label),
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                ...providers.map((provider, index) =>
                  h(
                    'tr',
                    { key: provider.id },
                    h('td', { style: { ...cellStyle, width: 92 } }, h('div', { style: rowStyle }, h('span', { style: { fontWeight: 600 } }, String(provider.priority)), h('button', { style: { ...buttonStyle, padding: '1px 6px' }, onClick: () => moveProvider(index, -1), title: t('moveUp') }, '↑'), h('button', { style: { ...buttonStyle, padding: '1px 6px' }, onClick: () => moveProvider(index, 1), title: t('moveDown') }, '↓'))),
                    h(
                      'td',
                      { style: cellStyle },
                      h('div', { style: { fontWeight: 600 } }, provider.name),
                      h('div', { style: mutedStyle }, provider.id),
                      provider.baseURL !== '' ? h('div', { style: { ...mutedStyle, wordBreak: 'break-all' } }, provider.baseURL) : null,
                      provider.notes !== '' ? h('div', { style: mutedStyle }, provider.notes) : null,
                    ),
                    h('td', { style: cellStyle }, typeLabel(t, provider.type)),
                    h(
                      'td',
                      { style: cellStyle },
                      provider.models.length === 0
                        ? h('span', { style: mutedStyle }, '—')
                        : provider.models.slice(0, 6).map((model) => h('span', { key: model, style: { ...chipStyle, marginRight: 4, marginBottom: 4 } }, model)),
                    ),
                    h(
                      'td',
                      { style: cellStyle },
                      h(
                        'button',
                        { style: { ...buttonStyle, color: provider.enabled ? 'inherit' : '#ff9a6b' }, onClick: () => toggleProvider(provider) },
                        provider.enabled ? t('enabled') : t('disabled'),
                      ),
                    ),
                    h(
                      'td',
                      { style: { ...cellStyle, whiteSpace: 'nowrap' } },
                      h('button', { style: { ...buttonStyle, marginRight: 6 }, onClick: () => setEditor({ kind: 'provider', title: t('edit'), draft: { ...provider, models: provider.models.join(', ') } }) }, t('edit')),
                      h('button', { style: { ...buttonStyle, marginRight: 6 }, onClick: () => setEditor({ kind: 'default', title: t('selectDefaultTitle'), draft: { provider: provider.id, model: provider.models[0] ?? '' } }) }, t('setDefault')),
                      h('button', { style: dangerButtonStyle, onClick: () => removeProvider(provider) }, t('delete')),
                    ),
                  ),
                ),
              ),
            ),
      )

      const planCards = plans.map((plan) => {
        const ratio = plan.ratio === null ? 0 : plan.ratio
        const barColor = plan.exhausted ? '#ff5c5c' : ratio >= 0.85 ? '#ffb84d' : 'color-mix(in srgb, currentColor 55%, transparent)'
        return h(
          'div',
          { key: plan.id, style: { border: '1px solid color-mix(in srgb, currentColor 14%, transparent)', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 } },
          h(
            'div',
            { style: titleRowStyle },
            h(
              'div',
              null,
              h('div', { style: { fontWeight: 600 } }, plan.name),
              h('div', { style: mutedStyle }, `${plan.providerName}${plan.priority !== undefined ? ` · #${plan.priority}` : ''}`),
            ),
            h(
              'div',
              { style: { ...rowStyle, gap: 6 } },
              plan.exhausted ? h('span', { style: { ...chipStyle, color: '#ff8a8a' } }, t('exhausted')) : null,
              !plan.enabled ? h('span', { style: chipStyle }, t('disabled')) : null,
              h('button', { style: { ...buttonStyle, padding: '2px 8px' }, onClick: () => setEditor({ kind: 'plan', title: t('edit'), draft: { ...plan } }) }, t('edit')),
              h('button', { style: { ...buttonStyle, padding: '2px 8px' }, onClick: () => setEditor({ kind: 'usage', title: t('recordUsageTitle'), draft: { providerId: plan.providerId, planId: plan.id, model: '', inputTokens: 0, outputTokens: 0, cost: 0 } }) }, t('recordUsage')),
              h('button', { style: { ...buttonStyle, padding: '2px 8px' }, onClick: () => resetPlan(plan) }, t('resetUsage')),
              h('button', { style: { ...dangerButtonStyle, padding: '2px 8px' }, onClick: () => removePlan(plan) }, t('delete')),
            ),
          ),
          h('div', { style: { height: 6, borderRadius: 999, background: 'color-mix(in srgb, currentColor 12%, transparent)', overflow: 'hidden' } }, h('div', { style: { height: '100%', width: `${Math.round(ratio * 100)}%`, background: barColor } })),
          h(
            'div',
            { style: { ...rowStyle, justifyContent: 'space-between', fontSize: 12.5 } },
            h(
              'span',
              null,
              `${t('used')} ${formatNumber(plan.used)} / ${plan.quota > 0 ? formatNumber(plan.quota) : t('unlimited')} ${unitLabel(t, plan.unit)}`,
            ),
            h('span', { style: mutedStyle }, plan.remaining === null ? t('unlimited') : `${t('remaining')} ${formatNumber(plan.remaining)}`),
            h('span', { style: mutedStyle }, `${t('resetPeriod')}: ${periodLabel(t, plan.resetPeriod)}`),
          ),
          plan.notes !== '' ? h('div', { style: mutedStyle }, plan.notes) : null,
        )
      })

      const planSection = h(
        Section,
        {
          title: t('plans'),
          badge: plans.length > 0 ? String(plans.length) : undefined,
          actions: h(
            'button',
            {
              style: primaryButtonStyle,
              onClick: () =>
                setEditor({
                  kind: 'plan',
                  title: t('addPlan'),
                  draft: { name: '', providerId: providers[0]?.id ?? '', quota: 0, used: 0, unit: 'tokens', resetPeriod: 'monthly', enabled: true },
                }),
            },
            t('addPlan'),
          ),
          rows: false,
        },
        providers.length === 0
          ? h('div', { style: mutedStyle }, t('noProviders'))
          : plans.length === 0
            ? h('div', { style: mutedStyle }, t('noPlans'))
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } }, ...planCards),
      )

      const profileCards = profiles.map((profile) =>
        h(
          'div',
          { key: profile.id, style: { ...cardStyle, display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px' } },
          h(
            'div',
            { style: { ...rowStyle, justifyContent: 'space-between' } },
            h(
              'div',
              { style: rowStyle },
              h('strong', null, profile.name),
              profile.enabled ? null : h('span', { style: chipStyle }, t('disabled')),
              h('span', { style: chipStyle }, `${t('subagentBias')}: ${biasLabel(t, profile.subagentBias)}`),
            ),
            h(
              'div',
              { style: rowStyle },
              h('button', { style: buttonStyle, onClick: () => setProfileEditor(profile) }, t('edit')),
              h('button', { style: buttonStyle, onClick: () => removeProfile(profile) }, t('delete')),
            ),
          ),
          h('div', { style: mutedStyle }, profile.summary),
          profile.description !== '' ? h('div', { style: mutedStyle }, profile.description) : null,
        ),
      )

      const profileSection = h(
        Section,
        {
          title: t('profiles'),
          badge: profiles.length > 0 ? String(profiles.length) : undefined,
          actions: h('button', { style: primaryButtonStyle, onClick: () => setProfileEditor({}) }, t('addProfile')),
          rows: false,
        },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h('div', { style: mutedStyle }, t('profileHint')),
          profiles.length === 0
            ? h('div', { style: mutedStyle }, t('noProfiles'))
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } }, ...profileCards),
        ),
      )

      const usageSection = h(
        Section,
        { title: t('usage'), badge: String(usage.length), rows: false },
        usage.length === 0
          ? h('div', { style: mutedStyle }, t('noUsage'))
          : h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 } },
              ...usage.slice(0, 12).map((entry) =>
                h(
                  'div',
                  { key: entry.id, style: { ...rowStyle, gap: 10, justifyContent: 'space-between', borderTop: '1px solid color-mix(in srgb, currentColor 10%, transparent)', paddingTop: 6 } },
                  h('span', { style: { minWidth: 130 } }, formatTime(entry.at)),
                  h('span', { style: { flex: 1 } }, `${entry.providerId}${entry.planId !== null ? ` / ${entry.planId}` : ''}${entry.model !== '' ? ` · ${entry.model}` : ''}`),
                  h('span', { style: mutedStyle }, `in ${formatNumber(entry.inputTokens)} · out ${formatNumber(entry.outputTokens)}${entry.cost > 0 ? ` · $${formatNumber(entry.cost)}` : ''}`),
                ),
              ),
            ),
      )

      const policySection = h(
        Section,
        { title: t('policyNote'), rows: false },
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
          h('div', { style: mutedStyle }, t('policyNoteHint')),
          h('textarea', {
            value: note,
            rows: 3,
            placeholder: t('policyNoteHint'),
            onChange: (event) => setNote(event.target.value),
            style: { ...inputStyle, minHeight: 70, resize: 'vertical', width: '100%' },
          }),
          h(
            'div',
            { style: { ...rowStyle, justifyContent: 'flex-end' } },
            h('button', { style: primaryButtonStyle, onClick: saveNote, disabled: busy }, busy ? t('saving') : t('save')),
          ),
        ),
      )

      const warningList =
        warnings.length === 0
          ? null
          : h(
              'div',
              { style: { ...cardStyle, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 } },
              ...warnings.map((warning, index) =>
                h('div', { key: index, style: { color: '#ffc46b' } }, warningText(t, warning)),
              ),
            )

      const footer = h(
        'div',
        { style: { ...mutedStyle, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        h('span', null, `${t('stateFile')}: ${snap?.stateFile ?? '—'}`),
        h('span', null, snap?.updatedAt ? `${t('updatedAt')} ${formatTime(snap.updatedAt)}` : ''),
      )

      return h(
        'div',
        { style: pageStyle },
        h(
          'div',
          { style: wrapStyle },
          header,
          errorBanner,
          summaryRow,
          recommendationCard,
          detectedCard,
          profileSection,
          providerSection,
          warningList,
          planSection,
          usageSection,
          policySection,
          footer,
        ),
        editor !== null
          ? h(Editor, { editor, snap, t, busy, onClose: () => setEditor(null), onSave: (kind, draft) => saveEditor(kind, draft) })
          : profileEditor !== null
            ? h(ProfileEditor, { initial: profileEditor, t, snap, busy, onClose: () => setProfileEditor(null), onSave: saveProfile })
            : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * Plugin
     * ------------------------------------------------------------------ */

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'api-hub: dictionaries')
      const t = ctx.locale.bind(NS)

      let disposed = false
      let disposeMount = null
      ctx.remote
        .$mount(contribution)
        .then((dispose) => {
          if (typeof dispose === 'function') {
            if (disposed) dispose()
            else disposeMount = dispose
          }
        })
        .catch((error) => {
          console.error('[api-hub] failed to mount the apiHub remote contribution', error)
        })
      ctx.effect(
        () => () => {
          disposed = true
          if (typeof disposeMount === 'function') disposeMount()
        },
        'api-hub: remote mount',
      )

      const call = async (method, payload) => {
        const service = ctx.get('remote.apiHub')
        if (service === undefined) throw new Error('apiHub remote is not mounted yet')
        const outcome = payload === undefined ? await service[method]() : await service[method](payload)
        if (outcome !== null && typeof outcome === 'object' && outcome.ok === false) {
          const message = outcome.error !== null && typeof outcome.error === 'object' ? outcome.error.message : undefined
          throw new Error(message !== undefined && message !== '' ? message : `${method} failed`)
        }
        if (outcome !== null && typeof outcome === 'object' && Object.prototype.hasOwnProperty.call(outcome, 'value')) {
          return outcome.value
        }
        return outcome
      }

      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 40, locale: NS, label: () => t('panel') }, SidebarIcon),
      )
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS, inject: () => ({ call, t }) }, HubPage),
      )
    }

    return { inject, apply }
  },
})

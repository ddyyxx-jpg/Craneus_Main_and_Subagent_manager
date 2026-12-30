import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

const stubModules = new Map([
  ['@deepseek-ai/dsh-tools', 'export const defineTool = (tool) => tool'],
  ['@deepseek-ai/dsh-typert-protocol', 'export class TypertRemoteService {}'],
  ['@deepseek-ai/dsh-llm', 'export class LlmAdapter {}'],
])

let importNumber = 0

async function openHub(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'api-hub-quota-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (!stubModules.has(specifier)) return nextResolve(specifier, context)
      return {
        shortCircuit: true,
        url: `data:text/javascript,${encodeURIComponent(stubModules.get(specifier))}`,
      }
    },
  })
  const oldHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  let apply
  try {
    const moduleUrl = new URL(`../index.js?test=${++importNumber}`, import.meta.url)
    const plugin = await import(moduleUrl)
    apply = plugin.apply
  } finally {
    hooks.deregister()
    if (oldHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = oldHome
  }

  const tools = new Map()
  let service
  let prompt
  let modelSelection
  const ctx = {
    effect: (install) => install(),
    typert: { register() {} },
    llm: { registerAdapter: () => () => {} },
    get: () => undefined,
    tools: { register: (tool) => tools.set(tool.name, tool) },
    plugin(Service, config) {
      service = new Service(ctx, config)
    },
    inject(_services, install) {
      install({
        effect: ctx.effect,
        systemPrompt: {
          getSectionOrder: () => 0,
          section: ({ text }) => { prompt = text },
        },
        sessionProjections: { stateOf: () => ({ lastUsed: modelSelection }) },
      })
    },
  }
  apply(ctx)
  return {
    service,
    tools,
    persisted: () => fs.readFileSync(path.join(home, 'api-hub', 'state.json'), 'utf8'),
    promptFor(selection) {
      modelSelection = selection
      return prompt({ agent: { session: {} } })
    },
  }
}

function renderRecommendation(snapshot) {
  let firstState = true
  const React = {
    useState(initial) {
      const value = firstState ? snapshot : initial
      firstState = false
      return [value, () => {}]
    },
    useEffect() {},
    useMemo: (compute) => compute(),
    useCallback: (callback) => callback,
    createElement: (type, props, ...children) => ({ type, props, children }),
  }
  let plugin
  let renderPage
  let dictionary
  const source = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: ({ factory }) => { plugin = factory(() => React) } } },
  })
  plugin.apply({
    effect: (install) => install(),
    locale: {
      register: (_namespace, { en }) => { dictionary = en },
      bind: () => (key) => dictionary[key],
    },
    remote: { $mount: async () => undefined },
    slots: {
      inject: (_name, install) => install(),
      register(slot, component) {
        if (slot.name === 'main') renderPage = () => component(slot.inject())
      },
    },
  })
  const [content] = renderPage().children
  return content.children.find((node) => node?.props?.title === dictionary.recommendation)
}

test('rejects use of a different provider’s plan before changing history or any quota', async (t) => {
  const { service, tools, persisted } = await openHub(t)
  service.providerSave({ id: 'alpha', name: 'Alpha' })
  service.providerSave({ id: 'beta', name: 'Beta' })
  service.planSave({ id: 'alpha-plan', name: 'Alpha plan', providerId: 'alpha', quota: 100 })
  service.planSave({ id: 'beta-plan', name: 'Beta plan', providerId: 'beta', quota: 100 })

  const before = persisted()
  const usage = { providerId: 'alpha', planId: 'beta-plan', inputTokens: 7, outputTokens: 3 }
  assert.throws(() => service.usageRecord(usage), /plan "beta-plan" does not belong to provider "alpha"/)
  assert.throws(() => service.usageRecord({ ...usage, planId: 'missing' }), /unknown plan "missing"/)
  const error = await tools.get('api_hub_usage_record').execute(usage)
  assert.equal(error.ok, false)
  assert.match(error.error, /does not belong/)
  assert.equal(persisted(), before)
  assert.deepEqual(service.snapshot().usage, [])
  assert.deepEqual(service.snapshot().plans.map(({ used }) => used), [0, 0])

  const recorded = service.usageRecord({ ...usage, planId: 'alpha-plan' })
  assert.equal(recorded.entry.planId, 'alpha-plan')
  assert.equal(recorded.plan.used, 10)
  assert.equal(service.snapshot().plans.find(({ id }) => id === 'beta-plan').used, 0)
})

test('reports no recommendation when every configured plan is exhausted or disabled', async (t) => {
  const { service, tools } = await openHub(t)
  assert.equal(service.snapshot().recommendation, null)
  service.providerSave({ id: 'alpha', name: 'Alpha' })
  service.providerSave({ id: 'beta', name: 'Beta' })
  service.planSave({ id: 'a', name: 'A', providerId: 'alpha', quota: 2, unit: 'requests' })
  service.planSave({ id: 'b', name: 'B', providerId: 'beta', quota: 1, enabled: false })
  assert.equal(service.snapshot().recommendation.planId, 'a')
  service.usageRecord({ providerId: 'alpha' })
  service.usageRecord({ providerId: 'alpha' })
  assert.equal(service.snapshot().recommendation, null)

  const overview = await tools.get('api_hub_overview').execute()
  assert.equal(overview.recommendation, null)
  assert.match(overview.guidance.rule, /recommendation is null, no provider is eligible/)

  const unassigned = service.usageRecord({ providerId: 'alpha' })
  assert.equal(unassigned.entry.planId, null)
  assert.equal(unassigned.plan, null)
  assert.equal(service.snapshot().plans.find(({ id }) => id === 'a').used, 2)

  service.planSave({ id: 'a', enabled: false })
  assert.equal(service.snapshot().recommendation, null)
  service.planSave({ id: 'b', enabled: true })
  service.providerSave({ id: 'alpha', enabled: false })
  service.providerSave({ id: 'beta', enabled: false })
  assert.equal(service.snapshot().recommendation, null)
})

test('continues to recommend enabled providers with no plans or an unlimited plan', async (t) => {
  const { service } = await openHub(t)
  service.providerSave({ id: 'alpha', name: 'Alpha' })
  service.providerSave({ id: 'beta', name: 'Beta' })
  service.planSave({ id: 'disabled', name: 'Disabled', providerId: 'alpha', quota: 0, enabled: false })
  assert.equal(service.snapshot().recommendation.providerId, 'beta')
  assert.equal(service.snapshot().recommendation.reasonCode, 'no_plan')
  assert.equal(service.usageRecord({ providerId: 'beta' }).entry.planId, null)

  service.planSave({ id: 'unlimited', name: 'Unlimited', providerId: 'alpha', quota: 0, used: 5000 })
  const { recommendation } = service.snapshot()
  assert.equal(recommendation.providerId, 'alpha')
  assert.equal(recommendation.planId, 'unlimited')
  assert.equal(recommendation.remaining, null)
  assert.match(recommendation.reason, /unlimited/)
  const recorded = service.usageRecord({ providerId: 'alpha', inputTokens: 4, outputTokens: 1 })
  assert.equal(recorded.entry.planId, 'unlimited')
  assert.equal(recorded.plan.used, 5005)
})

test('the recommendation panel explains unavailable quota and offers a default only for an eligible recommendation', async (t) => {
  const { service } = await openHub(t)
  service.providerSave({ id: 'alpha', name: 'Alpha' })
  service.planSave({ id: 'a', name: 'A', providerId: 'alpha', quota: 1, used: 1 })
  const unavailable = JSON.stringify(renderRecommendation(service.snapshot()))
  assert.match(unavailable, /quota plans are exhausted or disabled/)
  assert.doesNotMatch(unavailable, /Set as default model/)

  service.planSave({ id: 'a', quota: 0 })
  const unlimited = JSON.stringify(renderRecommendation(service.snapshot()))
  assert.match(unlimited, /active unlimited plan/)
  assert.match(unlimited, /Set as default model/)
})

test('omits the prompt of a disabled model profile selected by an existing session', async (t) => {
  const { service, promptFor } = await openHub(t)
  const profile = service.profileSave({ name: 'Planning', main: { provider: 'alpha', model: 'model' } })
  const selection = { provider: 'apihub', model: profile.id }
  assert.match(promptFor(selection), /subagent/)
  service.profileSave({ id: profile.id, enabled: false })
  assert.equal(promptFor(selection), '')
  service.profileSave({ id: profile.id, enabled: true })
  assert.match(promptFor(selection), /subagent/)
})

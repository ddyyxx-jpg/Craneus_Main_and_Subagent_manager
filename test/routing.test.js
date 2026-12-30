import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-llm') {
      return { url: 'data:text/javascript,export class LlmAdapter {}', shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { ProfileRouterAdapter, normalizeProfiles } = await import('../profiles.js').finally(() => hooks.deregister())

const stop = { type: 'finish', reason: { kind: 'stop' } }
const fail = { type: 'finish', reason: { kind: 'error', failure: new Error('provider failed') } }
const open = { type: 'block-start', index: 0 }
const close = { type: 'block-end', index: 0 }
const usage = { type: 'usage', inputTokens: 5 }
const delta = { type: 'text-delta', text: 'answer' }

async function* complete() {
  yield stop
}

function setup(streams = {}, extraProfiles = []) {
  const profiles = normalizeProfiles([
    {
      id: 'bundle',
      main: { provider: 'primary', model: 'planner', reasoningEffort: 'high' },
      mainFallbacks: [{ provider: 'backup', model: 'fallback' }],
      sub: { provider: 'worker', model: 'subagent' },
    },
    ...extraProfiles,
  ])
  const calls = []
  const llm = {
    registration(provider) {
      // Exercise both the registered adapter and the LLM service fallback.
      if (provider === 'primary') return { adapter: { stream } }
    },
    stream,
  }
  function stream(options) {
    calls.push(options)
    return (streams[options.provider] ?? complete)(options)
  }
  const services = {
    llm,
    sessions: { get: (id) => id === 'child' ? { header: { origin: 'subagent' } } : undefined },
  }
  const store = { profiles: () => profiles, profile: (id) => profiles.find((profile) => profile.id === id) }
  const router = new ProfileRouterAdapter({ get: (service) => services[service] }, store)
  const run = (options) => Array.fromAsync(router.stream({ provider: 'apihub', model: 'bundle', ...options }))
  return { calls, run, router }
}

test('main, delegated child and explicit sub model use their configured routes', async () => {
  const { calls, run } = setup()
  assert.deepEqual(await run({ reasoningEffort: 'low' }), [stop])
  assert.deepEqual(await run({ sessionId: 'child', reasoningEffort: 'low' }), [stop])
  assert.deepEqual(await run({ model: 'bundle-sub' }), [stop])
  assert.deepEqual(calls.map(({ provider, model, reasoningEffort }) => [provider, model, reasoningEffort]), [
    ['primary', 'planner', 'high'],
    ['worker', 'subagent', undefined],
    ['worker', 'subagent', undefined],
  ])
})

test('disabled profiles are hidden and rejected through every route entry point', async () => {
  const main = { provider: 'primary', model: 'planner' }
  const { calls, run, router } = setup({}, [
    { id: 'disabled', main, enabled: false },
    { id: 'bundle-sub', main, enabled: false },
  ])
  assert.deepEqual((await router.listModels('apihub')).map(({ id }) => id), ['bundle'])
  for (const model of ['disabled', 'disabled-sub', 'bundle-sub']) {
    await assert.rejects(router.resolveModel('apihub', model), /disabled/)
    await assert.rejects(router.prepareCall('apihub', model), /disabled/)
    await assert.rejects(run({ model, sessionId: 'child' }), /disabled/)
  }
  assert.deepEqual(calls, [])
})

test('an empty response falls back, and an exhausted chain rejects', async () => {
  async function* empty() {}

  const recovered = setup({ primary: empty })
  assert.deepEqual(await recovered.run(), [stop])
  assert.deepEqual(recovered.calls.map(({ provider }) => provider), ['primary', 'backup'])

  const failed = setup({ primary: empty, backup: empty })
  await assert.rejects(failed.run(), /ended without a finish chunk/)
  assert.deepEqual(failed.calls.map(({ provider }) => provider), ['primary', 'backup'])
})

test('a synchronous adapter startup failure tries the next route once', async () => {
  const { calls, run } = setup({
    primary() {
      throw new Error('startup failed')
    },
  })
  assert.deepEqual(await run(), [stop])
  assert.deepEqual(calls.map(({ provider }) => provider), ['primary', 'backup'])
})

test('failed candidates leave no block markers or usage before fallback output', async () => {
  for (const failureMode of ['throw', 'finish', 'eof']) {
    const { calls, run } = setup({
      async *primary() {
        yield open
        yield close
        yield usage
        if (failureMode === 'throw') throw fail.reason.failure
        if (failureMode === 'finish') yield fail
      },
      async *backup() {
        yield open
        yield delta
        yield usage
        yield close
        yield stop
      },
    })
    assert.deepEqual(await run(), [open, delta, close, usage, stop], failureMode)
    assert.deepEqual(calls.map(({ provider }) => provider), ['primary', 'backup'])
  }
})

test('a terminal success forwards leading markers even without content deltas', async () => {
  const { calls, run } = setup({
    async *primary() {
      yield open
      yield close
      yield usage
      yield stop
    },
  })
  assert.deepEqual(await run(), [open, close, usage, stop])
  assert.deepEqual(calls.map(({ provider }) => provider), ['primary'])
})

test('a terminal error finish drops the last failed route’s buffered chunks', async () => {
  const { calls, run } = setup({
    async *primary() {
      yield fail
    },
    async *backup() {
      yield open
      yield close
      yield usage
      yield fail
    },
  })
  assert.deepEqual(await run(), [fail])
  assert.deepEqual(calls.map(({ provider }) => provider), ['primary', 'backup'])
})

test('provider failure after content reaches the consumer never retries', async () => {
  for (const failureMode of ['throw', 'finish', 'eof']) {
    const { calls, router } = setup({
      async *primary() {
        yield open
        yield delta
        yield usage
        if (failureMode === 'throw') throw fail.reason.failure
        if (failureMode === 'finish') yield fail
      },
    })
    const output = []
    const consume = async () => {
      for await (const chunk of router.stream({ model: 'bundle' })) output.push(chunk)
    }
    if (failureMode === 'finish') {
      await consume()
      assert.deepEqual(output, [open, delta, fail])
    } else {
      await assert.rejects(consume, /provider failed|ended without a finish chunk/)
      assert.deepEqual(output, [open, delta])
    }
    assert.deepEqual(calls.map(({ provider }) => provider), ['primary'])
  }
})

test('a provider AbortError never retries', async () => {
  const error = new DOMException('cancelled', 'AbortError')
  const { calls, run } = setup({
    async *primary() {
      yield open
      throw error
    },
  })
  await assert.rejects(run(), (failure) => failure === error)
  assert.deepEqual(calls.map(({ provider }) => provider), ['primary'])
})

test('a signal cancelled before dispatch makes no provider call', async () => {
  const { calls, run } = setup()
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(run({ signal: controller.signal }), { name: 'AbortError' })
  assert.deepEqual(calls, [])
})

test('a signal cancelled while awaiting a chunk stops the chain', { timeout: 1000 }, async () => {
  const started = Promise.withResolvers()
  const controller = new AbortController()
  const route = {
    [Symbol.asyncIterator]() {
      return this
    },
    next() {
      started.resolve()
      return new Promise(() => {})
    },
  }
  const { calls, run } = setup({ primary: () => route })
  const rejected = assert.rejects(run({ signal: controller.signal }), { name: 'AbortError' })
  await started.promise
  controller.abort()
  await rejected
  assert.deepEqual(calls.map(({ provider }) => provider), ['primary'])
})

test('complete content in block-end commits the route even without deltas', async () => {
  const full = { ...close, block: { type: 'text', text: 'answer' } }
  const { calls, run } = setup({ async *primary() { yield open; yield full; yield fail } })
  assert.deepEqual(await run(), [open, full, fail])
  assert.equal(calls.length, 1)
})

test('empty text deltas before failure do not commit the route', async () => {
  const { calls, run } = setup({ async *primary() { yield open; yield { ...delta, text: '' }; yield fail } })
  assert.deepEqual(await run(), [stop])
  assert.equal(calls.length, 2)
})

test('DSH aborted finish does not retry or forward incomplete markers', async () => {
  const aborted = { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED' } } }
  const { calls, run } = setup({ async *primary() { yield open; yield usage; yield aborted } })
  assert.deepEqual(await run(), [aborted])
  assert.equal(calls.length, 1)
})

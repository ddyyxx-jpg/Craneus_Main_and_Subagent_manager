/**
 * Model profiles ("套餐") for the API Hub.
 *
 * A profile bundles a main planning chain and a subagent chain. The plugin
 * registers one synthetic LLM provider route (`apihub`) whose models are the
 * profiles themselves, so every profile shows up in the Web model picker of
 * every conversation. Selecting one routes the main agent through the profile's
 * main chain and lets delegated subagents use the profile's sub chain.
 *
 * Failover happens inside `ProfileRouterAdapter.stream()`: each candidate is
 * tried in order and we only fall through when nothing has been emitted yet, so
 * a provider outage swaps models without duplicating output.
 */

import { LlmAdapter } from '@deepseek-ai/dsh-llm'

/** Set API_HUB_DEBUG=1 to log every routing attempt; off by default. */
const DEBUG = process.env.API_HUB_DEBUG === '1'

/**
 * How long one candidate route may stay silent (no chunk at all) before we
 * cancel it and fail over to the next model in the profile. A provider that
 * accepts the request and then never streams would otherwise hang the whole
 * turn with no output and no error.
 */
const STALL_TIMEOUT_MS = (() => {
  const raw = Number(process.env.API_HUB_STALL_TIMEOUT_MS)
  // Disabled by default: a slow-but-healthy upstream must never be cut off.
  // Opt in with API_HUB_STALL_TIMEOUT_MS (milliseconds, >= 5000).
  return Number.isFinite(raw) && raw >= 5_000 ? raw : 0
})()

export const PROFILE_PROVIDER = 'apihub'
export const PROFILE_PROVIDER_NAME = 'API 中枢 · 套餐'
export const SUB_SUFFIX = '-sub'
export const BIAS_MODES = ['off', 'normal', 'high']

const routeText = (value, limit) => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed.slice(0, limit)
}

/** Normalize one `{provider, model, reasoningEffort?}` route entry. */
export function normalizeRoute(raw) {
  if (raw === null || typeof raw !== 'object') return null
  const provider = routeText(raw.provider, 120)
  const model = routeText(raw.model, 200)
  if (provider === undefined || model === undefined) return null
  const reasoningEffort = routeText(raw.reasoningEffort, 40)
  return reasoningEffort === undefined ? { provider, model } : { provider, model, reasoningEffort }
}

export function normalizeRouteList(raw) {
  if (!Array.isArray(raw)) return []
  return raw.map(normalizeRoute).filter((route) => route !== null)
}

/** Normalize one stored profile; returns null for unusable rows. */
export function normalizeProfile(raw, index) {
  if (raw === null || typeof raw !== 'object') return null
  const main = normalizeRoute(raw.main)
  if (main === null) return null
  const id = routeText(raw.id, 80) ?? `profile-${index + 1}`
  const sub = normalizeRoute(raw.sub)
  const bias = BIAS_MODES.includes(raw.subagentBias) ? raw.subagentBias : 'normal'
  return {
    id,
    name: routeText(raw.name, 120) ?? id,
    description: routeText(raw.description, 300) ?? '',
    main,
    mainFallbacks: normalizeRouteList(raw.mainFallbacks),
    sub,
    subFallbacks: normalizeRouteList(raw.subFallbacks),
    subagentBias: bias,
    enabled: raw.enabled !== false,
    updatedAt: routeText(raw.updatedAt, 40) ?? null,
  }
}

/** Parse a "provider/model" string used by tools and the panel. */
export function parseRoutePair(value) {
  const raw = routeText(value, 320)
  if (raw === undefined) return null
  const slash = raw.indexOf('/')
  if (slash <= 0 || slash === raw.length - 1) return null
  return { provider: raw.slice(0, slash).trim(), model: raw.slice(slash + 1).trim() }
}

export function normalizeProfiles(raw) {
  if (!Array.isArray(raw)) return []
  const used = new Set()
  const profiles = []
  raw.forEach((entry, index) => {
    const profile = normalizeProfile(entry, index)
    if (profile === null) return
    let id = profile.id
    let suffix = 2
    while (used.has(id)) {
      id = `${profile.id}-${suffix}`
      suffix += 1
    }
    used.add(id)
    profiles.push({ ...profile, id })
  })
  return profiles
}

/** Ordered failover chains; a profile without an explicit sub chain reuses main. */
export function profileChains(profile) {
  const main = [profile.main, ...profile.mainFallbacks]
  const sub = profile.sub === null ? main : [profile.sub, ...profile.subFallbacks]
  return { main, sub }
}

/** One-line human summary used by the picker and the panel. */
export function profileSummary(profile) {
  const { main, sub } = profileChains(profile)
  const format = (route) => `${route.provider}/${route.model}`
  const mainText = main.map(format).join(' → ')
  const subText = sub.map(format).join(' → ')
  return `主: ${mainText}｜子: ${subText}`
}

const stripSub = (model) => (model.endsWith(SUB_SUFFIX) ? model.slice(0, -SUB_SUFFIX.length) : model)

/**
 * Await one iterator step, rejecting when the route stays silent for `ms`.
 *
 * A provider can accept a request and then never stream a chunk; without this
 * guard the outer turn would wait forever with no output and no error. The
 * rejection carries `code === 'API_HUB_ROUTE_STALLED'` so the chain can fail
 * over to the next model in the profile.
 */
function nextWithTimeout(iterator, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`api-hub: model route stayed silent for ${Math.round(ms / 1000)}s`)
      error.code = 'API_HUB_ROUTE_STALLED'
      reject(error)
    }, ms)
  })
  const step = Promise.resolve(iterator.next())
  // The race may already be lost when the step settles later; keep that
  // rejection from surfacing as an unhandled promise rejection.
  step.catch(() => {})
  return Promise.race([step, timeout]).finally(() => clearTimeout(timer))
}

/**
 * One adapter instance serving the synthetic `apihub` route.
 *
 * It never touches the network itself: every model call is delegated to
 * `llm.stream()` with the chain candidate's route, so provider-specific wire
 * behaviour (pi-ai, DeepSeek account, ...) stays with the real adapters.
 */
export class ProfileRouterAdapter extends LlmAdapter {
  constructor(ctx, store) {
    super()
    this.ctx = ctx
    this.store = store
  }

  providerInfo(provider) {
    return { id: provider, name: PROFILE_PROVIDER_NAME }
  }

  async listModels(provider) {
    return this.store
      .profiles()
      .filter((profile) => profile.enabled)
      .map((profile) => ({
        provider,
        id: profile.id,
        name: profile.name,
        description: profileSummary(profile),
      }))
  }

  /**
   * Whether a Session belongs to a delegated child Agent. Child Sessions inherit
   * the parent's model selection, so this is how a profile's sub-agent chain is
   * applied without asking the delegation tool for an explicit model.
   */
  isSubagentSession(sessionId) {
    if (sessionId === undefined || sessionId === null) return false
    try {
      const sessions = this.ctx?.get?.('sessions')
      const session = sessions?.get?.(sessionId)
      return session?.header?.origin === 'subagent'
    } catch {
      return false
    }
  }

  resolveChain(model, options = {}) {
    // A profile id wins over the "-sub" suffix convention: ids are user data
    // and may legitimately end with "-sub" (for example "grading-vision-sub").
    const raw = String(model)
    let profile = this.store.profile(raw)
    let suffixSub = false
    if (profile === undefined) {
      const base = stripSub(raw)
      if (base !== raw) {
        profile = this.store.profile(base)
        suffixSub = profile !== undefined
      }
    }
    if (profile === undefined) return null
    const { main, sub } = profileChains(profile)
    const useSub = options.sub === true || suffixSub
    const chain = useSub ? sub : main
    return { profile, chain: chain.filter((route) => route.provider !== PROFILE_PROVIDER) }
  }

  async resolveModel(provider, model, signal) {
    const resolved = this.resolveChain(model)
    if (resolved === null) throw new Error(`api-hub: unknown model profile "${model}"`)
    const { profile, chain } = resolved
    const head = chain[0]
    let target = {}
    const llm = this.ctx?.get?.('llm')
    if (head !== undefined && llm !== undefined && typeof llm.resolveModelInfo === 'function') {
      try {
        target = await llm.resolveModelInfo(head.provider, head.model, signal)
      } catch {
        target = {}
      }
    }
    const isSub = String(model).endsWith(SUB_SUFFIX) && this.store.profile(model) === undefined
    return {
      ...target,
      provider,
      id: model,
      name: isSub ? `${profile.name}（子 agent）` : profile.name,
      description: profileSummary(profile),
      context: target.context,
      defaultMaxTokens: target.defaultMaxTokens,
    }
  }

  async prepareCall(provider, model, signal) {
    const resolved = await this.resolveModel(provider, model, signal)
    return { model: resolved, stream: (options) => this.stream(options) }
  }

  /**
   * Fan the request out over the profile chain.
   *
   * Retry policy: a candidate may only be abandoned while the consumer has seen
   * no content at all (text / reasoning / tool-call deltas). Usage chunks are
   * buffered until a candidate finishes, so a failed attempt never inflates the
   * token meter. When every candidate fails the last error is rethrown and the
   * runtime normalizes it into a terminal `error` finish for the consumer.
   */
  async *stream(options) {
    const resolved = this.resolveChain(options.model, { sub: this.isSubagentSession(options.sessionId) })
    if (resolved === null) throw new Error(`api-hub: unknown model profile "${options.model}"`)
    const llm = this.ctx?.get?.('llm')
    if (llm === undefined || typeof llm.stream !== 'function') {
      throw new Error('api-hub: the llm service is not available')
    }
    const { chain } = resolved
    if (chain.length === 0) throw new Error('api-hub: this profile has no usable model route')

    let lastError = null
    for (let index = 0; index < chain.length; index += 1) {
      const candidate = chain[index]
      const rewritten = { ...options, provider: candidate.provider, model: candidate.model }
      if (candidate.reasoningEffort === undefined) delete rewritten.reasoningEffort
      else rewritten.reasoningEffort = candidate.reasoningEffort

      if (DEBUG) console.log('[api-hub-route]', options.model, this.isSubagentSession(options.sessionId) ? 'sub' : 'main', '->', candidate.provider + '/' + candidate.model)
      let emitted = false
      const buffered = []
      let finished = null
      // Dispatch the target adapter directly instead of re-entering
      // llm.stream(): the runtime's waterfall replays session middleware
      // (checkpoint flush, title) for a call that is only an inner hop of the
      // outer durable request, which can wait forever on the outer turn.
      // Mirror the runtime's adapter boundary for the inner route: assistant
      // messages may carry replayState blobs owned by a DIFFERENT adapter
      // (any earlier turn served by another provider). Forwarding those blobs
      // to the target adapter makes it re-encode megabytes of foreign state,
      // which shows up as a request that is accepted and then never streams.
      let payload = rewritten
      let inner = null
      try {
        const registration = llm.registration(candidate.provider)
        const adapter = registration?.adapter
        if (typeof llm.forAdapter === 'function') {
          try {
            payload = llm.forAdapter(payload, adapter)
          } catch {
            payload = rewritten
          }
        }
        if (adapter !== undefined && typeof adapter.stream === 'function') inner = adapter.stream(payload)
      } catch {}
      if (inner === null) inner = llm.stream(payload)
      const iterator = inner[Symbol.asyncIterator]()
      try {
        while (true) {
          if (options.signal?.aborted === true) throw options.signal.reason ?? new Error('api-hub: request aborted')
          const step = STALL_TIMEOUT_MS > 0 ? await nextWithTimeout(iterator, STALL_TIMEOUT_MS) : await iterator.next()
          if (step.done === true) break
          const chunk = step.value
          if (chunk.type === 'usage') {
            buffered.push(chunk)
            continue
          }
          if (chunk.type === 'finish') {
            finished = chunk
            break
          }
          if (chunk.type !== 'block-start' && chunk.type !== 'block-end') emitted = true
          yield chunk
        }
      } catch (error) {
        lastError = error
        const stalled = error?.code === 'API_HUB_ROUTE_STALLED'
        if (DEBUG || stalled) {
          const line = '[api-hub-fail] ' + candidate.provider + '/' + candidate.model + ' ' + String((error && error.message) || error).slice(0, 300)
          if (typeof this.ctx?.logger?.warn === 'function') this.ctx.logger.warn(line)
          else console.log(line)
        }
        if (emitted || index === chain.length - 1) throw error
        continue
      } finally {
        // Cancelling a route must never block failover: an adapter stuck in a
        // network read cannot be interrupted synchronously, so hand the cancel
        // off and keep the chain moving instead of awaiting it here.
        Promise.resolve()
          .then(() => iterator.return?.())
          .catch(() => {})
      }

      const failed = finished !== null && finished.reason.kind === 'error'
      if (failed && !emitted && index < chain.length - 1) {
        lastError = finished.reason.failure ?? lastError
        if (DEBUG) console.log('[api-hub-fail]', candidate.provider + '/' + candidate.model, String((lastError && lastError.message) || lastError).slice(0, 300))
        continue
      }
      if (failed) {
        // A failed attempt must not inflate the token meter.
        yield finished
        return
      }
      for (const chunk of buffered) yield chunk
      if (finished !== null) {
        yield finished
        return
      }
      return
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('api-hub: every model route in this profile failed')
  }
}

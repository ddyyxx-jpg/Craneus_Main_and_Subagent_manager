/**
 * API Hub — a Host plugin that keeps a local catalog of every connected API
 * provider and token plan, exposes it to the Web client over a hand-written
 * Typert RPC namespace, and gives the AI a full set of management tools so the
 * priority order and remaining quota can be maintained conversationally.
 *
 * State lives in `$DSH_HOME/api-hub/state.json` (atomic rewrite). No secrets are
 * stored here: providers only reference credentials by name.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import {
  BIAS_MODES,
  PROFILE_PROVIDER,
  ProfileRouterAdapter,
  normalizeProfiles,
  normalizeRoute,
  normalizeRouteList,
  parseRoutePair,
  profileChains,
  profileSummary,
} from './profiles.js'

/** Loader row / client plugin id. */
export const name = 'api-hub'

/** Host services required before the plugin can activate. */
export const inject = ['tools', 'typert', 'llm']

const PKG = 'dsh-api-hub'
const RPC_NAMESPACE = 'apiHub'
const USAGE_LIMIT = 300

const HOME_DIR =
  typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
const STATE_FILE = path.join(HOME_DIR, 'api-hub', 'state.json')

const PROVIDER_TYPES = ['llm', 'openai-compatible', 'anthropic', 'custom']
const UNITS = ['tokens', 'usd', 'requests']
const RESET_PERIODS = ['none', 'daily', 'weekly', 'monthly']
const POLICIES = ['priority-first', 'cheapest', 'fastest']

const nowIso = () => new Date().toISOString()

function text(value, limit = 400) {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  return trimmed.slice(0, limit)
}

function num(value, fallback = 0) {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value))
  if (!Number.isFinite(parsed)) return fallback
  return parsed
}

function int(value, fallback = 0) {
  return Math.max(0, Math.round(num(value, fallback)))
}

/** Keep fractional precision for money; token/request counters stay integers. */
function amount(unit, value, fallback = 0) {
  if (unit === 'usd') return Math.max(0, Math.round(num(value, fallback) * 1e6) / 1e6)
  return int(value, fallback)
}

function emptyState() {
  return {
    version: 1,
    providers: [],
    plans: [],
    usage: [],
    profiles: [],
    settings: { policy: 'priority-first', note: '', updatedAt: null },
    updatedAt: null,
  }
}

function normalizeRawState(raw) {
  const state = emptyState()
  if (raw === null || typeof raw !== 'object') return state
  const providers = Array.isArray(raw.providers) ? raw.providers : []
  const plans = Array.isArray(raw.plans) ? raw.plans : []
  const usage = Array.isArray(raw.usage) ? raw.usage : []
  const settings = raw.settings !== null && typeof raw.settings === 'object' ? raw.settings : {}

  for (const entry of providers) {
    if (entry === null || typeof entry !== 'object') continue
    const providerName = text(entry.name)
    if (providerName === undefined) continue
    const id = text(entry.id, 120) ?? providerName
    state.providers.push({
      id,
      name: providerName,
      type: PROVIDER_TYPES.includes(entry.type) ? entry.type : 'custom',
      baseURL: text(entry.baseURL, 500) ?? '',
      credentialRef: text(entry.credentialRef, 200) ?? '',
      models: Array.isArray(entry.models)
        ? entry.models.map((model) => text(model, 120)).filter((model) => model !== undefined).slice(0, 50)
        : [],
      enabled: entry.enabled !== false,
      priority: int(entry.priority, state.providers.length + 1),
      notes: text(entry.notes, 1000) ?? '',
      detectedFrom: text(entry.detectedFrom, 60) ?? null,
      createdAt: text(entry.createdAt, 40) ?? nowIso(),
      updatedAt: text(entry.updatedAt, 40) ?? nowIso(),
    })
  }
  for (const entry of plans) {
    if (entry === null || typeof entry !== 'object') continue
    const planName = text(entry.name)
    const providerId = text(entry.providerId, 120)
    if (planName === undefined || providerId === undefined) continue
    const id = text(entry.id, 120) ?? planName
    const unit = UNITS.includes(entry.unit) ? entry.unit : 'tokens'
    state.plans.push({
      id,
      name: planName,
      providerId,
      quota: amount(unit, entry.quota, 0),
      used: amount(unit, entry.used, 0),
      unit,
      resetPeriod: RESET_PERIODS.includes(entry.resetPeriod) ? entry.resetPeriod : 'monthly',
      resetAt: text(entry.resetAt, 40) ?? null,
      priority: int(entry.priority, state.plans.length + 1),
      enabled: entry.enabled !== false,
      notes: text(entry.notes, 1000) ?? '',
      updatedAt: text(entry.updatedAt, 40) ?? nowIso(),
    })
  }
  for (const entry of usage) {
    if (entry === null || typeof entry !== 'object') continue
    const providerId = text(entry.providerId, 120)
    if (providerId === undefined) continue
    state.usage.push({
      id: text(entry.id, 120) ?? `${nowIso()}-${Math.random().toString(36).slice(2, 8)}`,
      at: text(entry.at, 40) ?? nowIso(),
      providerId,
      planId: text(entry.planId, 120) ?? null,
      model: text(entry.model, 120) ?? '',
      inputTokens: int(entry.inputTokens, 0),
      outputTokens: int(entry.outputTokens, 0),
      cost: num(entry.cost, 0),
      note: text(entry.note, 500) ?? '',
    })
  }
  state.settings = {
    policy: POLICIES.includes(settings.policy) ? settings.policy : 'priority-first',
    note: text(settings.note, 2000) ?? '',
    updatedAt: text(settings.updatedAt, 40) ?? null,
  }
  state.profiles = normalizeProfiles(raw.profiles)
  state.updatedAt = text(raw.updatedAt, 40) ?? null
  return state
}

function readState() {
  let raw
  try {
    raw = fs.readFileSync(STATE_FILE, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyState()
    throw error
  }
  try {
    return normalizeRawState(JSON.parse(raw))
  } catch (error) {
    // Keep the unreadable file so the next commit cannot silently destroy it.
    const backup = `${STATE_FILE}.corrupt-${Date.now()}.bak`
    fs.renameSync(STATE_FILE, backup)
    console.error(`[api-hub] state file is not valid JSON; moved to ${backup}:`, error)
    return emptyState()
  }
}

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true })
  const temporary = `${STATE_FILE}.${process.pid}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  fs.renameSync(temporary, STATE_FILE)
}

function uniqueId(base, used) {
  const clean = String(base).toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-').replace(/^-+|-+$/g, '') || 'item'
  let candidate = clean
  let index = 2
  while (used.has(candidate)) {
    candidate = `${clean}-${index}`
    index += 1
  }
  return candidate
}

function planRemaining(plan) {
  if (plan.quota <= 0) return null
  return Math.max(0, plan.quota - plan.used)
}

function planExhausted(plan) {
  const remaining = planRemaining(plan)
  return remaining !== null && remaining <= 0
}

class Store {
  constructor(ctx) {
    this.ctx = ctx
    this.data = readState()
    this.revision = 0
  }

  commit() {
    this.data.updatedAt = nowIso()
    writeState(this.data)
    this.revision += 1
  }

  /** Enabled providers in priority order. */
  orderedProviders() {
    return [...this.data.providers].sort(
      (left, right) => left.priority - right.priority || left.name.localeCompare(right.name),
    )
  }

  plansFor(providerId) {
    return this.data.plans
      .filter((plan) => plan.providerId === providerId)
      .sort((left, right) => left.priority - right.priority || left.name.localeCompare(right.name))
  }

  activePlanFor(providerId) {
    return this.plansFor(providerId).find((plan) => plan.enabled && !planExhausted(plan)) ?? null
  }

  /** Every stored model profile, in display order. */
  profiles() {
    return this.data.profiles ?? []
  }

  profile(id) {
    return this.profiles().find((profile) => profile.id === id)
  }

  /** Create or update one model profile; omitted fields keep their stored value. */
  upsertProfile(input) {
    const raw = input !== null && typeof input === 'object' ? input : {}
    const requestedId = text(raw.id, 80)
    const existing = requestedId === undefined ? undefined : this.profile(requestedId)
    const name = text(raw.name, 120) ?? existing?.name
    if (name === undefined) throw new Error('upsertProfile: name is required')
    let main = existing === undefined ? null : existing.main
    if (raw.main !== undefined) {
      main = normalizeRoute(raw.main)
      if (main === null) throw new Error('upsertProfile: main.provider and main.model are required')
    }
    if (main === null) throw new Error('upsertProfile: main.provider and main.model are required')
    const used = new Set(this.profiles().map((profile) => profile.id))
    const id = existing === undefined ? uniqueId(requestedId ?? name, used) : existing.id
    let sub = existing === undefined ? null : existing.sub
    if (raw.sub === null) sub = null
    else if (raw.sub !== undefined) {
      sub = normalizeRoute(raw.sub)
      if (sub === null) {
        throw new Error('upsertProfile: sub needs both provider and model, or null to reuse the main chain')
      }
    }
    const mainFallbacks =
      raw.mainFallbacks === undefined ? (existing?.mainFallbacks ?? []) : normalizeRouteList(raw.mainFallbacks)
    const subFallbacks =
      sub === null
        ? []
        : raw.subFallbacks === undefined
          ? (existing?.subFallbacks ?? [])
          : normalizeRouteList(raw.subFallbacks)
    const bias =
      raw.subagentBias === undefined
        ? (existing?.subagentBias ?? 'normal')
        : BIAS_MODES.includes(raw.subagentBias)
          ? raw.subagentBias
          : 'normal'
    const next = {
      id,
      name,
      description: raw.description === undefined ? (existing?.description ?? '') : text(raw.description, 300) ?? '',
      main,
      mainFallbacks,
      sub,
      subFallbacks,
      subagentBias: bias,
      enabled: raw.enabled === undefined ? (existing?.enabled ?? true) : raw.enabled !== false,
      updatedAt: nowIso(),
    }
    this.data.profiles =
      existing === undefined
        ? [...this.profiles(), next]
        : this.profiles().map((profile) => (profile.id === id ? next : profile))
    this.commit()
    return next
  }

  removeProfile(id) {
    const key = text(id, 80)
    if (key === undefined) throw new Error('removeProfile: profile id is required')
    const before = this.profiles().length
    this.data.profiles = this.profiles().filter((profile) => profile.id !== key)
    const removed = this.profiles().length !== before
    if (removed) this.commit()
    return { removed, id: key }
  }

  /** Profile rows enriched for the panel and the AI overview. */
  profileViews() {
    return this.profiles().map((profile) => ({
      ...profile,
      summary: profileSummary(profile),
      chains: profileChains(profile),
    }))
  }

  /** Detect live provider routes from the Host services that exist right now. */
  detect() {
    const detected = { current: null, providers: [], configurable: [] }
    try {
      const defaults = this.ctx.get('agentDefaultModel')
      if (defaults !== undefined && typeof defaults.currentSelection === 'function') {
        detected.current = defaults.currentSelection()
      }
    } catch {
      /* optional service */
    }
    try {
      const llm = this.ctx.get('llm')
      if (llm !== undefined && typeof llm.listProviders === 'function') {
        detected.providers = llm.listProviders().map((provider) => ({ id: provider.id, name: provider.name }))
      }
      if (llm !== undefined && typeof llm.listConfigurableProviders === 'function') {
        detected.configurable = llm.listConfigurableProviders().map((provider) => ({
          provider: provider.provider,
          name: provider.displayName,
          settingsNs: provider.settingsNs,
        }))
      }
    } catch {
      /* optional service */
    }
    return detected
  }

  recommendation() {
    const providers = this.orderedProviders().filter((provider) => provider.enabled)
    for (const provider of providers) {
      const plan = this.activePlanFor(provider.id)
      if (plan !== null || this.plansFor(provider.id).length === 0) {
        const remaining = plan === null ? null : planRemaining(plan)
        return {
          providerId: provider.id,
          providerName: provider.name,
          planId: plan === null ? null : plan.id,
          planName: plan === null ? null : plan.name,
          remaining,
          reasonCode: plan === null ? 'no_plan' : 'plan_has_remaining',
          reason:
            plan === null
              ? 'highest-priority enabled provider that still has no quota plan'
              : remaining === null
                ? 'highest-priority provider with an active unlimited plan'
                : 'highest-priority provider with quota left on its active plan',
        }
      }
    }
    return null
  }

  providerView(provider) {
    const plans = this.plansFor(provider.id)
    const active = this.activePlanFor(provider.id)
    return {
      ...provider,
      planCount: plans.length,
      activePlanId: active === null ? null : active.id,
      remaining: active === null ? null : planRemaining(active),
    }
  }

  planView(plan) {
    const provider = this.data.providers.find((entry) => entry.id === plan.providerId) ?? null
    const remaining = planRemaining(plan)
    return {
      ...plan,
      providerName: provider === null ? plan.providerId : provider.name,
      remaining,
      exhausted: planExhausted(plan),
      ratio: plan.quota > 0 ? Math.min(1, plan.used / plan.quota) : null,
    }
  }

  summary() {
    const providers = this.orderedProviders()
    const enabledProviders = providers.filter((provider) => provider.enabled)
    const plans = this.data.plans
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    let inputTokens = 0
    let outputTokens = 0
    let cost = 0
    let requests = 0
    for (const entry of this.data.usage) {
      if (Date.parse(entry.at) < weekAgo) continue
      inputTokens += entry.inputTokens
      outputTokens += entry.outputTokens
      cost += entry.cost
      requests += 1
    }
    return {
      providers: providers.length,
      enabledProviders: enabledProviders.length,
      plans: plans.length,
      exhaustedPlans: plans.filter((plan) => planExhausted(plan)).length,
      nearLimitPlans: plans.filter((plan) => {
        const remaining = planRemaining(plan)
        if (remaining === null || remaining <= 0) return false
        return remaining <= plan.quota * 0.15
      }).length,
      last7d: { inputTokens, outputTokens, cost, requests },
    }
  }

  warnings() {
    const warnings = []
    for (const plan of this.data.plans) {
      if (!plan.enabled) continue
      if (planExhausted(plan)) {
        warnings.push(`plan_exhausted: ${plan.name} (${plan.providerId}) has no quota left`)
        continue
      }
      const remaining = planRemaining(plan)
      if (remaining !== null && remaining <= plan.quota * 0.15) {
        warnings.push(`plan_near_limit: ${plan.name} (${plan.providerId}) has ${remaining} left`)
      }
    }
    for (const provider of this.data.providers) {
      if (provider.enabled && this.plansFor(provider.id).length === 0) {
        warnings.push(`provider_without_plan: ${provider.name} (${provider.id})`)
      }
    }
    return warnings
  }

  buildSnapshot() {
    const providers = this.orderedProviders().map((provider) => this.providerView(provider))
    const plans = [...this.data.plans]
      .sort((left, right) => left.priority - right.priority || left.name.localeCompare(right.name))
      .map((plan) => this.planView(plan))
    const usage = [...this.data.usage]
      .sort((left, right) => Date.parse(right.at) - Date.parse(left.at))
      .slice(0, 30)
    return {
      version: this.data.version,
      stateFile: STATE_FILE,
      providers,
      plans,
      usage,
      profiles: this.profileViews(),
      settings: { ...this.data.settings },
      detected: this.detect(),
      recommendation: this.recommendation(),
      summary: this.summary(),
      warnings: this.warnings(),
      updatedAt: this.data.updatedAt,
    }
  }

  providerSave(input) {
    if (input === null || typeof input !== 'object') throw new Error('providerSave expects an object payload')
    const used = new Set(this.data.providers.map((provider) => provider.id))
    const existing =
      typeof input.id === 'string'
        ? this.data.providers.find((provider) => provider.id === input.id) ?? null
        : null
    const providerName = text(input.name)
    if (existing === null && providerName === undefined) {
      throw new Error('providerSave: name is required when creating a provider')
    }
    if (existing === null) {
      const id = typeof input.id === 'string' && input.id.trim() !== '' ? input.id.trim() : uniqueId(providerName ?? 'provider', used)
      if (used.has(id)) throw new Error(`providerSave: provider id ${JSON.stringify(id)} already exists`)
      const provider = {
        id,
        name: providerName ?? id,
        type: PROVIDER_TYPES.includes(input.type) ? input.type : 'custom',
        baseURL: text(input.baseURL, 500) ?? '',
        credentialRef: text(input.credentialRef, 200) ?? '',
        models: Array.isArray(input.models)
          ? input.models.map((model) => text(model, 120)).filter((model) => model !== undefined).slice(0, 50)
          : [],
        enabled: input.enabled !== false,
        priority: int(input.priority, this.data.providers.length + 1),
        notes: text(input.notes, 1000) ?? '',
        detectedFrom: text(input.detectedFrom, 60) ?? null,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }
      this.data.providers.push(provider)
      this.renumberProviders()
      this.commit()
      return this.providerView(this.data.providers.find((entry) => entry.id === provider.id))
    }
    if (providerName !== undefined) existing.name = providerName
    if (typeof input.type === 'string') {
      if (!PROVIDER_TYPES.includes(input.type)) throw new Error(`providerSave: unknown type ${JSON.stringify(input.type)}`)
      existing.type = input.type
    }
    if (typeof input.baseURL === 'string') existing.baseURL = text(input.baseURL, 500) ?? ''
    if (typeof input.credentialRef === 'string') existing.credentialRef = text(input.credentialRef, 200) ?? ''
    if (Array.isArray(input.models)) {
      existing.models = input.models
        .map((model) => text(model, 120))
        .filter((model) => model !== undefined)
        .slice(0, 50)
    }
    if (typeof input.enabled === 'boolean') existing.enabled = input.enabled
    if (input.priority !== undefined) existing.priority = int(input.priority, existing.priority)
    if (typeof input.notes === 'string') existing.notes = text(input.notes, 1000) ?? ''
    existing.updatedAt = nowIso()
    this.renumberProviders()
    this.commit()
    return this.providerView(existing)
  }

  providerRemove(input) {
    const id = text(input?.id, 120)
    if (id === undefined) throw new Error('providerRemove: id is required')
    const index = this.data.providers.findIndex((provider) => provider.id === id)
    if (index === -1) throw new Error(`providerRemove: no provider ${JSON.stringify(id)}`)
    const plans = this.plansFor(id)
    if (plans.length > 0 && input?.cascade !== true) {
      throw new Error(
        `providerRemove: provider ${JSON.stringify(id)} still has ${plans.length} plan(s); pass cascade=true to remove them together`,
      )
    }
    this.data.providers.splice(index, 1)
    this.data.plans = this.data.plans.filter((plan) => plan.providerId !== id)
    this.renumberProviders()
    this.renumberPlans()
    this.commit()
    return { id, deleted: true, removedPlans: plans.length }
  }

  renumberProviders() {
    this.data.providers.sort((left, right) => left.priority - right.priority || left.name.localeCompare(right.name))
    this.data.providers.forEach((provider, index) => {
      provider.priority = index + 1
    })
  }

  renumberPlans() {
    this.data.plans.sort((left, right) => left.priority - right.priority || left.name.localeCompare(right.name))
    this.data.plans.forEach((plan, index) => {
      plan.priority = index + 1
    })
  }

  prioritySet(input) {
    if (!Array.isArray(input?.ids)) throw new Error('prioritySet: ids must be an array of provider ids')
    const order = []
    const seen = new Set()
    for (const value of input.ids) {
      const id = text(value, 120)
      if (id === undefined || seen.has(id)) continue
      seen.add(id)
      order.push(id)
    }
    const known = new Set(this.data.providers.map((provider) => provider.id))
    for (const id of order) {
      if (!known.has(id)) throw new Error(`prioritySet: unknown provider ${JSON.stringify(id)}`)
    }
    const rest = this.orderedProviders().filter((provider) => !order.includes(provider.id))
    this.data.providers = [...order.map((id) => this.data.providers.find((provider) => provider.id === id)), ...rest]
    this.data.providers.forEach((provider, index) => {
      provider.priority = index + 1
    })
    this.commit()
    return this.orderedProviders().map((provider) => ({ id: provider.id, name: provider.name, priority: provider.priority }))
  }

  planSave(input) {
    if (input === null || typeof input !== 'object') throw new Error('planSave expects an object payload')
    const existing =
      typeof input.id === 'string' ? this.data.plans.find((plan) => plan.id === input.id) ?? null : null
    if (existing === null) {
      const provId = text(input.providerId, 120)
      if (provId === undefined) throw new Error('planSave: providerId is required when creating a plan')
      if (!this.data.providers.some((provider) => provider.id === provId)) {
        throw new Error(`planSave: unknown provider ${JSON.stringify(provId)}`)
      }
      const planName = text(input.name)
      if (planName === undefined) throw new Error('planSave: name is required when creating a plan')
      const used = new Set(this.data.plans.map((plan) => plan.id))
      const id = typeof input.id === 'string' && input.id.trim() !== '' ? input.id.trim() : uniqueId(planName, used)
      const unit = UNITS.includes(input.unit) ? input.unit : 'tokens'
      const plan = {
        id,
        name: planName,
        providerId: provId,
        quota: amount(unit, input.quota, 0),
        used: amount(unit, input.used, 0),
        unit,
        resetPeriod: RESET_PERIODS.includes(input.resetPeriod) ? input.resetPeriod : 'monthly',
        resetAt: text(input.resetAt, 40) ?? null,
        priority: int(input.priority, this.plansFor(provId).length + 1),
        enabled: input.enabled !== false,
        notes: text(input.notes, 1000) ?? '',
        updatedAt: nowIso(),
      }
      this.data.plans.push(plan)
      this.renumberPlans()
      this.commit()
      return this.planView(this.data.plans.find((entry) => entry.id === plan.id))
    }
    if (typeof input.name === 'string') {
      const planName = text(input.name)
      if (planName === undefined) throw new Error('planSave: name cannot be empty')
      existing.name = planName
    }
    if (typeof input.providerId === 'string') {
      const provId = text(input.providerId, 120)
      if (provId === undefined || !this.data.providers.some((provider) => provider.id === provId)) {
        throw new Error(`planSave: unknown provider ${JSON.stringify(input.providerId)}`)
      }
      existing.providerId = provId
    }
    if (typeof input.unit === 'string') {
      if (!UNITS.includes(input.unit)) throw new Error(`planSave: unknown unit ${JSON.stringify(input.unit)}`)
      existing.unit = input.unit
    }
    if (input.quota !== undefined) existing.quota = amount(existing.unit, input.quota, existing.quota)
    if (input.used !== undefined) existing.used = amount(existing.unit, input.used, existing.used)
    if (typeof input.resetPeriod === 'string') {
      if (!RESET_PERIODS.includes(input.resetPeriod)) {
        throw new Error(`planSave: unknown resetPeriod ${JSON.stringify(input.resetPeriod)}`)
      }
      existing.resetPeriod = input.resetPeriod
    }
    if (input.resetAt !== undefined) existing.resetAt = text(input.resetAt, 40) ?? null
    if (input.priority !== undefined) existing.priority = int(input.priority, existing.priority)
    if (typeof input.enabled === 'boolean') existing.enabled = input.enabled
    if (typeof input.notes === 'string') existing.notes = text(input.notes, 1000) ?? ''
    existing.updatedAt = nowIso()
    this.renumberPlans()
    this.commit()
    return this.planView(existing)
  }

  planRemove(input) {
    const id = text(input?.id, 120)
    if (id === undefined) throw new Error('planRemove: id is required')
    const index = this.data.plans.findIndex((plan) => plan.id === id)
    if (index === -1) throw new Error(`planRemove: no plan ${JSON.stringify(id)}`)
    this.data.plans.splice(index, 1)
    this.renumberPlans()
    this.commit()
    return { id, deleted: true }
  }

  usageRecord(input) {
    if (input === null || typeof input !== 'object') throw new Error('usageRecord expects an object payload')
    const providerId = text(input.providerId, 120)
    if (providerId === undefined) throw new Error('usageRecord: providerId is required')
    const provider = this.data.providers.find((entry) => entry.id === providerId)
    if (provider === undefined) throw new Error(`usageRecord: unknown provider ${JSON.stringify(providerId)}`)
    const planId = text(input.planId, 120)
    const plan = planId === undefined
      ? this.activePlanFor(providerId)
      : this.data.plans.find((candidate) => candidate.id === planId && candidate.providerId === providerId) ?? null
    if (planId !== undefined && plan === null) {
      if (this.data.plans.some((candidate) => candidate.id === planId)) {
        throw new Error(`usageRecord: plan ${JSON.stringify(planId)} does not belong to provider ${JSON.stringify(providerId)}`)
      }
      throw new Error(`usageRecord: unknown plan ${JSON.stringify(planId)}`)
    }
    const inputTokens = int(input.inputTokens, 0)
    const outputTokens = int(input.outputTokens, 0)
    const cost = num(input.cost, 0)
    const entry = {
      id: `${nowIso()}-${Math.random().toString(36).slice(2, 8)}`,
      at: text(input.at, 40) ?? nowIso(),
      providerId,
      planId: plan?.id ?? null,
      model: text(input.model, 120) ?? '',
      inputTokens,
      outputTokens,
      cost,
      note: text(input.note, 500) ?? '',
    }
    this.data.usage.push(entry)
    if (this.data.usage.length > USAGE_LIMIT) {
      this.data.usage = this.data.usage.slice(this.data.usage.length - USAGE_LIMIT)
    }
    if (plan !== null) {
      if (plan.unit === 'tokens') plan.used += inputTokens + outputTokens
      else if (plan.unit === 'usd') plan.used = Math.round((plan.used + cost) * 1e6) / 1e6
      else plan.used += 1
      plan.updatedAt = nowIso()
    }
    this.commit()
    return {
      entry,
      plan: plan === null ? null : this.planView(plan),
    }
  }

  usageReset(input) {
    const planId = text(input?.planId, 120)
    if (planId === undefined) {
      this.data.plans.forEach((plan) => {
        plan.used = 0
        plan.updatedAt = nowIso()
      })
      this.commit()
      return { reset: this.data.plans.length }
    }
    const plan = this.data.plans.find((entry) => entry.id === planId)
    if (plan === undefined) throw new Error(`usageReset: unknown plan ${JSON.stringify(planId)}`)
    plan.used = 0
    plan.updatedAt = nowIso()
    this.commit()
    return { reset: 1, plan: this.planView(plan) }
  }

  policySet(input) {
    if (input !== null && typeof input === 'object') {
      if (typeof input.policy === 'string') {
        if (!POLICIES.includes(input.policy)) throw new Error(`policySet: unknown policy ${JSON.stringify(input.policy)}`)
        this.data.settings.policy = input.policy
      }
      if (typeof input.note === 'string') this.data.settings.note = text(input.note, 2000) ?? ''
    }
    this.data.settings.updatedAt = nowIso()
    this.commit()
    return { settings: { ...this.data.settings } }
  }

  importDetected() {
    const detected = this.detect()
    const used = new Set(this.data.providers.map((provider) => provider.id))
    const added = []
    for (const provider of detected.providers) {
      if (typeof provider.id !== 'string' || provider.id === '') continue
      if (used.has(provider.id)) continue
      this.data.providers.push({
        id: provider.id,
        name: typeof provider.name === 'string' && provider.name !== '' ? provider.name : provider.id,
        type: 'llm',
        baseURL: '',
        credentialRef: '',
        models: [],
        enabled: true,
        priority: this.data.providers.length + 1,
        notes: 'Auto-detected from the running LLM runtime.',
        detectedFrom: 'llm',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      })
      used.add(provider.id)
      added.push(provider)
    }
    if (added.length > 0) {
      this.renumberProviders()
      this.commit()
    }
    return { added, detected: detected.providers }
  }

  async selectDefault(input) {
    const provider = text(input?.provider, 120)
    if (provider === undefined) throw new Error('selectDefault: provider is required')
    const defaults = this.ctx.get('agentDefaultModel')
    if (defaults === undefined || typeof defaults.saveSelection !== 'function') {
      throw new Error('selectDefault: the agentDefaultModel service is not available')
    }
    const current = typeof defaults.currentSelection === 'function' ? defaults.currentSelection() : {}
    const model = text(input.model, 200) ?? current.model
    if (model === undefined || model === null) throw new Error('selectDefault: model is required')
    const next = { ...current, provider, model }
    // Keep the current reasoning effort only when the target model actually
    // offers it; hand-declared custom models usually do not reason at all.
    if (next.reasoningEffort !== undefined) {
      const llm = this.ctx.get('llm')
      let supported = true
      if (llm !== undefined && typeof llm.resolveCallConfig === 'function') {
        try {
          const resolved = await llm.resolveCallConfig({
            provider,
            model,
            reasoningEffort: next.reasoningEffort,
          })
          if (resolved?.reasoningEffort === undefined) delete next.reasoningEffort
          else next.reasoningEffort = resolved.reasoningEffort
        } catch {
          supported = false
        }
      }
      if (!supported) delete next.reasoningEffort
    }
    await defaults.saveSelection(next)
    return { selection: next }
  }
}

/** Passthrough codec: the Gateway only needs `create().parse`. */
function strictCodec() {
  return {
    mode: 'strict',
    typeSymbol: 'json',
    create: () => ({ parse: (value) => value }),
  }
}

const RPC_METHODS = [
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
  'listModels',
]

function typertManifest() {
  return {
    package: PKG,
    face: 'host',
    schemas: [],
    model: { services: [], events: [], objects: [] },
    invocations: RPC_METHODS.map((method) => ({
      id: `${RPC_NAMESPACE}/${method}`,
      service: RPC_NAMESPACE,
      namespace: RPC_NAMESPACE,
      method,
      invocation: { kind: 'direct' },
      parameters:
        method === 'snapshot' || method === 'importDetected'
          ? []
          : [{ name: 'payload', wire: 'payload', source: 'json', codec: strictCodec() }],
      result: { mode: 'strict', typeSymbol: 'json', create: () => ({ parse: (value) => value }) },
    })),
  }
}

/** Host service consumed by the Gateway under the `apiHub` namespace. */
class ApiHubService extends TypertRemoteService {
  constructor(ctx, config) {
    super(ctx, RPC_NAMESPACE)
    this.store = config.store
  }

  snapshot() {
    return this.store.buildSnapshot()
  }

  providerSave(payload) {
    return this.store.providerSave(payload)
  }

  providerRemove(payload) {
    return this.store.providerRemove(payload)
  }

  planSave(payload) {
    return this.store.planSave(payload)
  }

  planRemove(payload) {
    return this.store.planRemove(payload)
  }

  prioritySet(payload) {
    return this.store.prioritySet(payload)
  }

  usageRecord(payload) {
    return this.store.usageRecord(payload)
  }

  usageReset(payload) {
    return this.store.usageReset(payload)
  }

  policySet(payload) {
    return this.store.policySet(payload)
  }

  importDetected() {
    return this.store.importDetected()
  }

  selectDefault(payload) {
    return this.store.selectDefault(payload)
  }

  profileSave(payload) {
    return this.store.upsertProfile(payload)
  }

  profileRemove(payload) {
    return this.store.removeProfile(payload?.id)
  }

  async listModels(payload) {
    const provider = String(payload?.provider ?? '')
    const llm = this.ctx.get('llm')
    if (!llm) throw new Error('api-hub: the llm service is not available')
    const models = await llm.listModels(provider)
    return {
      provider,
      models: (models ?? []).map((model) => ({
        id: model.id,
        name: model.name ?? model.id,
        ...(model.description === undefined ? {} : { description: model.description }),
      })),
    }
  }
}

const OUTPUT = {
  schema: { type: 'json' },
  render: (args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

function failure(ctx, label, error) {
  ctx.logger?.warn?.(`api-hub: ${label} failed: ${error instanceof Error ? error.message : String(error)}`)
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
  }
}

const PROVIDER_TYPE_ENUM = [...PROVIDER_TYPES]
const UNIT_ENUM = [...UNITS]
const PERIOD_ENUM = [...RESET_PERIODS]
const POLICY_ENUM = [...POLICIES]

function registerTools(ctx, store) {
  ctx.tools.register(
    defineTool({
      name: 'api_hub_overview',
      description: [
        'Read the whole API Hub catalog: providers in priority order, their token plans and remaining quota,',
        'recent token usage, current default model, live providers detected by the Harness, and the recommended',
        'provider/plan to use right now. Call this before choosing an API or reporting quota status.',
      ].join(' '),
      parameters: {},
      output: OUTPUT,
      async execute() {
        try {
          const snapshot = store.buildSnapshot()
          return {
            ...snapshot,
            guidance: {
              policy: snapshot.settings.policy,
              note: snapshot.settings.note,
              rule:
                'Skip disabled providers. An enabled provider is eligible if it has no configured plans or has ' +
                'an enabled plan with quota remaining or unlimited quota (quota=0). The recommendation uses ' +
                'ascending provider and plan priority among eligible options. When recommendation is null, ' +
                'no provider is eligible. Record actual calls with api_hub_usage_record and only specify a ' +
                'planId that belongs to the provider that served the call.',
            },
          }
        } catch (error) {
          return failure(ctx, 'api_hub_overview', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_provider_upsert',
      description:
        'Create or update one API provider in the API Hub. Omit id to create; pass an existing id to change only ' +
        'the supplied fields. Never pass API keys — use credentialRef with the name of the credential entry instead.',
      parameters: {
        id: { type: 'string', description: 'Existing provider id; omit to create a new one.' },
        name: { type: 'string', description: 'Display name, required when creating.' },
        type: {
          type: 'string',
          enum: PROVIDER_TYPE_ENUM,
          description: 'Provider kind: llm (registered LLM route), openai-compatible, anthropic, or custom.',
        },
        baseURL: { type: 'string', description: 'Base URL of the API endpoint.' },
        credentialRef: { type: 'string', description: 'Credential reference name, never the secret itself.' },
        models: {
          type: 'array',
          items: { type: 'string' },
          description: 'Model ids available through this provider.',
        },
        enabled: { type: 'boolean', description: 'Whether the provider may be selected.' },
        priority: { type: 'integer', description: 'Lower number means higher priority.' },
        notes: { type: 'string', description: 'Free-form notes (quota rules, contacts, limits).' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, provider: store.providerSave(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_provider_upsert', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_provider_remove',
      description: 'Remove one API provider. Refuses while plans still reference it unless cascade=true is passed.',
      parameters: {
        id: { type: 'string', required: true, description: 'Provider id to remove.' },
        cascade: {
          type: 'boolean',
          description: 'Also remove the provider’s token plans (default false).',
        },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.providerRemove(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_provider_remove', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_priority_set',
      description:
        'Replace the full provider priority order. Pass every wanted provider id in the desired order (highest ' +
        'priority first); providers not listed keep their relative order after the listed ones.',
      parameters: {
        ids: {
          type: 'array',
          items: { type: 'string' },
          required: true,
          description: 'Provider ids in the desired priority order.',
        },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, order: store.prioritySet(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_priority_set', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_profile_upsert',
      description:
        'Create or update one model profile (套餐): a main planning chain plus a subagent chain, both with ordered ' +
        'fallbacks. Updating an existing profile only changes the fields you supply; mainProvider/mainModel are ' +
        'required when creating, and omit all sub fields to keep the current sub chain (pass reuseMainChain=true ' +
        'to drop it). Profiles show up in every conversation’s model picker under the “API 中枢 · 套餐” provider; ' +
        'selecting one routes the main agent through main then mainFallbacks, and delegated subagents through sub ' +
        'then subFallbacks. Use api_hub_overview (detected.providers) for real route ids such as ecust or scnet.',
      parameters: {
        id: { type: 'string', description: 'Existing profile id; omit to create.' },
        name: { type: 'string', description: 'Display name, required when creating.' },
        description: { type: 'string', description: 'Optional note shown in the model picker and panel.' },
        mainProvider: {
          type: 'string',
          description: 'LLM route id of the main model; required when creating, omit to keep the current one.',
        },
        mainModel: { type: 'string', description: 'Main model id; required when creating, omit to keep the current one.' },
        mainReasoningEffort: { type: 'string', description: 'Optional reasoning effort for the main model.' },
        mainFallbacks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ordered fallback routes as “provider/model” strings, tried when the main model fails.',
        },
        subProvider: {
          type: 'string',
          description: 'LLM route id for delegated subagents; on update omit all sub fields to keep the current sub chain.',
        },
        subModel: { type: 'string', description: 'Subagent model id.' },
        subReasoningEffort: { type: 'string', description: 'Optional reasoning effort for the subagent model.' },
        reuseMainChain: {
          type: 'boolean',
          description: 'Set true to drop the subagent chain and let subagents reuse the main chain.',
        },
        subFallbacks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ordered subagent fallback routes as “provider/model” strings.',
        },
        subagentBias: {
          type: 'string',
          enum: [...BIAS_MODES],
          description: 'How strongly the main model is nudged to delegate work to subagents.',
        },
        enabled: { type: 'boolean', description: 'Whether the profile appears in the model picker.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          const parseList = (value) =>
            (Array.isArray(value) ? value : []).map(parseRoutePair).filter((route) => route !== null)
          const payload = {}
          if (args.id !== undefined) payload.id = args.id
          if (args.name !== undefined) payload.name = args.name
          if (args.description !== undefined) payload.description = args.description
          const existing = args.id === undefined ? undefined : store.profile(String(args.id))
          const mergeRoute = (base, provider, model, effort) => {
            const next = {
              provider: provider ?? base?.provider,
              model: model ?? base?.model,
            }
            const nextEffort = effort ?? base?.reasoningEffort
            if (nextEffort !== undefined) next.reasoningEffort = nextEffort
            return next
          }
          if (
            args.mainProvider !== undefined ||
            args.mainModel !== undefined ||
            args.mainReasoningEffort !== undefined
          ) {
            payload.main = mergeRoute(existing?.main, args.mainProvider, args.mainModel, args.mainReasoningEffort)
          }
          if (args.mainFallbacks !== undefined) payload.mainFallbacks = parseList(args.mainFallbacks)
          if (args.reuseMainChain === true) {
            payload.sub = null
          } else if (
            args.subProvider !== undefined ||
            args.subModel !== undefined ||
            args.subReasoningEffort !== undefined
          ) {
            payload.sub = mergeRoute(existing?.sub, args.subProvider, args.subModel, args.subReasoningEffort)
          }
          if (args.subFallbacks !== undefined) payload.subFallbacks = parseList(args.subFallbacks)
          if (args.subagentBias !== undefined) payload.subagentBias = args.subagentBias
          if (args.enabled !== undefined) payload.enabled = args.enabled
          return { ok: true, profile: store.upsertProfile(payload) }
        } catch (error) {
          return failure(ctx, 'api_hub_profile_upsert', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_profile_remove',
      description:
        'Remove one model profile. Conversations whose model selection still points at this profile are not switched ' +
        'automatically and will fail on their next request until another model is picked.',
      parameters: {
        id: { type: 'string', required: true, description: 'Profile id to remove.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.removeProfile(args.id) }
        } catch (error) {
          return failure(ctx, 'api_hub_profile_remove', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_list_models',
      description:
        'List the model ids a live LLM route currently advertises. Use this before writing a model profile so the ' +
        'provider/model pair really exists — some connectors (for example Qoder) expose catalog keys that differ ' +
        'from the display names shown in the model picker.',
      parameters: {
        provider: {
          type: 'string',
          required: true,
          description: 'LLM route id such as qoder, tencent, deepseek-account, or scnet.',
        },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          const llm = ctx.get('llm')
          if (!llm) throw new Error('the llm service is not available')
          const models = await llm.listModels(args.provider)
          return {
            ok: true,
            provider: args.provider,
            models: (models ?? []).map((model) => ({ id: model.id, name: model.name ?? model.id })),
          }
        } catch (error) {
          return failure(ctx, 'api_hub_list_models', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_plan_upsert',
      description:
        'Create or update a token plan (quota bucket) attached to a provider. quota=0 means unlimited; used is ' +
        'the consumed amount in the chosen unit. Omit id to create; pass an id to change only supplied fields.',
      parameters: {
        id: { type: 'string', description: 'Existing plan id; omit to create.' },
        name: { type: 'string', description: 'Plan display name, required when creating.' },
        providerId: { type: 'string', description: 'Owning provider id, required when creating.' },
        quota: { type: 'number', description: 'Total quota in the plan unit (decimals allowed for usd); 0 means unlimited.' },
        used: { type: 'number', description: 'Already consumed amount in the plan unit (decimals allowed for usd).' },
        unit: { type: 'string', enum: UNIT_ENUM, description: 'tokens, usd, or requests.' },
        resetPeriod: {
          type: 'string',
          enum: PERIOD_ENUM,
          description: 'How often the quota resets: none, daily, weekly, monthly.',
        },
        resetAt: { type: 'string', description: 'Optional ISO timestamp of the next reset.' },
        priority: { type: 'integer', description: 'Lower number means this plan is tried first.' },
        enabled: { type: 'boolean', description: 'Whether this plan may be selected.' },
        notes: { type: 'string', description: 'Free-form notes.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, plan: store.planSave(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_plan_upsert', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_plan_remove',
      description: 'Remove one token plan from the API Hub.',
      parameters: {
        id: { type: 'string', required: true, description: 'Plan id to remove.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.planRemove(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_plan_remove', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_usage_record',
      description:
        'Record one real API call in the API Hub. Without planId, the provider’s active plan is chosen ' +
        'automatically when available. The matched plan’s used counter is increased in its own unit.',
      parameters: {
        providerId: { type: 'string', required: true, description: 'Provider id that served the call.' },
        planId: { type: 'string', description: 'Optional plan id belonging to providerId. Omit to use its active plan when available.' },
        model: { type: 'string', description: 'Model id used for the call.' },
        inputTokens: { type: 'integer', description: 'Prompt/input tokens consumed.' },
        outputTokens: { type: 'integer', description: 'Completion/output tokens produced.' },
        cost: { type: 'number', description: 'Cost in USD when the plan unit is usd.' },
        note: { type: 'string', description: 'Optional note about the call.' },
        at: { type: 'string', description: 'Optional ISO timestamp; defaults to now.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.usageRecord(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_usage_record', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_usage_reset',
      description:
        'Reset consumed counters to zero: one plan when planId is given, otherwise every plan (use at the start ' +
        'of a new billing period). Usage history entries are kept.',
      parameters: {
        planId: { type: 'string', description: 'Optional plan id; omit to reset every plan.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.usageReset(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_usage_reset', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_policy_set',
      description:
        'Set the provider selection policy the AI must follow (priority-first, cheapest, or fastest) and/or a ' +
        'free-form note with extra selection rules.',
      parameters: {
        policy: { type: 'string', enum: POLICY_ENUM, description: 'Selection policy.' },
        note: { type: 'string', description: 'Free-form rules for choosing providers or plans.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...store.policySet(args) }
        } catch (error) {
          return failure(ctx, 'api_hub_policy_set', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_import_detected',
      description:
        'Import every LLM provider route currently registered in the running Harness into the API Hub as an ' +
        'enabled provider (existing ids are skipped). Use this to adopt all connected APIs at once.',
      parameters: {},
      output: OUTPUT,
      async execute() {
        try {
          return { ok: true, ...store.importDetected() }
        } catch (error) {
          return failure(ctx, 'api_hub_import_detected', error)
        }
      },
    }),
  )

  ctx.tools.register(
    defineTool({
      name: 'api_hub_select_default',
      description:
        'Change the Harness default model selection to a provider/model pair (for example after re-ordering ' +
        'priorities). Requires the agentDefaultModel service; returns the saved selection.',
      parameters: {
        provider: { type: 'string', required: true, description: 'Provider route id to select.' },
        model: { type: 'string', description: 'Model id; omit to keep the current model.' },
      },
      output: OUTPUT,
      async execute(args) {
        try {
          return { ok: true, ...(await store.selectDefault(args)) }
        } catch (error) {
          return failure(ctx, 'api_hub_select_default', error)
        }
      },
    }),
  )
}

function chainText(routes) {
  if (routes.length === 0) return '（无）'
  return routes.map((route) => `${route.provider}/${route.model}`).join(' → ')
}

function biasText(bias) {
  if (bias === 'high') {
    return '**高**：只要任务能拆成几个相对独立的子任务（检索、批量改动、跑测试、交叉复核、多方案比较），就优先用 subagent / subagent_fork 拆出去并行执行；主线程负责规划、汇总和关键决策。委派时写清楚背景、目标与验收标准。'
  }
  if (bias === 'low' || bias === 'off') {
    return '**低**：不要主动委派子 agent；只有需要隔离上下文或明确要求并行时才使用。'
  }
  return '**中**：适合并行或需要独立验证的工作可以委派给 subagent，其余工作自己完成。'
}

function profilePromptText(profile) {
  if (profile.subagentBias === 'off') return ''
  const rules = profile.subagentBias === 'high'
    ? [
        '## 委派',
        '可拆分的任务（检索、实现、验证、多方案对比）优先用 subagent / subagent_fork 并行，不要串行做完再汇报。',
        '子 agent 的模型已自动配置，不要指定 provider/model。',
      ]
    : ['## 委派', '任务较大时可以拆给 subagent；子 agent 的模型已自动配置，不要指定 provider/model。']
  return rules.join('\n')
}

/**
 * Inject a per-Session prompt section while the Session's model selection is one
 * of our profiles: it explains the active chains and how strongly to delegate.
 */
function registerProfilePrompt(ctx, store) {
  ctx.inject(['systemPrompt', 'sessionProjections'], (scope) => {
    scope.effect(
      () =>
        scope.systemPrompt.section({
          name: 'api-hub:model-profile',
          order: scope.systemPrompt.getSectionOrder('TEAM_POLICY'),
          text: (assembly) => {
            try {
              const session = assembly?.agent?.session
              if (session == null) return ''
              const state = scope.sessionProjections.stateOf(session, 'modelSelection')
              const effective = state == null ? null : (state.pending ?? state.lastUsed)
              if (effective == null || effective.provider !== PROFILE_PROVIDER) return ''
              const profile = store.profile(effective.model)
              if (!profile?.enabled) return ''
              return profilePromptText(profile)
            } catch {
              return ''
            }
          },
        }),
      'api-hub: model profile prompt section',
    )
  })
}

/** Plugin entry registered by the bundle patch row. */
export function apply(ctx) {
  const store = new Store(ctx)
  ctx.effect(() => ctx.typert.register(typertManifest()), 'api-hub: typert manifest')
  ctx.plugin(ApiHubService, { store })
  ctx.effect(
    () => {
      const handle = ctx.llm.registerAdapter([PROFILE_PROVIDER], new ProfileRouterAdapter(ctx, store))
      return () => handle()
    },
    'api-hub: model-profile router adapter',
  )
  registerTools(ctx, store)
  registerProfilePrompt(ctx, store)
}

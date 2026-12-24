'use client'

import { memo, useState, useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import type { AIModel } from '@/types/poker'
import { AI_META, AI_META_LIST } from '@/lib/aiMeta'
import { ModelLogo } from '@/components/lobby/ModelLogo'
import { maxAIsFor } from '@/components/lobby/lobbySetup'
import { PROVIDERS, OPENROUTER_KEYS_URL, type ProviderId, type ProviderConfigDTO, type KeyVia } from '@/lib/aiProviders/catalog'

export { ModelLogo }

const inputCls =
  'w-full rounded-lg px-3 py-2.5 font-game text-[13px] text-white/90 panel-inset ' +
  'placeholder:text-white/50 focus:outline-none focus:border-[#FFD700]/40 transition-colors duration-200'

function Spinner({ dark = false }: { dark?: boolean }) {
  return <span className={`inline-block w-3.5 h-3.5 border-2 rounded-full animate-spin align-middle ${dark ? 'border-[#1a0a2e]/25 border-t-[#1a0a2e]/80' : 'border-white/20 border-t-white/70'}`} />
}

function Radio({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={`shrink-0 grid place-items-center w-[18px] h-[18px] rounded-full border-2 transition-colors ${on ? 'border-[#FFD700]' : 'border-white/35'}`}>
      <span className={`w-2 h-2 rounded-full bg-[#FFD700] transition-transform ${on ? 'scale-100' : 'scale-0'}`} />
    </span>
  )
}

function Logo({ id, active }: { id: AIModel; active: boolean }) {
  const color = AI_META[id].color
  return (
    <span
      className="relative grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border transition-colors"
      style={{ color, borderColor: `${color}${active ? 'aa' : '40'}`, background: `${color}1c` }}
    >
      <ModelLogo id={id} />
    </span>
  )
}

function modelName(id: AIModel, cfg?: ProviderConfigDTO): string {
  if (!cfg?.model) return ''
  return PROVIDERS[id as ProviderId].models.find(m => m.id === cfg.model || m.orId === cfg.model)?.label ?? cfg.model.split('/').pop()!
}

type KeyStatus = 'none' | 'unverified' | 'valid' | 'invalid'

function keyStatus(cfg?: ProviderConfigDTO): KeyStatus {
  if (!cfg) return 'none'
  return cfg.status === 'valid' ? 'valid' : cfg.status === 'invalid' ? 'invalid' : 'unverified'
}

function ConfigPanel({
  id, cfg, customConfigs = [], onSaved, onReady, onDeleted,
}: {
  id:      AIModel
  cfg?:    ProviderConfigDTO
  customConfigs?: ProviderConfigDTO[]
  onSaved: (c: ProviderConfigDTO) => void
  onReady: (id: AIModel) => boolean
  onDeleted?: (slot: number) => void
}) {
  const info = PROVIDERS[id as ProviderId]
  const canUseOpenRouter = info.playable && !info.isCustom && info.id !== 'openrouter' && info.id !== 'ollama'

  const [via, setVia]                 = useState<KeyVia>(cfg?.via ?? 'official')
  const [slot, setSlot]               = useState(cfg?.slot ?? 0)
  const [apiKey, setApiKey]           = useState('')
  const [showKey, setShowKey]         = useState(false)
  const [keyFocused, setKeyFocused]   = useState(false)
  const [model, setModel]             = useState(() => {
    if (cfg) return info.models.find(m => m.id === cfg.model || m.orId === cfg.model)?.id ?? ''
    return info.models[0]?.id ?? ''
  })
  const [customModel, setCustomModel] = useState(info.isCustom ? cfg?.model ?? '' : '')
  const [customRow, setCustomRow]     = useState(info.models.length === 0)
  const [baseUrl, setBaseUrl]         = useState(cfg?.baseUrl ?? info.baseUrl ?? '')
  const [customName, setCustomName]   = useState(cfg?.customName ?? '')
  const [busy, setBusy]               = useState<'save' | 'test' | 'model' | null>(null)
  const [msg, setMsg]                 = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)

  const aliveRef = useRef(true)
  useEffect(() => () => { aliveRef.current = false }, [])

  const [seenCfgModel, setSeenCfgModel] = useState(cfg?.model)
  if (cfg?.model !== seenCfgModel) {
    setSeenCfgModel(cfg?.model)
    if (cfg?.model) {
      const row = info.models.find(m => m.id === cfg.model || m.orId === cfg.model)
      setCustomRow(info.models.length === 0)
      setModel(row?.id ?? '')
      setCustomModel(info.models.length === 0 ? cfg.model : '')
    }
  }

  const wireModelId = (rowId: string): string => {
    if (via !== 'openrouter') return rowId
    const row = info.models.find(m => m.id === rowId)
    return row?.orId ?? rowId
  }
  const rows = via === 'openrouter' ? info.models.filter(m => m.orId) : info.models

  function switchVia(v: KeyVia) {
    if (busy) return
    setVia(v); setMsg(null)
    const current = info.models.find(m => m.id === model)
    if (!current || (v === 'openrouter' && !current.orId)) {
      setModel((v === 'openrouter' ? info.models.find(m => m.orId) : info.models[0])?.id ?? '')
    }
  }

  const savedCustom = Boolean(cfg && !info.isCustom && !info.models.some(m => m.id === cfg.model || m.orId === cfg.model))
  const activeModel = customRow ? customModel.trim() : model ? wireModelId(model) : cfg?.model ?? ''

  async function api(path: string, init: RequestInit) {
    const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init })
    const data = await res.json().catch(() => ({} as Record<string, unknown>))
    return { ok: res.ok, data: data as Record<string, unknown> }
  }

  async function saveModel(nextModel: string) {
    if (!cfg || !nextModel || busy) return
    setBusy('model'); setMsg(null)
    const { ok, data } = await api('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify({
        provider: id, model: nextModel, via, slot,
        baseUrl: info.allowsBaseUrl ? (baseUrl.trim() || undefined) : undefined,
        customName: info.isCustom ? (customName.trim() || undefined) : undefined,
      }),
    })
    setBusy(null)
    if (ok) {
      onSaved(data.config as unknown as ProviderConfigDTO)
      setMsg({ text: 'Model saved', kind: 'ok' })
      setTimeout(() => setMsg(m => m?.text === 'Model saved' ? null : m), 1800)
    } else {
      setMsg({ text: String(data.error ?? 'Could not save model'), kind: 'err' })
    }
  }

  function pickModel(m: string) {
    if (busy) return
    setCustomRow(false)
    setModel(m)
    if (cfg) void saveModel(wireModelId(m))
  }

  async function saveKey() {
    if (!activeModel) return setMsg({ text: 'Choose a model first', kind: 'err' })
    if (!cfg && !apiKey.trim() && info.requiresKey) return setMsg({ text: 'Paste your API key', kind: 'err' })
    if (info.isCustom && !baseUrl.trim()) return setMsg({ text: 'Base URL is required', kind: 'err' })

    setBusy('save'); setMsg(null)
    const { ok, data } = await api('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify({
        provider: id, via, slot,
        apiKey: apiKey.trim() || undefined,
        model: activeModel,
        baseUrl: info.allowsBaseUrl ? (baseUrl.trim() || undefined) : undefined,
        customName: info.isCustom ? (customName.trim() || undefined) : undefined,
        makeActive: info.isCustom || undefined,
      }),
    })
    if (!ok) {
      setBusy(null)
      return setMsg({ text: String(data.error ?? 'Save failed'), kind: 'err' })
    }
    onSaved(data.config as unknown as ProviderConfigDTO)
    setApiKey('')

    setBusy('test')
    const t = await api('/api/settings/providers/test', { method: 'POST', body: JSON.stringify({ provider: id, slot }) })
    setBusy(null)
    if (t.data.config) onSaved(t.data.config as unknown as ProviderConfigDTO)
    if (!aliveRef.current) return
    if (t.ok && t.data.ok) {
      const seated = onReady(id)
      setMsg({ text: `${String(t.data.message ?? 'Connected')} — ${seated ? 'seated at the table' : 'table is full'}`, kind: 'ok' })
    } else {
      setMsg({ text: String(t.data.message ?? t.data.error ?? 'Key saved, but the test failed'), kind: 'err' })
    }
  }

  async function testKey() {
    setBusy('test'); setMsg(null)
    const { ok, data } = await api('/api/settings/providers/test', { method: 'POST', body: JSON.stringify({ provider: id, slot }) })
    setBusy(null)
    if (data.config) onSaved(data.config as unknown as ProviderConfigDTO)
    setMsg(ok && data.ok
      ? { text: String(data.message ?? 'Connected'), kind: 'ok' }
      : { text: String(data.message ?? data.error ?? 'Test failed'), kind: 'err' })
  }

  const status = keyStatus(cfg)


  return (
    <div data-config-open className="relative border-t border-white/[0.06]" style={{ background: 'rgba(0,0,0,0.28)' }}>
      <div className="absolute top-0 left-4 right-4 h-px bg-gradient-to-r from-transparent via-[#FFD700]/30 to-transparent" />

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.15fr] gap-5 sm:gap-6 px-4 sm:px-5 pt-4 pb-3">

        <div className="flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-game text-[14px] font-bold text-white">
              {info.isCustom ? 'Your endpoint' : via === 'openrouter' ? 'OpenRouter key' : `${info.company} API key`}
            </h4>
            {status === 'valid' && (
              <span className="font-game text-[12px] font-semibold px-2.5 py-0.5 rounded-full border border-emerald-400/25 text-emerald-300/90 bg-emerald-500/10">
                Connected ••••{cfg!.keyLast4}
              </span>
            )}
            {status === 'unverified' && (
              <span className="font-game text-[12px] font-semibold px-2.5 py-0.5 rounded-full border border-amber-400/25 text-amber-300/90 bg-amber-500/10">
                Untested
              </span>
            )}
            {status === 'invalid' && (
              <span className="font-game text-[12px] font-semibold px-2.5 py-0.5 rounded-full border border-red-400/25 text-red-300/90 bg-red-500/10">
                Invalid key
              </span>
            )}
            {status === 'none' && !info.isCustom && (
              <span className="font-game text-[12px] font-semibold px-2.5 py-0.5 rounded-full border border-[#FFD700]/20 text-[#FFD700]/85 bg-[#FFD700]/[0.04]">
                Key required
              </span>
            )}
          </div>

          {canUseOpenRouter && (
            <div className="relative flex rounded-lg p-0.5 mb-2.5 panel-inset w-fit">
              {(['official', 'openrouter'] as const).map(v => (
                <button
                  key={v}
                  onClick={() => switchVia(v)}
                  className={`relative px-3.5 py-1.5 rounded-md font-game text-[13px] font-semibold transition-all duration-200
                    ${via === v ? 'text-[#1a0a2e]' : 'text-white/75 hover:text-white'}`}
                >
                  {via === v && (
                    <motion.span
                      layoutId={`via-${id}`}
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-md"
                      style={{ background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)' }}
                    />
                  )}
                  <span className="relative">{v === 'official' ? 'Official API' : 'OpenRouter'}</span>
                </button>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            {info.isCustom && customConfigs.length > 0 && (
              <div className="panel-inset rounded-lg overflow-hidden mb-1">
                {customConfigs.map((c, i) => (
                  <div key={c.slot} className={`flex items-center gap-2.5 px-3 py-2 ${i > 0 ? 'border-t border-white/[0.05]' : ''} ${c.slot === slot ? 'bg-[#FFD700]/[0.05]' : ''}`}>
                    <button
                      onClick={async () => {
                        if (busy || c.isActive) return
                        const { ok, data } = await api('/api/settings/providers', {
                          method: 'PUT',
                          body: JSON.stringify({ provider: 'custom', slot: c.slot, activateOnly: true }),
                        })
                        if (ok && data.config) onSaved(data.config as unknown as ProviderConfigDTO)
                      }}
                      title={c.isActive ? 'Active endpoint' : 'Make active'}
                      className="shrink-0"
                    >
                      <span className={`block w-3.5 h-3.5 rounded-full border-2 transition-all
                        ${c.isActive ? 'border-[#FFD700] bg-[#FFD700] shadow-[0_0_6px_rgba(255,215,0,0.5)]' : 'border-white/25 hover:border-[#FFD700]/50'}`} />
                    </button>
                    <button
                      onClick={() => {
                        setSlot(c.slot)
                        setCustomName(c.customName ?? '')
                        setBaseUrl(c.baseUrl ?? '')
                        setCustomModel(c.model)
                        setCustomRow(true)
                        setApiKey('')
                        setMsg(null)
                      }}
                      className="flex-1 min-w-0 text-left"
                    >
                      <span className="font-game text-[12px] font-semibold text-white/75 block truncate">
                        {c.customName || `Endpoint ${c.slot + 1}`}
                        {c.isActive && <span className="font-game font-bold text-[9px] text-[#FFD700]/70 border border-[#FFD700]/25 rounded px-1 py-0.5 ml-1.5 tracking-wider align-middle">ACTIVE</span>}
                      </span>
                      <span className="font-game text-[10px] text-white/65 block truncate">{c.model} · ••••{c.keyLast4}</span>
                    </button>
                    <button
                      onClick={async () => {
                        if (busy) return
                        const { ok } = await api(`/api/settings/providers/custom?slot=${c.slot}`, { method: 'DELETE' })
                        if (ok) onDeleted?.(c.slot)
                      }}
                      className="shrink-0 text-white/60 hover:text-red-300/80 transition-colors"
                      aria-label="Delete endpoint"
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
                    </button>
                  </div>
                ))}
                {customConfigs.length < 10 && (
                  <button
                    onClick={() => {
                      const next = Math.max(...customConfigs.map(c => c.slot)) + 1
                      setSlot(next)
                      setCustomName('')
                      setBaseUrl('')
                      setCustomModel('')
                      setCustomRow(true)
                      setApiKey('')
                      setMsg(null)
                    }}
                    className="w-full px-3 py-2 border-t border-white/[0.05] font-game text-[11px] font-semibold text-[#FFD700]/90 hover:text-[#FFD700]/90 hover:bg-white/[0.02] transition-colors text-left"
                  >
                    + Add another endpoint
                  </button>
                )}
              </div>
            )}

            {info.isCustom && (
              <input
                type="text" value={customName} maxLength={40} spellCheck={false}
                onChange={e => { setCustomName(e.target.value); setMsg(null) }}
                placeholder="Provider name (optional)" className={inputCls}
              />
            )}
            {info.allowsBaseUrl && (
              <input
                type="text" value={baseUrl} spellCheck={false} autoCapitalize="off"
                onChange={e => { setBaseUrl(e.target.value); setMsg(null) }}
                placeholder="https://api.example.com/v1" className={inputCls}
              />
            )}

            <div
              className="relative rounded-lg transition-shadow duration-200"
              style={{ boxShadow: keyFocused
                ? '0 0 0 1.5px rgba(255,215,0,0.4), 0 0 18px rgba(255,215,0,0.1)'
                : 'none' }}
            >
              <span className="absolute left-3 top-1/2 -translate-y-1/2 transition-colors duration-200"
                    style={{ color: keyFocused ? '#FFD700' : 'rgba(255,255,255,0.25)' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/>
                </svg>
              </span>
              <input
                type={showKey ? 'text' : 'password'} value={apiKey} autoComplete="off" spellCheck={false}
                onChange={e => { setApiKey(e.target.value); setMsg(null) }}
                onFocus={() => setKeyFocused(true)}
                onBlur={() => setKeyFocused(false)}
                placeholder={cfg ? `•••• ${cfg.keyLast4} (paste a new key)` : 'Enter your API key'}
                className={inputCls + ' pl-9 pr-9'}
              />
              {apiKey && (
                <button
                  type="button"
                  onClick={() => setShowKey(v => !v)}
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white/75 transition-colors"
                >
                  {showKey ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={saveKey}
                disabled={busy !== null || Boolean(cfg && !info.allowsBaseUrl && !apiKey.trim() && via === cfg.via)}
                className="flex items-center justify-center gap-2 flex-1 py-2.5 rounded-lg font-game text-[12.5px] font-bold text-[#1a0a2e]
                           transition-all duration-150 hover:-translate-y-px active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)', boxShadow: '0 3px 14px rgba(255,215,0,0.22), inset 0 1px 0 rgba(255,255,255,0.3)' }}
              >
                {busy === 'save' && <Spinner dark />}
                {cfg ? 'Update key' : 'Save & connect'}
              </button>
              {cfg && (
                <button
                  onClick={testKey}
                  disabled={busy !== null}
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg font-game text-[12.5px] font-semibold text-white/60
                             panel-inset hover:border-[#FFD700]/35 hover:text-white/85 transition-all duration-150 active:scale-[0.98]
                             disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {busy === 'test' ? <Spinner /> : (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>
                  )}
                  Test
                </button>
              )}
            </div>
          </div>

          <div className="mt-auto pt-3.5 space-y-1.5">
            {(via === 'openrouter' || info.docsUrl) && (
              <a
                href={via === 'openrouter' ? OPENROUTER_KEYS_URL : info.docsUrl} target="_blank" rel="noopener noreferrer"
                onClick={e => e.stopPropagation()}
                className="group inline-flex items-center gap-1 font-game text-[11.5px] text-[#FFD700]/80 hover:text-[#FFD700]/80 transition-colors"
              >
                Get a key from {via === 'openrouter' ? 'OpenRouter' : info.company}
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
                     className="transition-transform duration-200 group-hover:translate-x-px group-hover:-translate-y-px">
                  <path d="M7 17 17 7" /><path d="M8 7h9v9" />
                </svg>
              </a>
            )}
            <p className="font-game text-[12.5px] text-white/65 flex items-center gap-1.5">
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="rgba(255,215,0,0.4)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              Encrypted. Only used for your own games.
            </p>
          </div>
        </div>

        <div className="sm:border-l sm:border-white/10 sm:pl-6">
          <div className="flex items-baseline justify-between mb-2.5">
            <h4 className="font-game text-[14px] font-bold text-white">{info.isCustom ? 'Model ID' : 'Choose a model'}</h4>
            {busy === 'model' && <span className="font-game text-[12px] text-white/70"><Spinner /> Saving</span>}
          </div>

          {info.models.length > 0 && (
            <div role="radiogroup" aria-label={`${info.label} model`} className="max-h-[264px] overflow-y-auto thinking-scroll space-y-1.5 pr-1">
              {savedCustom && cfg && model === '' && (
                <div role="radio" aria-checked={!customRow} className="flex items-center gap-3 rounded-xl border border-[#FFD700]/70 bg-[#FFD700]/[0.12] px-3.5 py-2.5">
                  <Radio on={!customRow} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-game text-[14px] font-semibold text-[#FFD700]">{cfg.model}</span>
                    <span className="block font-game text-[12.5px] leading-snug text-white/70">Your saved model. Newer ones are below.</span>
                  </span>
                </div>
              )}
              {rows.map((m, i) => {
                const active = !customRow && model === m.id
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => pickModel(m.id)}
                    className={`w-full flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors duration-150
                      ${active ? 'border-[#FFD700]/70 bg-[#FFD700]/[0.12]' : 'border-white/10 bg-white/[0.03] hover:border-white/30 hover:bg-white/[0.06]'}`}
                  >
                    <Radio on={active} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`font-game text-[14px] font-semibold truncate ${active ? 'text-[#FFD700]' : 'text-white'}`}>{m.label}</span>
                        {i === 0 && <span className="shrink-0 rounded-full bg-emerald-400/15 px-2 py-0.5 font-game text-[11px] font-semibold text-emerald-200">Suggested</span>}
                      </span>
                      <span className="block truncate font-game text-[12.5px] text-white/65">{m.description}</span>
                    </span>
                  </button>
                )
              })}

            </div>
          )}

          {customRow ? (
            <div className={`${info.models.length > 0 ? 'mt-2.5 rounded-xl border border-[#FFD700]/50 bg-[#FFD700]/[0.06] p-3' : ''}`}>
              <label htmlFor={`model-id-${id}`} className="block mb-1.5 font-game text-[12.5px] text-white/75">
                {info.isCustom ? 'The exact name your provider uses' : `Exact model ID from ${via === 'openrouter' ? 'OpenRouter' : info.company}. This picks a different model, it is not a nickname.`}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={`model-id-${id}`}
                  type="text" value={customModel} autoFocus={info.models.length > 0} spellCheck={false} autoCapitalize="off" autoComplete="off"
                  onChange={e => { setCustomModel(e.target.value); setMsg(null) }}
                  onKeyDown={e => { if (e.key === 'Enter' && cfg && customModel.trim()) void saveModel(customModel.trim()) }}
                  placeholder={via === 'openrouter' ? 'company/model-name' : 'model-name'}
                  className={inputCls + ' min-w-0 flex-1'}
                />
                {cfg && customModel.trim() && customModel.trim() !== cfg.model && (
                  <button type="button" onClick={() => saveModel(customModel.trim())} disabled={busy !== null}
                    className="shrink-0 h-10 rounded-lg bg-[#FFD700] px-4 font-game text-[13px] font-bold text-[#1a0a2e] disabled:opacity-50">
                    Use it
                  </button>
                )}
              </div>
              {info.models.length > 0 && (
                <button type="button" onClick={() => { setCustomRow(false); setMsg(null) }} className="mt-2 font-game text-[13px] font-semibold text-white/75 hover:text-white underline underline-offset-4">
                  Back to the list
                </button>
              )}
            </div>
          ) : (
            <button type="button" onClick={() => setCustomRow(true)} className="mt-2.5 font-game text-[13px] font-semibold text-white/75 hover:text-[#FFD700] underline underline-offset-4">
              My model is not in this list
            </button>
          )}
        </div>
      </div>

      <div className="px-4 sm:px-5 pb-3 min-h-[26px]">
        <AnimatePresence>
          {(msg || busy === 'model') && (
            <motion.p
              initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className={`font-game text-[11.5px] flex items-center gap-1.5
                ${!msg ? 'text-white/65' : msg.kind === 'ok' ? 'text-emerald-300/90' : 'text-red-300/90'}`}
            >
              {busy === 'model' && !msg ? 'Saving…' : (
                <>
                  {msg?.kind === 'ok' && (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                  )}
                  {msg?.text}
                </>
              )}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

interface Props {
  selected: AIModel[]
  onChange: (models: AIModel[]) => void
  onFull: () => void
  watchOnly?: boolean
}

const SHORT_LIST = 6

const customIn = (configs: ProviderConfigDTO[]) =>
  configs.filter(c => c.provider === 'custom').sort((a, b) => a.slot - b.slot)

function configIn(configs: ProviderConfigDTO[], id: AIModel): ProviderConfigDTO | undefined {
  if (id !== 'custom') return configs.find(c => c.provider === id)
  const own = customIn(configs)
  return own.find(c => c.isActive) ?? own[0]
}

function readyIn(configs: ProviderConfigDTO[], id: AIModel): boolean {
  const cfg = configIn(configs, id)
  if (!cfg || !cfg.model || cfg.status === 'invalid') return false
  return id !== 'custom' || Boolean(cfg.baseUrl && cfg.isActive)
}

export const LLMSelector = memo(function LLMSelector({ selected, onChange, onFull, watchOnly = false }: Props) {
  const [configs, setConfigs] = useState<ProviderConfigDTO[]>([])
  const [expanded, setExpanded] = useState<AIModel | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [connected, setConnected] = useState<ReadonlySet<string>>(new Set())
  const containerRef = useRef<HTMLDivElement>(null)
  const maxAIs = maxAIsFor(watchOnly)
  const seatsRef = useRef({ selected, maxAIs, onChange })
  useEffect(() => { seatsRef.current = { selected, maxAIs, onChange } }, [selected, maxAIs, onChange])

  useEffect(() => {
    if (!expanded) return
    function handleClick(e: MouseEvent) {
      const expandedCard = containerRef.current?.querySelector(`[data-ai-card="${expanded}"]`)
      if (expandedCard && !expandedCard.contains(e.target as Node)) {
        setExpanded(null)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [expanded])

  useEffect(() => {
    let cancelled = false
    fetch('/api/settings/providers')
      .then(r => r.ok ? r.json() : null)
      .then((data: { configs?: ProviderConfigDTO[] } | null) => {
        if (cancelled || !data) return
        const loaded = data.configs ?? []
        setConfigs(loaded)
        setConnected(new Set(loaded.map(c => c.provider)))
        const picked = seatsRef.current.selected
        const usable = picked.filter(id => readyIn(loaded, id))
        if (usable.length < picked.length) seatsRef.current.onChange(usable)
      })
      .catch(() => { })
    return () => { cancelled = true }
  }, [])

  const upsertConfig = (c: ProviderConfigDTO) =>
    setConfigs(prev => {
      const rest = prev.filter(x => !(x.provider === c.provider && x.slot === c.slot))
      const adjusted = c.provider === 'custom' && c.isActive
        ? rest.map(x => x.provider === 'custom' ? { ...x, isActive: false } : x)
        : rest
      return [...adjusted, c]
    })

  const removeCustomSlot = (slot: number) =>
    setConfigs(prev => prev.filter(x => !(x.provider === 'custom' && x.slot === slot)))

  const customCfgs = customIn(configs)
  const cfgFor = (id: AIModel) => configIn(configs, id)
  const isReady = (id: AIModel) => readyIn(configs, id)
  const atCapacity = selected.length >= maxAIs

  const seatIfUnseated = (id: AIModel): boolean => {
    const seats = seatsRef.current
    if (seats.selected.includes(id)) return true
    if (seats.selected.length >= seats.maxAIs) return false
    onChange([...seats.selected, id])
    return true
  }

  const ordered = [...AI_META_LIST.filter(m => connected.has(m.id)), ...AI_META_LIST.filter(m => !connected.has(m.id))]
  const pinned = ordered.filter(m => selected.includes(m.id) || expanded === m.id)
  const short = new Set([...pinned, ...ordered.filter(m => !pinned.includes(m))].slice(0, SHORT_LIST).map(m => m.id))
  const shown = showAll ? ordered : ordered.filter(m => short.has(m.id))
  const hidden = ordered.filter(m => !shown.includes(m))

  function toggle(id: AIModel) {
    if (selected.includes(id)) {
      onChange(selected.filter(m => m !== id))
      if (expanded === id) setExpanded(null)
    } else if (atCapacity) {
      onFull()
    } else if (!isReady(id)) {
      setExpanded(id)
    } else {
      onChange([...selected, id])
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="font-pixel text-[10px] text-[#FFD700] uppercase tracking-[2px]">
          AI Players
        </p>
        <span className={`font-game font-semibold text-[12px] ${atCapacity ? 'text-[#FFD700]' : 'text-white/75'}`}>
          {atCapacity ? `Table full, ${maxAIs} of ${maxAIs}` : `${selected.length} of ${maxAIs} picked`}
        </span>
      </div>

      <div ref={containerRef} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {shown.map(m => {
          const active = selected.includes(m.id)
          const isOpen = expanded === m.id
          const blocked = atCapacity && !active
          const cfg = cfgFor(m.id)
          const status = keyStatus(cfg)
          const isCustom = m.id === 'custom'
          const displayName = isCustom && cfg?.customName ? cfg.customName : m.label

          return (
            <motion.div
              key={m.id}
              data-ai-card={m.id}
              layout
              transition={{ layout: { duration: 0.3, ease: [0.25, 0.46, 0.45, 0.94] } }}
              className={`relative rounded-2xl border overflow-hidden transition-colors duration-200
                ${isOpen ? 'sm:col-span-2' : ''}
                ${active ? 'border-[#FFD700]/75 bg-[#241a3a]' : 'border-white/12 bg-[#171028] hover:border-white/30'}`}
            >
              <div className="flex items-center gap-1 pr-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={active}
                  aria-disabled={blocked || undefined}
                  aria-label={`${displayName}, ${isReady(m.id) ? modelName(m.id, cfg) : 'needs an API key'}`}
                  onClick={() => toggle(m.id)}
                  className={`flex min-w-0 flex-1 items-center gap-3.5 py-3 pl-3 text-left transition-opacity duration-200 ${blocked ? 'opacity-[.68]' : ''}`}
                >
                  <Logo id={m.id} active={active} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-game text-[16px] font-bold leading-tight text-white">{displayName}</span>
                    <span className={`mt-1 block truncate font-game text-[13px] leading-tight
                      ${status === 'invalid' ? 'text-red-300' : isReady(m.id) ? 'text-white/70' : 'text-white/60'}`}>
                      {status === 'invalid' ? 'Key was rejected' : isReady(m.id) ? modelName(m.id, cfg) : isCustom ? 'Add your endpoint' : 'Add your API key'}
                    </span>
                  </span>
                  {isReady(m.id) ? (
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors
                      ${active ? 'border-[#FFD700] bg-[#FFD700] text-[#1a0a2e]' : 'border-white/35'}`}>
                      {active && (
                        <svg className="h-3.5 w-3.5" viewBox="0 0 12 12" fill="none">
                          <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full border border-[#FFD700]/40 px-3 py-1 font-game text-[12.5px] font-semibold text-[#FFD700]">{status === 'invalid' ? 'Fix key' : 'Set up'}</span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Settings for ${displayName}`}
                  title="Key and model"
                  aria-expanded={isOpen}
                  onClick={() => setExpanded(prev => prev === m.id ? null : m.id)}
                  className="grid h-11 w-10 shrink-0 place-items-center rounded-lg text-white/70 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                  <svg className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>
              </div>

              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.3, ease: [0.25, 0.46, 0.45, 0.94] }}
                    className="overflow-hidden"
                  >
                    <ConfigPanel
                      id={m.id}
                      cfg={cfg}
                      customConfigs={isCustom ? customCfgs : undefined}
                      onSaved={upsertConfig}
                      onReady={seatIfUnseated}
                      onDeleted={isCustom ? removeCustomSlot : undefined}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          )
        })}
      </div>

      {(showAll || hidden.length > 0) && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll(v => !v)}
          className="group flex w-full flex-col items-center gap-1.5 rounded-2xl border-2 border-[#FFD700]/55 bg-[#33230a] px-4 py-3 transition-colors hover:border-[#FFD700] hover:bg-[#443010]"
        >
          <span className="flex items-center gap-2.5 font-game text-[19px] font-bold leading-tight text-[#FFD700]">
            {showAll ? 'Show fewer' : `Show ${hidden.length} more`}
            <svg aria-hidden className={`h-5 w-5 transition-transform duration-200 ${showAll ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
          {!showAll && (
            <span className="text-balance text-center font-game text-[14px] leading-snug text-white/85">
              {hidden.map(m => m.label).join(', ')}
            </span>
          )}
        </button>
      )}

    </div>
  )
})

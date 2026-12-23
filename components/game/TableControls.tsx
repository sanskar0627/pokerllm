'use client'

export interface TableSettings {
  autoDeal: boolean; onToggleAuto:  () => void
  soundOn:  boolean; onToggleSound: () => void
  musicOn:  boolean; onToggleMusic: () => void
}

const ICONS = {
  auto:  <><path d="M21 12a9 9 0 1 1-2.6-6.3" /><path d="M21 3v5h-5" /><path d="m10 9 5 3-5 3z" fill="currentColor" /></>,
  sound: <><path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  mute:  <><path d="M11 5 6 9H3v6h3l5 4z" /><path d="m16 9 6 6M22 9l-6 6" /></>,
  music: <><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>,
  log:   <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  chat:  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  menu:  <><path d="M4 7h16M4 12h16M4 17h16" /></>,
}

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name]}
    </svg>
  )
}

export function BarButton({ icon, label, onClick, pressed, expanded, badge = 0 }: {
  icon: keyof typeof ICONS; label: string; onClick: () => void
  pressed?: boolean; expanded?: boolean; badge?: number
}) {
  const on = pressed || expanded
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={badge ? `${label}, ${badge} new` : label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      className={`relative w-9 h-9 shrink-0 rounded-lg border flex items-center justify-center transition-colors active:scale-95
        ${on ? 'bg-[#3a2c08] border-[#FFD700]/70 text-[#FFD700]' : 'bg-black/60 border-white/25 text-white/85 hover:border-[#FFD700]/60'}`}
    >
      <Icon name={icon} />
      {badge > 0 && (
        <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[#FFD700] font-game font-bold text-[10px] leading-4 text-[#1a0a2e]">
          {Math.min(badge, 9)}
        </span>
      )}
    </button>
  )
}

export function AutoDealSwitch({ on, onToggle, className = '' }: { on: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      title="Deal the next hand automatically"
      className={`h-9 px-3 rounded-lg border flex items-center gap-2 font-game font-bold text-[12px] whitespace-nowrap transition-colors active:scale-95
        ${on ? 'bg-[#3a2c08] border-[#FFD700]/70 text-[#FFD700]' : 'bg-black/60 border-white/25 text-white/85 hover:border-[#FFD700]/60'} ${className}`}
    >
      AUTO DEAL
      <span className={`relative w-7 h-4 rounded-full transition-colors ${on ? 'bg-[#FFD700]' : 'bg-white/25'}`}>
        <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full transition-transform ${on ? 'translate-x-3 bg-[#1a0a2e]' : 'bg-white'}`} />
      </span>
    </button>
  )
}

export function InlineControls(s: TableSettings) {
  return (
    <>
      <AutoDealSwitch on={s.autoDeal} onToggle={s.onToggleAuto} />
      <BarButton icon={s.soundOn ? 'sound' : 'mute'} label={s.soundOn ? 'Mute sounds' : 'Turn sounds on'} pressed={s.soundOn} onClick={s.onToggleSound} />
      <BarButton icon="music" label={s.musicOn ? 'Stop music' : 'Play music'} pressed={s.musicOn} onClick={s.onToggleMusic} />
    </>
  )
}

export function SettingsMenu(s: TableSettings) {
  const row = 'w-full h-11 px-3 flex items-center gap-3 rounded-lg font-game font-semibold text-[14px] text-white/90 hover:bg-white/10'
  const rows = [
    { icon: 'auto' as const,  label: 'Auto deal', on: s.autoDeal, toggle: s.onToggleAuto },
    { icon: s.soundOn ? 'sound' as const : 'mute' as const, label: 'Sounds', on: s.soundOn, toggle: s.onToggleSound },
    { icon: 'music' as const, label: 'Music',     on: s.musicOn,  toggle: s.onToggleMusic },
  ]
  return (
    <div role="group" aria-label="Table settings" className="w-56 rounded-xl border border-[#FFD700]/40 bg-[#170c2a] p-1.5 shadow-[0_8px_32px_rgba(0,0,0,0.7)]">
      {rows.map(r => (
        <button key={r.label} type="button" role="switch" aria-checked={r.on} onClick={r.toggle} className={row}>
          <Icon name={r.icon} />
          {r.label}
          <span className={`ml-auto font-bold text-[12px] ${r.on ? 'text-[#FFD700]' : 'text-white/60'}`}>{r.on ? 'ON' : 'OFF'}</span>
        </button>
      ))}
      <a href="/profile" className={`${row} border-t border-white/10 rounded-t-none`}>Profile</a>
    </div>
  )
}

import type { ReactNode } from 'react'

export function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="relative w-full min-h-screen overflow-hidden bg-[#0a0618] flex items-center justify-center p-6">
      <img src="/images/loginpageview.webp" alt="" className="absolute inset-0 w-full h-full object-cover" />
      <div className="absolute inset-0 bg-[#080512]/55" />

      <div className="relative z-10 w-full max-w-[406px]">
        <div
          className="relative rounded-[22px] px-8 sm:px-9 pt-10 pb-8"
          style={{
            background: 'linear-gradient(180deg, rgba(24,17,46,0.93) 0%, rgba(14,10,30,0.96) 100%)',
            boxShadow: '0 40px 90px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,215,0,0.12), inset 0 1px 0 rgba(255,255,255,0.05)',
            backdropFilter: 'blur(44px)',
            WebkitBackdropFilter: 'blur(44px)',
          }}
        >
          <div className="absolute inset-[5px] rounded-[18px] pointer-events-none" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,215,0,0.12)' }} />
          <div className="relative">
            <p aria-hidden className="text-center text-[30px] leading-none text-[#FFD700] mb-4">&#9824;</p>
            <h1 className="font-game text-[23px] font-bold text-white tracking-wide text-center">{title}</h1>
            <p className="font-game text-[12.5px] text-white/45 mt-2 mb-7 font-medium text-center leading-relaxed">{subtitle}</p>
            {children}
            <p className="text-center mt-6 font-game text-[12px] text-white/35 font-medium">
              <a href="/login" className="text-[#FFD700] hover:text-[#FFE27A] transition-colors duration-200 font-semibold">Back to login</a>
            </p>
          </div>
        </div>
      </div>
    </main>
  )
}

export function AuthField({ label, ...input }: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="font-game text-[11px] text-white/45 block mb-2 font-semibold tracking-[1.5px] uppercase">{label}</span>
      <input
        {...input}
        required
        className="w-full rounded-xl px-4 py-3.5 font-game text-[13.5px] text-white/90 font-medium placeholder:text-white/20 placeholder:font-normal border border-white/[0.07] focus:outline-none focus:border-[#FFD700]/35 transition-colors duration-200"
        style={{ background: 'linear-gradient(135deg, rgba(255,255,255,0.045) 0%, rgba(255,215,0,0.02) 100%)' }}
      />
    </label>
  )
}

export function AuthButton({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={busy}
      className="w-full py-[15px] rounded-xl font-game text-[14px] font-bold tracking-wide text-[#1a0a2e] transition-opacity duration-200 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
      style={{
        background: 'linear-gradient(135deg, #FFE27A 0%, #FFD700 45%, #C49630 100%)',
        boxShadow: '0 6px 20px rgba(255,215,0,0.26), inset 0 1px 0 rgba(255,255,255,0.32)',
      }}
    >
      {children}
    </button>
  )
}

export function AuthError({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="bg-red-500/[0.07] border border-red-500/15 rounded-xl px-4 py-3 font-game text-[12px] text-red-400/90 font-medium">
      {children}
    </p>
  )
}

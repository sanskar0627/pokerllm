'use client'

import { useState } from 'react'

export function Avatar({ src, name, className = '' }: { src?: string | null; name?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)

  if (src && failed !== src) {
    return (
      <img
        ref={el => { if (el?.complete && el.naturalWidth === 0) setFailed(src) }}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        decoding="async"
        onError={() => setFailed(src)}
        className="w-full h-full rounded-full object-cover"
      />
    )
  }
  return <span className={`font-pixel text-[#FFD700] ${className}`}>{name?.trim()[0]?.toUpperCase() ?? '?'}</span>
}

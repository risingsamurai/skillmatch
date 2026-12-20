import { useEffect, useState } from 'react'

export default function Robot({ busy, ai }) {
  const [eye, setEye] = useState({ x: 0, y: 0 })
  useEffect(() => {
    const move = (e) => {
      const dx = e.clientX / window.innerWidth - 0.5
      const dy = e.clientY / window.innerHeight - 0.5
      setEye({ x: dx * 10, y: dy * 7 })
    }
    window.addEventListener('mousemove', move)
    return () => window.removeEventListener('mousemove', move)
  }, [])
  const col = ai ? '#2ee6c5' : '#7b8494'
  return (
    <svg className={'robot ' + (busy ? 'busy' : '')} viewBox="0 0 200 180" width="100%" height="100%">
      <defs>
        <filter id="glow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <line x1="100" y1="34" x2="100" y2="12" stroke={col} strokeWidth="4" />
      <circle className="antenna" cx="100" cy="10" r="7" fill={col} filter="url(#glow)" />
      <rect x="22" y="34" width="156" height="130" rx="30" fill="#0b0f14" stroke={col} strokeWidth="6" filter="url(#glow)" />
      <rect x="44" y="56" width="112" height="62" rx="16" fill="#151a22" />
      <g className="eyes" style={{ transform: `translate(${eye.x}px, ${eye.y}px)` }}>
        <rect x="66" y="72" width="18" height="30" rx="9" fill={col} filter="url(#glow)" />
        <rect x="116" y="72" width="18" height="30" rx="9" fill={col} filter="url(#glow)" />
      </g>
      <rect className="mouth" x="76" y="134" width="48" height="6" rx="3" fill={col} />
    </svg>
  )
}

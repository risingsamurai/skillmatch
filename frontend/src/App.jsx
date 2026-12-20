import { useEffect, useRef, useState, useCallback } from 'react'
import { api } from './api'
import Robot from './Robot'
import Panel from './Panels'
import { Icon } from './icons'
import { AI_NODES, APP_NODES } from './nodes'

function ring(n, i, rx, ry, offset) {
  const a = ((360 / n) * i + offset) * (Math.PI / 180)
  return { left: `${50 + rx * Math.cos(a)}%`, top: `${50 + ry * Math.sin(a)}%` }
}

export default function App() {
  const [status, setStatus] = useState({ ai: false })
  const [profile, setProfile] = useState(null)
  const [jobs, setJobs] = useState([])
  const [recs, setRecs] = useState(null)
  const [panel, setPanel] = useState(null)
  const [panelArg, setPanelArg] = useState({})
  const [busy, setBusy] = useState(false)
  const [chat, setChat] = useState([])
  const [chatOpen, setChatOpen] = useState(false)
  const [msg, setMsg] = useState('')
  const logRef = useRef(null)

  const reload = useCallback(async (forceRecs = false) => {
    const [s, p, j] = await Promise.all([api.get('/status'), api.get('/profile'), api.get('/jobs')])
    setStatus(s); setProfile(p); setJobs(j)
    setRecs(await api.get('/ai/recommend' + (forceRecs ? '?force=true' : '')))
  }, [])
  useEffect(() => { reload().catch(console.error) }, [reload])
  useEffect(() => { logRef.current?.scrollTo(0, 1e6) }, [chat, chatOpen])

  const open = (id, arg = {}) => {
    if (id === 'chat') { setChatOpen(true); return }
    setPanel(id); setPanelArg(arg)
  }

  async function send(e) {
    e?.preventDefault()
    const text = msg.trim()
    if (!text || busy) return
    setMsg(''); setChatOpen(true)
    const history = chat.map((c) => ({ role: c.role, text: c.text }))
    setChat((c) => [...c, { role: 'user', text }])
    setBusy(true)
    try {
      const r = await api.post('/ai/chat', { message: text, history })
      setChat((c) => [...c, { role: 'robo', text: r.reply, executed: r.executed }])
      for (const a of r.ui_actions) {
        if (a.type === 'open_panel') open(a.panel)
        if (a.type === 'filter_jobs') open('feed', { query: a.query })
        if (a.type === 'run_tool') open(a.tool, { jobId: a.job_id, auto: true })
      }
      await reload(r.executed.some((x) => x.startsWith('Profile') || x.startsWith('Matches')))
    } catch (err) {
      setChat((c) => [...c, { role: 'robo', text: '⚠ ' + err.message, error: true }])
    } finally { setBusy(false) }
  }

  const ctx = { status, profile, jobs, recs, reload, open, setBusy, busy, arg: panelArg }

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="logo-dot" />SKILLMATCH<span className="dim">.AI</span></div>
        <div className="tagline">Internships & fresher jobs — every decision made by Gemini</div>
        <button className={'pill ' + (status.ai ? 'on' : 'off')} onClick={() => open('settings')}>
          <span className="led" />{status.ai ? `Gemini · ${status.model}` : 'AI offline — add key'}
        </button>
      </header>

      <main className="stage">
        <svg className="wires" aria-hidden>
          {APP_NODES.map((n, i) => { const p = ring(APP_NODES.length, i, 41, 42, -90); return <line key={n.id} x1="50%" y1="50%" x2={p.left} y2={p.top} /> })}
          {AI_NODES.map((n, i) => { const p = ring(AI_NODES.length, i, 23, 29, -112.5); return <line key={n.id} className="ai" x1="50%" y1="50%" x2={p.left} y2={p.top} style={{ stroke: n.color }} /> })}
        </svg>
        <div className="orbit o1" /><div className="orbit o2" /><div className="orbit o3" />

        <button className="robot-btn" onClick={() => setChatOpen((v) => !v)} title="Talk to ROBO">
          <Robot busy={busy} ai={status.ai} />
        </button>

        {AI_NODES.map((n, i) => (
          <button key={n.id} className="ai-node" style={{ ...ring(AI_NODES.length, i, 23, 29, -112.5), '--c': n.color }} onClick={() => open(n.id)}>
            <span className="orb"><Icon name={n.icon} /><em>AI</em></span>
            <span className="lbl">{n.label}</span>
          </button>
        ))}
        {APP_NODES.map((n, i) => (
          <button key={n.id} className="box-node" style={ring(APP_NODES.length, i, 41, 42, -90)} onClick={() => open(n.id)}>
            <Icon name={n.icon} /><span>{n.label}</span>
          </button>
        ))}
      </main>

      <section className={'chat ' + (chatOpen ? 'open' : '')}>
        {chatOpen && (
          <div className="chat-log" ref={logRef}>
            <div className="chat-head">ROBO · AI control center <button onClick={() => setChatOpen(false)}>✕</button></div>
            {chat.length === 0 && <div className="hint">Try: “I'm a CSE 2026 student with 8.1 CGPA, I know python, react and sql — find me the best internships and add the top one to my tracker.”</div>}
            {chat.map((c, i) => (
              <div key={i} className={'msg ' + c.role + (c.error ? ' err' : '')}>
                <div>{c.text}</div>
                {c.executed?.length > 0 && <div className="exec">{c.executed.map((x) => <span key={x}>⚡ {x}</span>)}</div>}
              </div>
            ))}
            {busy && <div className="msg robo thinking"><span /><span /><span /></div>}
          </div>
        )}
        <form className="cmd" onSubmit={send}>
          <span className="prompt">›</span>
          <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Tell ROBO what to do — it controls the whole app…" />
          <button disabled={busy || !msg.trim()}>Send</button>
        </form>
      </section>

      {panel && <Panel id={panel} ctx={ctx} onClose={() => setPanel(null)} />}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { AI_NODES, APP_NODES } from './nodes'
import { Icon } from './icons'

const STATUS = { to_apply: 'To apply', applied: 'Applied', shortlisted: 'Shortlisted', interview: 'Interview', offer: 'Offer', rejected: 'Rejected' }
const TITLES = Object.fromEntries([...AI_NODES, ...APP_NODES].map((n) => [n.id, n]))

export default function Panel({ id, ctx, onClose }) {
  const node = TITLES[id] || { label: id, icon: 'spark' }
  const Body = BODIES[id] || (() => <p>Unknown section.</p>)
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" onClick={(e) => e.stopPropagation()} style={{ '--c': node.color || '#2ee6c5' }}>
        <div className="panel-head">
          <span className="ph-icon"><Icon name={node.icon} /></span>
          <h2>{node.label}</h2>
          {node.color && <span className="badge">AI</span>}
          <button className="x" onClick={onClose}>✕</button>
        </div>
        <div className="panel-body"><Body ctx={ctx} key={id + JSON.stringify(ctx.arg)} /></div>
      </aside>
    </div>
  )
}

// ---------- shared bits ----------
function useAsync() {
  const [state, set] = useState({ loading: false, error: '' })
  const run = async (fn) => {
    set({ loading: true, error: '' })
    try { const r = await fn(); set({ loading: false, error: '' }); return r }
    catch (e) { set({ loading: false, error: e.message }) }
  }
  return [state, run]
}
const Err = ({ e }) => e ? <div className="error">⚠ {e}</div> : null
const NoAI = ({ ctx }) => !ctx.status.ai && (
  <div className="warn">Gemini is not connected — this feature needs it. <button className="link" onClick={() => ctx.open('settings')}>Add your API key</button></div>
)
const recFor = (ctx, id) => ctx.recs?.results.find((r) => r.job_id === id)

function Score({ v }) {
  const c = v >= 70 ? '#2ee6c5' : v >= 45 ? '#f5b82e' : '#f87171'
  return <div className="score" style={{ '--s': v, '--sc': c }}><span>{v}</span></div>
}

function JobCard({ job, ctx, rec, compact }) {
  const r = rec || recFor(ctx, job.id)
  const act = async (fn) => { await fn(); ctx.reload() }
  return (
    <div className={'job ' + (r && !r.eligible ? 'inelig' : '')}>
      {r && <Score v={r.score} />}
      <div className="job-main">
        <div className="job-title">{job.title} <span className="tag">{job.type}</span>{job.remote && <span className="tag">remote</span>}</div>
        <div className="job-sub">{job.company} · {job.location} · {job.stipend}</div>
        {r && <div className="reason">{r.reason}</div>}
        {r && !r.eligible && <div className="notes">✕ {r.eligibility_notes.join(' · ')}</div>}
        {!compact && (
          <div className="chips">
            {job.skills.map((s) => <span key={s} className={'chip ' + (r?.missing_skills?.includes(s) ? 'miss' : r?.matched_skills?.includes(s) ? 'have' : '')}>{s}</span>)}
          </div>
        )}
        <div className="job-actions">
          <button onClick={() => act(() => api.post(`/jobs/${job.id}/save?on=${!job.saved}`))}>{job.saved ? '★ Saved' : '☆ Save'}</button>
          <select value={job.status || ''} onChange={(e) => act(() => e.target.value ? api.post(`/applications/${job.id}`, { status: e.target.value }) : api.del(`/applications/${job.id}`))}>
            <option value="">Track…</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button onClick={() => ctx.open('gap', { jobId: job.id, auto: true })}>Skill gap</button>
          <button onClick={() => ctx.open('cover', { jobId: job.id, auto: true })}>Cover letter</button>
          {job.url && <a href={job.url} target="_blank" rel="noreferrer">Open ↗</a>}
        </div>
      </div>
    </div>
  )
}

function Md({ text }) {
  const html = useMemo(() => {
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    return esc
      .replace(/^### (.*)$/gm, '<h4>$1</h4>').replace(/^## (.*)$/gm, '<h3>$1</h3>').replace(/^# (.*)$/gm, '<h3>$1</h3>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[-*] (.*)$/gm, '<li>$1</li>')
      .replace(/^\s*\d+\. (.*)$/gm, '<li>$1</li>').replace(/\n{2,}/g, '<br/>').replace(/\n/g, ' ')
  }, [text])
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} />
}

// ---------- panels ----------
function Home({ ctx }) {
  const { profile: p, jobs, recs } = ctx
  if (!p) return <p>Loading…</p>
  const fields = ['name', 'branch', 'cgpa', 'grad_year', 'location']
  const done = fields.filter((f) => p[f]).length + (p.skills.length ? 1 : 0) + (p.interests.length ? 1 : 0)
  const pct = Math.round((done / 7) * 100)
  const counts = jobs.reduce((a, j) => (j.status && (a[j.status] = (a[j.status] || 0) + 1), a), {})
  const top = recs?.results.filter((r) => r.eligible).slice(0, 3) || []
  return (
    <>
      <div className="stats">
        <div><b>{pct}%</b><span>Profile complete</span></div>
        <div><b>{jobs.length}</b><span>Listings</span></div>
        <div><b>{recs?.results.filter((r) => r.eligible).length ?? '–'}</b><span>You're eligible for</span></div>
        <div><b>{jobs.filter((j) => j.saved).length}</b><span>Saved</span></div>
      </div>
      {pct < 100 && <div className="warn">Complete your profile so the AI can decide better. <button className="link" onClick={() => ctx.open('profile')}>Edit profile</button> or <button className="link" onClick={() => ctx.open('resume')}>scan your resume</button></div>}
      <h3>Top picks {recs && <small>ranked by {recs.source === 'gemini' ? 'Gemini' : 'local fallback'}</small>}</h3>
      {top.map((r) => { const j = jobs.find((x) => x.id === r.job_id); return j && <JobCard key={j.id} job={j} ctx={ctx} rec={r} compact /> })}
      <h3>Pipeline</h3>
      <div className="stats small">{Object.entries(STATUS).map(([k, v]) => <div key={k}><b>{counts[k] || 0}</b><span>{v}</span></div>)}</div>
    </>
  )
}

function Profile({ ctx }) {
  const [f, setF] = useState(() => ({ ...ctx.profile, skills: ctx.profile?.skills.join(', '), interests: ctx.profile?.interests.join(', ') }))
  const [st, run] = useAsync()
  const [ok, setOk] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setOk(false)
    const r = await run(() => api.put('/profile', { ...f, cgpa: +f.cgpa || 0, grad_year: +f.grad_year || 0, experience_months: +f.experience_months || 0 }))
    if (r) { setOk(true); ctx.reload(true) }
  }
  return (
    <form className="form" onSubmit={save}>
      <label>Name<input value={f.name || ''} onChange={set('name')} /></label>
      <div className="row">
        <label>Branch<input value={f.branch || ''} onChange={set('branch')} placeholder="CSE / IT / ECE…" /></label>
        <label>CGPA<input type="number" step="0.01" min="0" max="10" value={f.cgpa || ''} onChange={set('cgpa')} /></label>
      </div>
      <div className="row">
        <label>Graduation year<input type="number" value={f.grad_year || ''} onChange={set('grad_year')} /></label>
        <label>Experience (months)<input type="number" min="0" value={f.experience_months || 0} onChange={set('experience_months')} /></label>
      </div>
      <label>Preferred location<input value={f.location || ''} onChange={set('location')} /></label>
      <label>Skills (comma separated)<input value={f.skills || ''} onChange={set('skills')} placeholder="python, react, sql" /></label>
      <label>Interests (comma separated)<input value={f.interests || ''} onChange={set('interests')} placeholder="frontend, data science" /></label>
      <button className="primary" disabled={st.loading}>{st.loading ? 'Saving…' : 'Save & let AI re-rank'}</button>
      {ok && <div className="okmsg">Saved. Recommendations refreshed.</div>}
      <Err e={st.error} />
    </form>
  )
}

function Feed({ ctx }) {
  const [q, setQ] = useState(ctx.arg.query || '')
  const [type, setType] = useState('')
  const [onlyElig, setOnlyElig] = useState(false)
  const [sort, setSort] = useState('match')
  let list = ctx.jobs.filter((j) => {
    const t = (j.title + j.company + j.location + j.skills.join(' ') + j.description).toLowerCase()
    return (!q || q.toLowerCase().split(/\s+/).every((w) => t.includes(w))) && (!type || j.type === type) && (!onlyElig || recFor(ctx, j.id)?.eligible)
  })
  if (sort === 'match') list = [...list].sort((a, b) => (recFor(ctx, b.id)?.score || 0) - (recFor(ctx, a.id)?.score || 0))
  return (
    <>
      <div className="filters">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, skill, company, city…" />
        <select value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option><option value="internship">Internships</option><option value="job">Jobs</option></select>
        <select value={sort} onChange={(e) => setSort(e.target.value)}><option value="match">Best match</option><option value="new">Newest</option></select>
        <label className="check"><input type="checkbox" checked={onlyElig} onChange={(e) => setOnlyElig(e.target.checked)} />Eligible only</label>
      </div>
      <div className="muted">{list.length} listings</div>
      {list.map((j) => <JobCard key={j.id} job={j} ctx={ctx} />)}
    </>
  )
}

function Match({ ctx }) {
  const [st, run] = useAsync()
  const refresh = () => run(() => ctx.reload(true))
  return (
    <>
      <NoAI ctx={ctx} />
      <div className="bar">
        <span className="muted">Ranked by <b>{ctx.recs?.source === 'gemini' ? 'Gemini' : 'local weighted scoring (fallback)'}</b>{ctx.recs?.at && ` · ${ctx.recs.at.replace('T', ' ')}`}</span>
        <button className="primary" onClick={refresh} disabled={st.loading}>{st.loading ? 'AI is thinking…' : '↻ Re-rank with AI'}</button>
      </div>
      <Err e={st.error} />
      {ctx.recs?.results.map((r) => { const j = ctx.jobs.find((x) => x.id === r.job_id); return j && <JobCard key={j.id} job={j} ctx={ctx} rec={r} /> })}
    </>
  )
}

function Eligibility({ ctx }) {
  const res = ctx.recs?.results || []
  const job = (id) => ctx.jobs.find((x) => x.id === id)
  const yes = res.filter((r) => r.eligible), no = res.filter((r) => !r.eligible)
  return (
    <>
      <NoAI ctx={ctx} />
      <p className="muted">The AI checks CGPA, branch, graduation year and experience against every listing.</p>
      <h3 className="ok">✓ Eligible ({yes.length})</h3>
      {yes.map((r) => <div key={r.job_id} className="elig ok"><b>{job(r.job_id)?.title}</b> · {job(r.job_id)?.company}</div>)}
      <h3 className="bad">✕ Not eligible ({no.length})</h3>
      {no.map((r) => <div key={r.job_id} className="elig bad"><b>{job(r.job_id)?.title}</b> · {job(r.job_id)?.company}<div>{r.eligibility_notes.join(' · ')}</div></div>)}
    </>
  )
}

function ToolPanel({ ctx, tool, needJob = true, intro }) {
  const best = ctx.recs?.results[0]?.job_id
  const [jobId, setJobId] = useState(ctx.arg.jobId || (needJob ? best || ctx.jobs[0]?.id : ''))
  const [out, setOut] = useState('')
  const [st, run] = useAsync()
  const go = async () => { setOut(''); const r = await run(() => api.post('/ai/tool', { tool, job_id: jobId ? +jobId : null })); if (r) setOut(r.text) }
  useEffect(() => { if (ctx.arg.auto && ctx.status.ai) go() }, []) // eslint-disable-line
  return (
    <>
      <NoAI ctx={ctx} />
      <p className="muted">{intro}</p>
      <div className="bar">
        <select value={jobId || ''} onChange={(e) => setJobId(e.target.value)}>
          {!needJob && <option value="">My top recommended jobs</option>}
          {ctx.jobs.map((j) => <option key={j.id} value={j.id}>{j.title} — {j.company}</option>)}
        </select>
        <button className="primary" onClick={go} disabled={st.loading || !ctx.status.ai}>{st.loading ? 'Generating…' : 'Generate'}</button>
      </div>
      <Err e={st.error} />
      {st.loading && <div className="thinking-bar" />}
      {out && <><Md text={out} /><button onClick={() => navigator.clipboard.writeText(out)}>Copy</button></>}
    </>
  )
}

function Resume({ ctx }) {
  const [text, setText] = useState('')
  const [st, run] = useAsync()
  const [res, setRes] = useState(null)
  const fileIn = async (e) => { const f = e.target.files[0]; if (f) setText(await f.text()) }
  const go = async () => { const r = await run(() => api.post('/ai/resume', { text })); if (r) { setRes(r); ctx.reload(true) } }
  return (
    <>
      <NoAI ctx={ctx} />
      <p className="muted">Paste your resume (or load a .txt). Gemini extracts branch, CGPA, skills and interests and fills your profile automatically.</p>
      <input type="file" accept=".txt,.md" onChange={fileIn} />
      <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste resume text here…" />
      <button className="primary" onClick={go} disabled={st.loading || !text.trim() || !ctx.status.ai}>{st.loading ? 'Reading…' : 'Scan & fill profile'}</button>
      <Err e={st.error} />
      {res && <div className="okmsg"><b>Profile updated.</b> {res.summary}<div className="chips">{res.profile.skills.map((s) => <span key={s} className="chip have">{s}</span>)}</div></div>}
    </>
  )
}

function Autopilot({ ctx }) {
  const [st, run] = useAsync()
  const [plan, setPlan] = useState(null)
  const job = (id) => ctx.jobs.find((x) => x.id === id)
  const go = async () => { const r = await run(() => api.post('/ai/autopilot')); if (r) { setPlan(r); ctx.reload() } }
  return (
    <>
      <NoAI ctx={ctx} />
      <p className="muted">Hand over the wheel. The AI re-ranks everything, decides what you should apply to this week, adds those to your tracker, saves backups and tells you what to learn.</p>
      <button className="primary big" onClick={go} disabled={st.loading || !ctx.status.ai}>{st.loading ? 'AI is deciding…' : '⚡ Run Autopilot'}</button>
      <Err e={st.error} />
      {plan && (
        <div className="plan">
          <p>{plan.summary}</p>
          {plan.executed?.length > 0 && <div className="exec">{plan.executed.map((x) => <span key={x}>⚡ {x}</span>)}</div>}
          <h3>Apply now</h3>{plan.apply_now?.map((id) => job(id) && <JobCard key={id} job={job(id)} ctx={ctx} compact />)}
          <h3>Learn next</h3><div className="chips">{plan.learn_next?.map((s) => <span key={s} className="chip miss">{s}</span>)}</div>
          <h3>Today</h3><ul>{plan.today?.map((t) => <li key={t}>{t}</li>)}</ul>
          {plan.profile_fixes?.length > 0 && <><h3>Profile fixes</h3><ul>{plan.profile_fixes.map((t) => <li key={t}>{t}</li>)}</ul></>}
        </div>
      )}
    </>
  )
}

function Ingest({ ctx }) {
  const [text, setText] = useState('')
  const [st, run] = useAsync()
  const [added, setAdded] = useState(null)
  const go = async () => { const r = await run(() => api.post('/ai/ingest', { text })); if (r) { setAdded(r); setText(''); ctx.reload(true) } }
  return (
    <>
      <NoAI ctx={ctx} />
      <p className="muted">Aggregate from permitted sources: paste any internship/job posting (from a career page, email or college notice). Gemini structures it — skills, CGPA cut-off, branches, batch — and adds it to the feed.</p>
      <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a job description…" />
      <button className="primary" onClick={go} disabled={st.loading || !text.trim() || !ctx.status.ai}>{st.loading ? 'Structuring…' : 'Add to feed'}</button>
      <Err e={st.error} />
      {added && <><div className="okmsg">Added and re-ranked.</div><JobCard job={{ ...added, saved: false }} ctx={ctx} /></>}
    </>
  )
}

function Saved({ ctx }) {
  const list = ctx.jobs.filter((j) => j.saved)
  return list.length ? list.map((j) => <JobCard key={j.id} job={j} ctx={ctx} />) : <p className="muted">Nothing saved yet. Save jobs from the feed, or let Autopilot pick.</p>
}

function Tracker({ ctx }) {
  const tracked = ctx.jobs.filter((j) => j.status)
  return (
    <div className="kanban">
      {Object.entries(STATUS).map(([k, v]) => (
        <div key={k} className="col">
          <h4>{v} <span>{tracked.filter((j) => j.status === k).length}</span></h4>
          {tracked.filter((j) => j.status === k).map((j) => (
            <div key={j.id} className="kcard">
              <b>{j.title}</b><small>{j.company}</small>
              <select value={k} onChange={async (e) => { await api.post(`/applications/${j.id}`, { status: e.target.value }); ctx.reload() }}>
                {Object.entries(STATUS).map(([a, b]) => <option key={a} value={a}>{b}</option>)}
              </select>
              {k === 'interview' && <button className="link" onClick={() => ctx.open('interview', { jobId: j.id, auto: true })}>Prep with AI →</button>}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function Settings({ ctx }) {
  const [key, setKey] = useState('')
  const [model, setModel] = useState(ctx.status.model || 'gemini-3.5-flash-lite')
  const [st, run] = useAsync()
  const save = async (clear) => { const r = await run(() => api.post('/settings', { api_key: clear ? '' : key || undefined, model })); if (r) { setKey(''); ctx.reload(true) } }
  return (
    <div className="form">
      <p className="muted">SkillMatch is controlled by Google Gemini. Get a free key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>. It is stored only in your local SQLite database.</p>
      <div className={'pill ' + (ctx.status.ai ? 'on' : 'off')}><span className="led" />{ctx.status.ai ? 'Connected' : 'Not connected'}</div>
      <label>Gemini API key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={ctx.status.key_set ? '•••••••• (saved — enter to replace)' : 'Paste key'} /></label>
      <label>Model<input value={model} onChange={(e) => setModel(e.target.value)} /></label>
      <div className="row">
        <button className="primary" onClick={() => save(false)} disabled={st.loading}>{st.loading ? 'Saving…' : 'Save & connect'}</button>
        {ctx.status.key_set && <button onClick={() => save(true)}>Remove key</button>}
      </div>
      <Err e={st.error} />
    </div>
  )
}

const BODIES = {
  home: Home, profile: Profile, feed: Feed, match: Match, eligibility: Eligibility,
  gap: (p) => <ToolPanel {...p} tool="gap" intro="See exactly which skills you're missing for a role, why they matter and how to learn them." />,
  interview: (p) => <ToolPanel {...p} tool="interview" intro="Likely interview questions for the role with answer hints tailored to your profile." />,
  cover: (p) => <ToolPanel {...p} tool="cover" intro="An honest, tailored cover letter — the AI never invents experience." />,
  learning: (p) => <ToolPanel {...p} tool="learning" needJob={false} intro="A 4-week plan to close your biggest skill gaps." />,
  resume: Resume, autopilot: Autopilot, ingest: Ingest, saved: Saved, tracker: Tracker, settings: Settings,
}

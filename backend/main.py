import json
from datetime import datetime
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import db, ai
from ai import gemini, AIError

db.init()
app = FastAPI(title="SkillMatch AI")


@app.middleware("http")
async def api_prefix(request, call_next):
    # On Vercel the /api prefix may be stripped before reaching this service; restore it.
    p = request.scope["path"]
    if not p.startswith("/api"):
        request.scope["path"] = "/api" + p
    return await call_next(request)


app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

STATUSES = ["to_apply", "applied", "shortlisted", "interview", "offer", "rejected"]
PANELS = ["home", "profile", "feed", "match", "eligibility", "gap", "resume", "autopilot",
          "interview", "cover", "learning", "ingest", "saved", "tracker", "settings"]


# ---------------- helpers ----------------
def get_profile():
    with db.conn() as c:
        return db.row(c.execute("SELECT * FROM profile WHERE id=1").fetchone())


def save_profile(fields: dict):
    allowed = {"name", "branch", "cgpa", "grad_year", "skills", "interests", "location", "experience_months", "resume_text"}
    fields = {k: v for k, v in fields.items() if k in allowed and v is not None}
    if not fields:
        return get_profile()
    for k in ("skills", "interests"):
        if k in fields:
            v = fields[k]
            if isinstance(v, str):
                v = [s.strip() for s in v.split(",")]
            fields[k] = json.dumps(sorted({s.strip().lower() for s in v if s and s.strip()}))
    for k, t in (("cgpa", float), ("grad_year", int), ("experience_months", int)):
        if k in fields:
            try:
                fields[k] = t(fields[k])
            except (TypeError, ValueError):
                fields.pop(k)
    with db.conn() as c:
        c.execute(f"UPDATE profile SET {', '.join(f'{k}=?' for k in fields)} WHERE id=1", list(fields.values()))
    db.kv_set("recs", None)
    return get_profile()


def all_jobs():
    with db.conn() as c:
        return [db.row(r) for r in c.execute("SELECT * FROM jobs ORDER BY posted DESC")]


def get_job(jid):
    with db.conn() as c:
        j = db.row(c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone())
    if not j:
        raise HTTPException(404, "Job not found")
    return j


def set_status(jid, status, notes=None):
    if status not in STATUSES:
        raise HTTPException(400, f"status must be one of {STATUSES}")
    get_job(jid)
    with db.conn() as c:
        c.execute("INSERT INTO applications (job_id, status, notes, updated) VALUES (?,?,?,?) "
                  "ON CONFLICT(job_id) DO UPDATE SET status=excluded.status, updated=excluded.updated, "
                  "notes=COALESCE(?, applications.notes)",
                  (jid, status, notes or "", datetime.now().isoformat(timespec="seconds"), notes))


def toggle_save(jid, on=True):
    get_job(jid)
    with db.conn() as c:
        if on:
            c.execute("INSERT OR IGNORE INTO saved (job_id) VALUES (?)", (jid,))
        else:
            c.execute("DELETE FROM saved WHERE job_id=?", (jid,))


def recs(force=False):
    cached = db.kv_get("recs")
    if cached and not force:
        return cached
    res, src = ai.recommend(get_profile(), all_jobs())
    out = {"results": res, "source": src, "at": datetime.now().isoformat(timespec="seconds")}
    db.kv_set("recs", out)
    return out


def ai_or_400(prompt, want_json=True, temperature=0.4):
    try:
        return gemini(prompt, want_json, temperature)
    except AIError as e:
        raise HTTPException(400, str(e))


# ---------------- models ----------------
class Profile(BaseModel):
    name: str | None = None
    branch: str | None = None
    cgpa: float | None = None
    grad_year: int | None = None
    skills: list[str] | str | None = None
    interests: list[str] | str | None = None
    location: str | None = None
    experience_months: int | None = None


class Text(BaseModel):
    text: str


class Status(BaseModel):
    status: str
    notes: str | None = None


class Tool(BaseModel):
    tool: str
    job_id: int | None = None


class Chat(BaseModel):
    message: str
    history: list[dict] = []


class Settings(BaseModel):
    api_key: str | None = None
    model: str | None = None


# ---------------- routes ----------------
@app.get("/api/status")
def status():
    s = ai.settings()
    return {"ai": ai.enabled(), "model": s["model"], "key_set": bool(s["api_key"])}


@app.post("/api/settings")
def update_settings(s: Settings):
    if s.api_key is not None:
        db.kv_set("gemini_key", s.api_key.strip())
    if s.model:
        db.kv_set("gemini_model", s.model.strip())
    db.kv_set("recs", None)
    return status()


@app.get("/api/profile")
def profile():
    return get_profile()


@app.put("/api/profile")
def put_profile(p: Profile):
    return save_profile(p.model_dump(exclude_none=True))


@app.get("/api/jobs")
def jobs():
    with db.conn() as c:
        saved = {r[0] for r in c.execute("SELECT job_id FROM saved")}
        apps = {r[0]: r[1] for r in c.execute("SELECT job_id, status FROM applications")}
    return [{**j, "saved": j["id"] in saved, "status": apps.get(j["id"])} for j in all_jobs()]


@app.post("/api/jobs/{jid}/save")
def save_job(jid: int, on: bool = True):
    toggle_save(jid, on)
    return {"ok": True}


@app.get("/api/applications")
def applications():
    with db.conn() as c:
        rows = [dict(r) for r in c.execute("SELECT * FROM applications ORDER BY updated DESC")]
    return [{**r, "job": get_job(r["job_id"])} for r in rows]


@app.post("/api/applications/{jid}")
def update_app(jid: int, s: Status):
    set_status(jid, s.status, s.notes)
    return {"ok": True}


@app.delete("/api/applications/{jid}")
def delete_app(jid: int):
    with db.conn() as c:
        c.execute("DELETE FROM applications WHERE job_id=?", (jid,))
    return {"ok": True}


@app.get("/api/ai/recommend")
def recommend(force: bool = False):
    return recs(force)


@app.post("/api/ai/resume")
def resume(t: Text):
    out = ai_or_400(f"""Extract a student profile from this resume. Return JSON with keys:
name (str), branch (one of CSE, IT, ECE, EEE, AI&DS, MECH, CIVIL or best short form), cgpa (number on 10 scale, 0 if unknown),
grad_year (int, 0 if unknown), skills (list of lowercase skill names), interests (list of short role interests),
location (city), experience_months (int, internships count as experience), summary (2 sentences on strengths).
RESUME:\n{t.text[:15000]}""")
    summary = out.pop("summary", "")
    out["resume_text"] = t.text[:15000]
    return {"profile": save_profile(out), "summary": summary}


@app.post("/api/ai/ingest")
def ingest(t: Text):
    out = ai_or_400(f"""Convert this internship/job posting into a structured listing. Return JSON:
title, company, type ("internship" or "job"), location, remote (bool), skills (lowercase list),
min_cgpa (number, 0 if none), branches (list of short forms like CSE/IT/ECE, [] if any branch),
grad_years (list of ints, [] if any), max_exp_months (int, 0 for freshers), stipend (str), description (<=2 sentences), url (str or "").
POSTING:\n{t.text[:12000]}""")
    with db.conn() as c:
        cur = c.execute(
            "INSERT INTO jobs (title, company, type, location, remote, skills, min_cgpa, branches, grad_years, max_exp_months, stipend, description, source, url, posted) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (out.get("title", "Untitled"), out.get("company", ""), out.get("type", "internship"), out.get("location", ""),
             int(bool(out.get("remote"))), json.dumps([s.lower() for s in out.get("skills", [])]), float(out.get("min_cgpa") or 0),
             json.dumps(out.get("branches", [])), json.dumps(out.get("grad_years", [])), int(out.get("max_exp_months") or 0),
             str(out.get("stipend", "")), out.get("description", ""), "Added via AI", out.get("url", ""), datetime.now().date().isoformat()))
    db.kv_set("recs", None)
    return get_job(cur.lastrowid)


@app.post("/api/ai/tool")
def tool(t: Tool):
    p = get_profile()
    job = get_job(t.job_id) if t.job_id else None
    r = next((x for x in recs()["results"] if job and x["job_id"] == job["id"]), None)
    ctx = f"STUDENT: {json.dumps({k: v for k, v in p.items() if k != 'resume_text'})}\n" + (f"JOB: {json.dumps(job)}\nMATCH: {json.dumps(r)}\n" if job else "")
    prompts = {
        "gap": "Explain the skill gap between the student and this job. Sections: ## Verdict, ## Skills you have, ## Missing skills (each with why it matters and a 1-line way to learn it), ## Eligibility.",
        "interview": "Prepare the student for this interview. Give 8 likely questions (mix of technical on the job's skills and HR), each with a short model-answer hint tailored to the student.",
        "cover": "Write a concise, honest cover letter (max 200 words) from the student for this job. Do not invent experience the student does not have.",
        "learning": "Make a 4-week learning plan to close the student's biggest skill gaps" + (" for this job" if job else " across their top recommended jobs: " + json.dumps(recs()["results"][:5])) + ". Week-by-week, with free resources by name and a mini project.",
    }
    if t.tool not in prompts:
        raise HTTPException(400, "unknown tool")
    text = ai_or_400(f"You are SkillMatch's AI career brain. Use markdown.\n{ctx}TASK: {prompts[t.tool]}", want_json=False, temperature=0.6)
    return {"text": text}


@app.post("/api/ai/autopilot")
def autopilot():
    """AI decides what to do next and executes it: shortlists jobs into the tracker and saves them."""
    rec = recs(force=True)
    p = get_profile()
    with db.conn() as c:
        tracked = [dict(r) for r in c.execute("SELECT job_id, status FROM applications")]
    out = ai_or_400(f"""You are the autopilot of SkillMatch. Decide the student's plan for this week.
STUDENT: {json.dumps({k: v for k, v in p.items() if k != 'resume_text'})}
RANKED JOBS: {json.dumps(rec['results'][:12])}
ALREADY TRACKED: {json.dumps(tracked)}
Return JSON: {{"summary": str, "apply_now": [job_id, max 3 eligible, not already tracked],
"save_for_later": [job_id, max 3], "learn_next": [skill, max 4], "profile_fixes": [str, max 3], "today": [3 short concrete tasks]}}""")
    valid = {j["id"] for j in all_jobs()}
    done = []
    for jid in out.get("apply_now", []):
        if jid in valid and not any(t["job_id"] == jid for t in tracked):
            set_status(jid, "to_apply", "Picked by AI autopilot")
            done.append(f"Added job #{jid} to tracker as To apply")
    for jid in out.get("save_for_later", []):
        if jid in valid:
            toggle_save(jid)
            done.append(f"Saved job #{jid}")
    out["executed"] = done
    return out


AGENT = """You are ROBO, the AI that controls the SkillMatch app (internship & fresher job recommendations).
You decide and act. Reply briefly and helpfully. You can perform actions by listing them in "actions":
- {"type":"open_panel","panel":one of %s}
- {"type":"update_profile","fields":{name,branch,cgpa,grad_year,skills:[...],interests:[...],location,experience_months}}  (only fields to change; skills list REPLACES existing, so include old ones to add)
- {"type":"save_job","job_id":int}
- {"type":"unsave_job","job_id":int}
- {"type":"set_status","job_id":int,"status":one of %s}
- {"type":"refresh_matches"}
- {"type":"filter_jobs","query":str}
- {"type":"run_tool","tool":"gap"|"interview"|"cover"|"learning","job_id":int|null}
Use actions whenever the user asks you to do something; open the relevant panel so they see the result.
Return JSON: {"reply": str, "actions": [...]}"""


@app.post("/api/ai/chat")
def chat(m: Chat):
    p = get_profile()
    rec = db.kv_get("recs")
    jobs_brief = [{"id": j["id"], "title": j["title"], "company": j["company"], "type": j["type"], "location": j["location"]} for j in all_jobs()]
    with db.conn() as c:
        tracked = [dict(r) for r in c.execute("SELECT job_id, status FROM applications")]
        saved = [r[0] for r in c.execute("SELECT job_id FROM saved")]
    ctx = {"profile": {k: v for k, v in p.items() if k != "resume_text"}, "jobs": jobs_brief,
           "top_matches": (rec or {}).get("results", [])[:6], "tracker": tracked, "saved": saved}
    hist = "\n".join(f"{h.get('role')}: {h.get('text')}" for h in m.history[-8:])
    out = ai_or_400(f"{AGENT % (PANELS, STATUSES)}\nAPP STATE: {json.dumps(ctx)}\nCONVERSATION:\n{hist}\nuser: {m.message}", temperature=0.5)
    ui, log = [], []
    for a in out.get("actions", []) or []:
        t = a.get("type")
        try:
            if t == "update_profile":
                save_profile(a.get("fields", {})); log.append("Profile updated")
            elif t == "save_job":
                toggle_save(int(a["job_id"])); log.append(f"Saved job #{a['job_id']}")
            elif t == "unsave_job":
                toggle_save(int(a["job_id"]), False); log.append(f"Unsaved job #{a['job_id']}")
            elif t == "set_status":
                set_status(int(a["job_id"]), a["status"]); log.append(f"Job #{a['job_id']} → {a['status']}")
            elif t == "refresh_matches":
                recs(force=True); log.append("Matches recomputed")
            elif t in ("open_panel", "filter_jobs", "run_tool"):
                ui.append(a)
        except (HTTPException, KeyError, ValueError, TypeError) as e:
            log.append(f"Could not {t}: {getattr(e, 'detail', e)}")
    return {"reply": out.get("reply", ""), "ui_actions": ui, "executed": log}

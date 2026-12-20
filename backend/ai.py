"""The brain: every decision goes to Gemini. A local weighted scorer is only a fallback
so the app still works when no Gemini key is configured or the API fails."""
import json, os, re
from datetime import date
import httpx
from db import kv_get

DEFAULT_MODEL = "gemini-3.5-flash-lite"


def settings():
    return {
        "api_key": kv_get("gemini_key") or os.getenv("GEMINI_API_KEY", ""),
        "model": kv_get("gemini_model") or os.getenv("GEMINI_MODEL", DEFAULT_MODEL),
    }


def enabled():
    return bool(settings()["api_key"])


class AIError(Exception):
    pass


def gemini(prompt: str, want_json=True, temperature=0.3):
    s = settings()
    if not s["api_key"]:
        raise AIError("No Gemini API key configured")
    body = {
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": temperature},
    }
    if want_json:
        body["generationConfig"]["responseMimeType"] = "application/json"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{s['model']}:generateContent"
    try:
        r = httpx.post(url, json=body, headers={"x-goog-api-key": s["api_key"]}, timeout=90)
    except httpx.HTTPError as e:
        raise AIError(f"Network error: {e}")
    if r.status_code != 200:
        raise AIError(f"Gemini {r.status_code}: {r.text[:300]}")
    try:
        text = "".join(p.get("text", "") for p in r.json()["candidates"][0]["content"]["parts"])
    except (KeyError, IndexError):
        raise AIError("Gemini returned no content")
    if not want_json:
        return text
    text = re.sub(r"^```(?:json)?|```$", "", text.strip(), flags=re.M).strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise AIError("Gemini returned invalid JSON")


# ---------------- local fallback (weighted scoring) ----------------
def norm(xs):
    return {x.strip().lower() for x in xs if x and x.strip()}


def eligibility(p, j):
    notes = []
    if j["min_cgpa"] and p["cgpa"] and p["cgpa"] < j["min_cgpa"]:
        notes.append(f"CGPA {p['cgpa']} below required {j['min_cgpa']}")
    if j["branches"] and p["branch"] and p["branch"].lower() not in {b.lower() for b in j["branches"]}:
        notes.append(f"Branch {p['branch']} not in {', '.join(j['branches'])}")
    if j["grad_years"] and p["grad_year"] and p["grad_year"] not in j["grad_years"]:
        notes.append(f"Graduation year {p['grad_year']} not in {j['grad_years']}")
    if p["experience_months"] > (j["max_exp_months"] or 0) and j["type"] == "job" and j["max_exp_months"]:
        notes.append("Experience above fresher limit")
    return (not notes), notes


def local_score(p, j):
    ps, js = norm(p["skills"]), norm(j["skills"])
    matched, missing = sorted(ps & js), sorted(js - ps)
    skill = len(matched) / len(js) if js else 0.5
    text = (j["title"] + " " + j["description"]).lower()
    interest = 1.0 if any(i.lower() in text for i in p["interests"]) else 0.0
    loc = 1.0 if j["remote"] or (p["location"] and p["location"].lower() in j["location"].lower()) else 0.3
    cg = 1.0 if not j["min_cgpa"] else max(0, min(1, (p["cgpa"] - j["min_cgpa"] + 1) / 2))
    try:
        age = (date.today() - date.fromisoformat(j["posted"])).days
    except ValueError:
        age = 30
    fresh = max(0, 1 - age / 30)
    ok, notes = eligibility(p, j)
    score = round(100 * (0.5 * skill + 0.15 * interest + 0.1 * loc + 0.15 * cg + 0.1 * fresh))
    if not ok:
        score = round(score * 0.5)
    return {
        "job_id": j["id"], "score": score, "eligible": ok, "eligibility_notes": notes,
        "matched_skills": matched, "missing_skills": missing,
        "reason": f"Matches {len(matched)}/{len(js)} required skills" + ("" if ok else "; not eligible"),
    }


def recommend(p, jobs):
    """Gemini ranks every job for this student. Returns (results, source)."""
    if enabled():
        compact = [{k: j[k] for k in ("id", "title", "company", "type", "location", "remote", "skills", "min_cgpa", "branches", "grad_years", "max_exp_months", "description", "posted")} for j in jobs]
        prompt = f"""You are the decision engine of SkillMatch, a fresher internship/job recommender.
Today is {date.today()}. Decide for EVERY job how well it fits this student.
Rules: eligibility is strict (CGPA >= min_cgpa if set, branch in branches if list non-empty,
grad_year in grad_years if non-empty, experience within max_exp_months for jobs). Treat related
skills sensibly (e.g. "ml" = "machine learning", knowing React implies JavaScript basics).
Score 0-100 using skill fit, interests, location/remote, CGPA margin and freshness; ineligible jobs score at most 40.
STUDENT: {json.dumps(p)}
JOBS: {json.dumps(compact)}
Return JSON array, one object per job: {{"job_id": int, "score": int, "eligible": bool,
"eligibility_notes": [str], "matched_skills": [str], "missing_skills": [str], "reason": "one short sentence"}}"""
        try:
            out = gemini(prompt)
            by_id = {o.get("job_id"): o for o in out if isinstance(o, dict)}
            res = []
            for j in jobs:
                o = by_id.get(j["id"])
                if not o:
                    o = local_score(p, j)
                o["score"] = int(max(0, min(100, o.get("score", 0))))
                for k in ("eligibility_notes", "matched_skills", "missing_skills"):
                    o.setdefault(k, [])
                o.setdefault("reason", "")
                o["eligible"] = bool(o.get("eligible", True))
                res.append(o)
            return sorted(res, key=lambda r: -r["score"]), "gemini"
        except AIError as e:
            print("recommend fallback:", e)
    return sorted((local_score(p, j) for j in jobs), key=lambda r: -r["score"]), "local"

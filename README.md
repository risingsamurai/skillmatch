# SkillMatch AI — Gemini-controlled internship & job platform

**🚀 Live demo: https://skillmatch-alpha-lake.vercel.app**

Black, robot-hub UI (React + Vite) on a FastAPI + SQLite backend. **Gemini makes the decisions**:
ranking, eligibility, skill gaps, resume parsing, listing ingestion, autopilot planning, and
the ROBO command bar, which can act on the whole app (update profile, save/track jobs, open panels, run tools).
A local weighted scorer is used only as a fallback when no Gemini key is set.

## Run
1. Backend: `backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --port 8000`
2. Frontend: `npm --prefix frontend run dev` → http://localhost:5173
3. Click **AI offline — add key** (top right), paste a Gemini key from https://aistudio.google.com/apikey.
   (Or set the `GEMINI_API_KEY` environment variable before starting the backend.)

First-time setup on a new machine: `uv venv --python 3.12 backend\.venv`, `uv pip install --python backend\.venv\Scripts\python.exe -r backend\requirements.txt`, `npm --prefix frontend install`.

## Features
- **AI ring (glowing):** AI Match, Eligibility AI, Skill Gap, Interview Coach, Learning Path, Cover Letter, Resume Scan, Autopilot
- **App ring:** Dashboard, Job Feed (search/filter/sort), Saved Jobs, Application Tracker (kanban), Ask ROBO, Add Listing, Settings, My Profile
- The 12 seeded jobs are sample listings with made-up companies; add real ones via **Add Listing**.

import json, sqlite3, os
from datetime import date, timedelta

DB_PATH = "/tmp/skillmatch.db" if os.getenv("VERCEL") else os.path.join(os.path.dirname(__file__), "skillmatch.db")


def conn():
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


SCHEMA = """
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT DEFAULT '', branch TEXT DEFAULT '', cgpa REAL DEFAULT 0,
  grad_year INTEGER DEFAULT 0, skills TEXT DEFAULT '[]', interests TEXT DEFAULT '[]',
  location TEXT DEFAULT '', experience_months INTEGER DEFAULT 0, resume_text TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT, company TEXT, type TEXT, location TEXT, remote INTEGER DEFAULT 0,
  skills TEXT DEFAULT '[]', min_cgpa REAL DEFAULT 0, branches TEXT DEFAULT '[]',
  grad_years TEXT DEFAULT '[]', max_exp_months INTEGER DEFAULT 12, stipend TEXT DEFAULT '',
  description TEXT DEFAULT '', source TEXT DEFAULT '', url TEXT DEFAULT '', posted TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS applications (
  job_id INTEGER PRIMARY KEY, status TEXT, notes TEXT DEFAULT '', updated TEXT
);
CREATE TABLE IF NOT EXISTS saved (job_id INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
"""

JSON_FIELDS = {"skills", "interests", "branches", "grad_years"}


def row(r):
    if r is None:
        return None
    d = dict(r)
    for f in JSON_FIELDS & d.keys():
        d[f] = json.loads(d[f] or "[]")
    if "remote" in d:
        d["remote"] = bool(d["remote"])
    return d


def kv_get(k, default=None):
    with conn() as c:
        r = c.execute("SELECT v FROM kv WHERE k=?", (k,)).fetchone()
    return json.loads(r["v"]) if r else default


def kv_set(k, v):
    with conn() as c:
        c.execute("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", (k, json.dumps(v)))


def _d(days):
    return (date.today() - timedelta(days=days)).isoformat()


CSE = ["CSE", "IT", "ECE", "AI&DS"]
SEED = [
    ("Frontend Developer Intern", "PixelForge Labs", "internship", "Bengaluru", 1, ["react", "javascript", "html", "css", "git"], 6.5, CSE, [2026, 2027], 0, "₹20,000/month", "Build UI components for a design-tools product using React and Vite."),
    ("Backend Python Intern", "Datanest", "internship", "Pune", 0, ["python", "fastapi", "sql", "git"], 7.0, CSE, [2026, 2027], 0, "₹25,000/month", "Build REST APIs with FastAPI and PostgreSQL for an analytics platform."),
    ("Machine Learning Intern", "NeuronWorks", "internship", "Hyderabad", 1, ["python", "pandas", "scikit-learn", "machine learning", "numpy"], 7.5, ["CSE", "AI&DS", "IT"], [2026, 2027], 0, "₹30,000/month", "Train and evaluate classical ML models on tabular data; work with data pipelines."),
    ("Graduate Software Engineer", "Cloudlane Systems", "job", "Chennai", 0, ["java", "dsa", "sql", "oop", "git"], 6.0, CSE + ["EEE"], [2026], 0, "₹7 LPA", "Fresher role on a backend team; strong DSA and OOP fundamentals required."),
    ("Data Analyst – Fresher", "Metricly", "job", "Mumbai", 0, ["sql", "excel", "python", "power bi", "statistics"], 6.0, [], [2025, 2026], 12, "₹5.5 LPA", "Build dashboards and reports; any branch welcome with strong SQL."),
    ("Full Stack Intern", "Shipwise", "internship", "Remote", 1, ["react", "node.js", "mongodb", "javascript", "rest api"], 6.0, [], [2026, 2027, 2028], 0, "₹15,000/month", "Ship features end to end across a React front end and Node back end."),
    ("Embedded Systems Intern", "VoltEdge", "internship", "Bengaluru", 0, ["c", "embedded c", "microcontrollers", "rtos"], 7.0, ["ECE", "EEE"], [2026, 2027], 0, "₹18,000/month", "Firmware for IoT sensors on ARM microcontrollers."),
    ("Cloud / DevOps Trainee", "Stackrise", "job", "Noida", 1, ["linux", "docker", "aws", "git", "bash"], 6.5, CSE, [2026], 6, "₹6 LPA", "Maintain CI/CD pipelines and containerised services on AWS."),
    ("UI/UX Design Intern", "Folio Studio", "internship", "Remote", 1, ["figma", "ui design", "prototyping", "user research"], 0, [], [2026, 2027, 2028], 0, "₹12,000/month", "Design flows and high-fidelity prototypes for mobile apps."),
    ("Android Developer Intern", "Appify", "internship", "Kochi", 0, ["kotlin", "android", "java", "git"], 6.5, CSE, [2026, 2027], 0, "₹15,000/month", "Build features for a consumer Android app with Jetpack Compose."),
    ("Associate Data Scientist", "InsightGrid", "job", "Bengaluru", 0, ["python", "machine learning", "statistics", "sql", "deep learning"], 8.0, ["CSE", "AI&DS"], [2026], 0, "₹10 LPA", "Fresher DS role: modelling, experiments and stakeholder reporting."),
    ("Cybersecurity Intern", "ShieldOps", "internship", "Delhi", 1, ["networking", "linux", "python", "security"], 7.0, CSE, [2026, 2027], 0, "₹20,000/month", "Assist the SOC team with log analysis and vulnerability assessment."),
]


def init():
    with conn() as c:
        c.executescript(SCHEMA)
        c.execute("INSERT OR IGNORE INTO profile (id) VALUES (1)")
        if c.execute("SELECT COUNT(*) FROM jobs").fetchone()[0] == 0:
            for i, s in enumerate(SEED):
                c.execute(
                    "INSERT INTO jobs (title, company, type, location, remote, skills, min_cgpa, branches, grad_years, max_exp_months, stipend, description, source, url, posted) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (s[0], s[1], s[2], s[3], s[4], json.dumps(s[5]), s[6], json.dumps(s[7]), json.dumps(s[8]), s[9], s[10], s[11], "Sample listing", "", _d(i)),
                )

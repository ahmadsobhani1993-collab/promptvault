import hashlib
import hmac
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import tempfile
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

SECRET = os.environ["OCR_SECRET"].encode()
ORIGINS = os.environ.get("OCR_ORIGINS", "https://promptsfa.ir").split(",")
MAX_MB, MAX_PAGES, JOB_TIMEOUT, MAX_QUEUE = 40, 30, 900, 3
DEFAULT_WORK = Path(tempfile.gettempdir()) / "ketab-jobs" if os.name == "nt" else Path("/var/tmp/ketab-jobs")
WORK = Path(os.environ.get("OCR_WORK_DIR", str(DEFAULT_WORK)))
WORK.mkdir(parents=True, exist_ok=True)

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

jobs: dict[str, dict] = {}
q: "queue.Queue[str]" = queue.Queue()


def check_token(token: str):
    try:
        exp, sig = token.split(".")
        good = hmac.new(SECRET, exp.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, good) or int(exp) < time.time():
            raise ValueError
    except Exception:
        raise HTTPException(401, "توکن نامعتبر است")


def runner():
    while True:
        jid = q.get()
        j = jobs[jid]
        d = WORK / jid
        j["status"] = "running"
        try:
            p = subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).with_name("worker.py")),
                    str(d / "in.pdf"),
                    str(d / "out"),
                    str(j["first"]),
                    str(j["last"]),
                    str(MAX_PAGES),
                ],
                capture_output=True,
                text=True,
                timeout=JOB_TIMEOUT,
            )
            if p.returncode != 0:
                raise RuntimeError((p.stderr or "خطای ناشناخته").strip()[-400:])
            j["md"] = (d / "out" / "result.md").read_text("utf-8")
            docx_source = d / "out" / "book.docx"
            docx_path = WORK / f"{jid}.docx"
            shutil.copyfile(docx_source, docx_path)
            j["docx_path"] = str(docx_path)
            j["status"] = "done"
        except Exception as e:
            j["status"], j["error"] = "error", str(e)
        finally:
            shutil.rmtree(d, ignore_errors=True)
            j["t"] = time.time()
            expired = [k for k, v in jobs.items() if v.get("t", time.time()) < time.time() - 1800]
            for k in expired:
                old_job = jobs.pop(k, None)
                if old_job and old_job.get("docx_path"):
                    Path(old_job["docx_path"]).unlink(missing_ok=True)


threading.Thread(target=runner, daemon=True).start()


@app.get("/health")
def health():
    return {"ok": True, "queued": q.qsize()}


@app.post("/jobs")
async def create(
    file: UploadFile = File(...),
    first: int = Form(0),
    last: int = Form(0),
    authorization: str = Header(""),
):
    check_token(authorization.removeprefix("Bearer "))
    if q.qsize() >= MAX_QUEUE:
        raise HTTPException(429, "سرور مشغول است")
    jid = uuid.uuid4().hex
    d = WORK / jid
    d.mkdir()
    size = 0
    with (d / "in.pdf").open("wb") as f:
        while chunk := await file.read(1 << 20):
            size += len(chunk)
            if size > MAX_MB << 20:
                shutil.rmtree(d, ignore_errors=True)
                raise HTTPException(413, "فایل خیلی بزرگ است")
            f.write(chunk)
    jobs[jid] = {"status": "queued", "first": first, "last": last}
    q.put(jid)
    return {"id": jid}


@app.get("/jobs/{jid}")  # the 128-bit id is unguessable, so no token is needed for polling
def status(jid: str):
    j = jobs.get(jid)
    if not j:
        raise HTTPException(404, "پیدا نشد")
    return {k: j.get(k) for k in ("status", "md", "error")}


@app.get("/jobs/{jid}/docx")
def download_docx(jid: str):
    j = jobs.get(jid)
    if not j:
        raise HTTPException(404, "پیدا نشد")
    if j.get("status") != "done":
        raise HTTPException(409, "پردازش هنوز کامل نشده است")
    path = j.get("docx_path")
    if not path or not Path(path).is_file():
        raise HTTPException(404, "فایل Word پیدا نشد")
    return FileResponse(
        path,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename="ketab-ocr.docx",
    )

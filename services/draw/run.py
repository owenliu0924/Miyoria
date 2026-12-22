"""Her drawing service: jobs in over HTTP, one at a time, each drawn by KohakuMossTrainer's sampler.

    POST /jobs            {"prompt", "negative"?, "size": [height, width], "seeds": [1, 2], "lora"?: 0.8}
                          -> 201 {"id"}; 429 when MAX_WAITING wait
    GET  /jobs/<id>       {"id", "state": "queued|running|done|failed|cancelled", "files": 2, "error"}
    GET  /jobs/<id>/<n>   the n-th picture (PNG)
    DELETE /jobs/<id>     cancels it; a running one is stopped and the card freed at once
    GET  /health          {"ok", "running", "waiting"}

The sampler is a process per job: loading takes about a minute, and nothing holds video memory
between jobs. Jobs live in memory; the last KEEP_JOBS keep their files, in a folder of the temp
directory that goes with this process. Whoever asked copies the picture away.

Settings, all from the environment (host.toml `env`):
    DRAW_TRAINER   KohakuMossTrainer's folder (its sampler is scripts/sample/sample.py)
    DRAW_WEIGHTS   the models folder (diffusion_models/, text_encoders/, vae/)
    DRAW_MODEL     the diffusion model's file name in it
    DRAW_LORA      a LoRA file (optional)
    DRAW_MEMORY    the sampler's memory profile; the default streams the model through the card and
                   needs about 4 GB of it
    DRAW_STEPS, DRAW_CFG, DRAW_TIMEOUT_S
"""

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import uuid
from collections import OrderedDict
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BODY = 64 * 1024
MAX_WAITING = 50
KEEP_JOBS = 50
SIDES = (512, 2048)


def settings(env=os.environ):
    need = {k: env.get(k, "") for k in ("DRAW_TRAINER", "DRAW_WEIGHTS", "DRAW_MODEL")}
    missing = [k for k, v in need.items() if not v]
    if missing:
        raise SystemExit(f"set {', '.join(missing)} in host.toml [services.draw] env")
    return {
        "trainer": Path(need["DRAW_TRAINER"]),
        "weights": need["DRAW_WEIGHTS"],
        "model": need["DRAW_MODEL"],
        "lora": env.get("DRAW_LORA", ""),
        "memory": env.get("DRAW_MEMORY", "ckpt-ring4-actoff-optstream-gradoff"),
        "steps": int(env.get("DRAW_STEPS", "50")),
        "cfg": float(env.get("DRAW_CFG", "3.5")),
        "timeout_s": float(env.get("DRAW_TIMEOUT_S", "1200")),
    }


def checked(body):
    """The job a request asks for; ValueError says what is wrong with it."""
    if not isinstance(body, dict):
        raise ValueError("a JSON object is needed")
    prompt, negative = body.get("prompt"), body.get("negative", "")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 8000:
        raise ValueError("prompt: 1 to 8000 characters")
    if not isinstance(negative, str) or len(negative) > 4000:
        raise ValueError("negative: at most 4000 characters")
    size = body.get("size", [1232, 880])
    whole = lambda v: isinstance(v, int) and not isinstance(v, bool)
    if not (isinstance(size, list) and len(size) == 2 and all(whole(s) and SIDES[0] <= s <= SIDES[1] and s % 16 == 0 for s in size)):
        raise ValueError(f"size: [height, width], multiples of 16 from {SIDES[0]} to {SIDES[1]}")
    seeds = body.get("seeds", [1])
    if not (isinstance(seeds, list) and 1 <= len(seeds) <= 4 and all(whole(s) and 0 <= s < 2**32 for s in seeds)):
        raise ValueError("seeds: 1 to 4 whole numbers")
    lora = body.get("lora", 0.8)
    if isinstance(lora, bool) or not isinstance(lora, (int, float)) or not 0 <= lora <= 2:
        raise ValueError("lora: 0 to 2")
    return {"prompt": prompt, "negative": negative, "size": size, "seeds": seeds, "lora": float(lora)}


def config_text(job, folder, cfg):
    """The sampler's config file. Values are written with repr: nothing of a request is code."""
    adapters = [(cfg["lora"], job["lora"])] if cfg["lora"] and job["lora"] > 0 else []
    values = {
        "WEIGHTS": cfg["weights"], "VARIANT": "base", "TRANSFORMER": cfg["model"], "ADAPTERS": adapters,
        "ADAPTER_MODE": "bypass", "MEMORY_PROFILE": cfg["memory"],
        "PROMPTS_FILE": str(folder / "prompts.json"), "OUT": str(folder / "out"),
        "STEPS": cfg["steps"], "CFG": cfg["cfg"], "SHIFT": 5.0, "BATCH": 1, "PROGRESS": False,
    }
    return "".join(f"{k} = {v!r}\n" for k, v in values.items())


def sampler(config):
    """KohakuEngine's runner, installed beside this Python."""
    runner = Path(sys.executable).with_name("kogine.exe" if os.name == "nt" else "kogine")
    return [str(runner), "run", "scripts/sample/sample.py", "--config", str(config)]


def end(process):
    """Ends a sampler with everything under it: the runner only starts the Python that draws."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        process.kill()
        return
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


class Desk:
    """The queue, and the one thread that draws."""

    def __init__(self, cfg, root, command=None):
        self.cfg, self.root = cfg, Path(root)
        self.command = command or sampler
        self.jobs, self.lock, self.wake = OrderedDict(), threading.Lock(), threading.Condition()
        self.process = None
        threading.Thread(target=self._work, daemon=True).start()

    def add(self, job):
        with self.lock:
            if sum(j["state"] == "queued" for j in self.jobs.values()) >= MAX_WAITING:
                return None
            jid = uuid.uuid4().hex
            self.jobs[jid] = {"id": jid, "state": "queued", "error": None, "paths": [], "job": job}
            over = [k for k, j in self.jobs.items() if j["state"] in ("done", "failed", "cancelled")][: max(0, len(self.jobs) - KEEP_JOBS)]
            for k in over:
                for p in self.jobs.pop(k)["paths"]:
                    p.unlink(missing_ok=True)
        with self.wake:
            self.wake.notify()
        return jid

    def cancel(self, jid):
        with self.lock:
            j = self.jobs.get(jid)
            if j is None:
                return False
            if j["state"] == "running" and self.process is not None:
                end(self.process)
            if j["state"] in ("queued", "running"):
                j["state"] = "cancelled"
            return True

    def counts(self):
        with self.lock:
            states = [j["state"] for j in self.jobs.values()]
        return {"ok": True, "running": states.count("running"), "waiting": states.count("queued")}

    def _next(self):
        with self.lock:
            for j in self.jobs.values():
                if j["state"] == "queued":
                    j["state"] = "running"
                    return j
        return None

    def _work(self):
        while True:
            j = self._next()
            if j is None:
                with self.wake:
                    self.wake.wait(1.0)
                continue
            try:
                paths, error = self._draw(j), None
            except Exception as e:  # one bad job never stops the ones after it
                paths, error = [], str(e)[:500]
            with self.lock:
                if j["state"] == "running":
                    j.update(state="failed" if error else "done", error=error, paths=paths)

    def _draw(self, j):
        job, folder = j["job"], self.root / j["id"]
        folder.mkdir(parents=True)
        items = [{"prompt": job["prompt"], "negative": job["negative"], "size": job["size"], "seed": s} for s in job["seeds"]]
        (folder / "prompts.json").write_text(json.dumps(items), encoding="utf-8")
        config = folder / "config.py"
        config.write_text(config_text(job, folder, self.cfg), encoding="utf-8")
        log = folder / "log.txt"
        with log.open("wb") as out:
            with self.lock:
                if j["state"] != "running":
                    return []
                self.process = subprocess.Popen(self.command(config), cwd=self.cfg["trainer"], stdout=out, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True)
            try:
                code = self.process.wait(self.cfg["timeout_s"])
            except subprocess.TimeoutExpired:
                end(self.process)
                self.process.wait()
                raise RuntimeError(f"not done after {self.cfg['timeout_s']:.0f} s") from None
            finally:
                with self.lock:
                    self.process = None
        paths = sorted((folder / "out").glob("*.png")) if (folder / "out").is_dir() else []
        if code != 0 or len(paths) != len(items):
            tail = log.read_text(encoding="utf-8", errors="replace").strip().splitlines()[-3:]
            raise RuntimeError(f"the sampler ended with {code}: {' | '.join(tail)}")
        return paths

    def stop(self):
        with self.lock:
            if self.process is not None:
                end(self.process)


def handler(desk):
    class Handler(BaseHTTPRequestHandler):
        def _json(self, status, body):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _job(self):
            m = re.fullmatch(r"/jobs/([0-9a-f]{32})(?:/(\d))?", self.path)
            with desk.lock:
                return (dict(desk.jobs[m[1]]), m[2]) if m and m[1] in desk.jobs else (None, None)

        def do_GET(self):
            if self.path == "/health":
                return self._json(200, desk.counts())
            j, n = self._job()
            if j is None or (n is not None and int(n) >= len(j["paths"])):
                return self._json(404, {"error": "no such job or picture"})
            if n is None:
                return self._json(200, {"id": j["id"], "state": j["state"], "files": len(j["paths"]), "error": j["error"]})
            data = j["paths"][int(n)].read_bytes()
            self.send_response(200)
            self.send_header("content-type", "image/png")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            # A web page open on this machine cannot send this type without asking first.
            if self.path != "/jobs" or self.headers.get("content-type", "").split(";")[0] != "application/json":
                return self._json(404, {"error": "POST /jobs with application/json"})
            length = int(self.headers.get("content-length") or 0)
            if not 0 < length <= MAX_BODY:
                return self._json(413, {"error": "too large or empty"})
            try:
                jid = desk.add(checked(json.loads(self.rfile.read(length))))
            except ValueError as e:
                return self._json(400, {"error": str(e)})
            return self._json(201, {"id": jid}) if jid else self._json(429, {"error": "too many jobs wait"})

        def do_DELETE(self):
            j, n = self._job()
            if j is None or n is not None or not desk.cancel(j["id"]):
                return self._json(404, {"error": "no such job"})
            return self._json(200, {"id": j["id"]})

        def log_message(self, *args):
            pass

    return Handler


def main():
    cfg = settings()
    # What a run that was killed left behind.
    for old in Path(tempfile.gettempdir()).glob("miyoria-draw-*"):
        shutil.rmtree(old, ignore_errors=True)
    with tempfile.TemporaryDirectory(prefix="miyoria-draw-", ignore_cleanup_errors=True) as root:
        desk = Desk(cfg, root)
        port = int(os.environ.get("PORT", "8786"))
        server = ThreadingHTTPServer(("127.0.0.1", port), handler(desk))
        print(f"draw on http://127.0.0.1:{port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            desk.stop()


if __name__ == "__main__":
    main()

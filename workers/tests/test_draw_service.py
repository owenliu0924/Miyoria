"""services/draw: what a job may say, one job at a time, a failure and a cancel, over real HTTP."""

import importlib.util
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import pytest

PATH = Path(__file__).parents[2] / "services" / "draw" / "run.py"
spec = importlib.util.spec_from_file_location("draw_service", PATH)
draw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(draw)

# Stands in for the sampler: writes one file per item, breaks or hangs when the prompt says so.
FAKE = """
import json, sys, time, pathlib
c = {}; exec(open(sys.argv[1], encoding="utf-8").read(), c)
items = json.load(open(c["PROMPTS_FILE"], encoding="utf-8"))
if items[0]["prompt"] == "break": sys.exit("out of memory")
if items[0]["prompt"] == "hang":
    # Like the real runner, which starts another Python for the work.
    import subprocess
    child = "import sys, time, pathlib; time.sleep(4); pathlib.Path(sys.argv[1]).write_text('still here')"
    subprocess.run([sys.executable, "-c", child, str(pathlib.Path(sys.argv[1]).with_name("child.txt"))])
out = pathlib.Path(c["OUT"]); out.mkdir()
for i, item in enumerate(items): (out / f"{i}_{item['seed']}.png").write_bytes(b"png" + str(item["seed"]).encode())
"""


@pytest.fixture
def service(tmp_path):
    fake = tmp_path / "fake.py"
    fake.write_text(FAKE)
    cfg = {"trainer": tmp_path, "weights": "w", "model": "m", "lora": "l'ora", "memory": "low", "steps": 2, "cfg": 3.5, "timeout_s": 30}
    desk = draw.Desk(cfg, tmp_path / "jobs", lambda config: [sys.executable, str(fake), str(config)])
    server = ThreadingHTTPServer(("127.0.0.1", 0), draw.handler(desk))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_address[1]}"

    def call(method, path, body=None, kind="application/json"):
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(base + path, data, {"content-type": kind}, method=method)
        try:
            with urllib.request.urlopen(request, timeout=10) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    yield call
    desk.stop()
    server.shutdown()
    server.server_close()


def ended(call, jid):
    for _ in range(200):
        job = json.loads(call("GET", f"/jobs/{jid}")[1])
        if job["state"] not in ("queued", "running"):
            return job
        time.sleep(0.05)
    raise AssertionError("the job did not end")


def test_draws_each_seed_and_serves_the_pictures(service):
    status, body = service("POST", "/jobs", {"prompt": "a 'quoted' cat", "seeds": [7, 8]})
    assert status == 201
    jid = json.loads(body)["id"]
    assert ended(service, jid) == {"id": jid, "state": "done", "files": 2, "error": None}
    assert service("GET", f"/jobs/{jid}/1") == (200, b"png8")
    assert service("GET", f"/jobs/{jid}/2")[0] == 404


def test_a_failed_job_says_why_and_the_next_one_runs(service):
    bad = json.loads(service("POST", "/jobs", {"prompt": "break"})[1])["id"]
    good = json.loads(service("POST", "/jobs", {"prompt": "fine"})[1])["id"]
    assert "out of memory" in ended(service, bad)["error"]
    assert ended(service, good)["state"] == "done"


def test_a_running_job_can_be_cancelled(service, tmp_path):
    hung = json.loads(service("POST", "/jobs", {"prompt": "hang"})[1])["id"]
    after = json.loads(service("POST", "/jobs", {"prompt": "fine"})[1])["id"]
    time.sleep(0.5)
    assert service("DELETE", f"/jobs/{hung}")[0] == 200
    assert ended(service, after)["state"] == "done"
    assert json.loads(service("GET", f"/jobs/{hung}")[1])["state"] == "cancelled"
    # What the runner started is gone too.
    time.sleep(4)
    assert list(tmp_path.rglob("child.txt")) == []


@pytest.mark.parametrize(
    "body",
    [
        [],
        {"prompt": " "},
        {"prompt": "x", "size": [1000, 880]},
        {"prompt": "x", "size": [4096, 880]},
        {"prompt": "x", "seeds": []},
        {"prompt": "x", "seeds": [True]},
        {"prompt": "x", "lora": 9},
    ],
)
def test_a_wrong_job_is_refused(service, body):
    assert service("POST", "/jobs", body)[0] == 400


def test_a_form_post_from_a_web_page_is_refused(service):
    assert service("POST", "/jobs", {"prompt": "x"}, "text/plain")[0] == 404

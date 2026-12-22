"""Starts osu-rl's test mode: from the folder its virtual environment is in, as its own guide does."""

import os
import runpy
import sys
from pathlib import Path

# Maps come from the mirror Core's osu module searches; the machine's own setting wins.
MIRROR = {
    "OSU_RL_MIRROR_LOOKUP": "https://osu.direct/api/v2/b/{id}",
    "OSU_RL_MIRROR_SET": "https://osu.direct/api/v2/s/{id}",
    "OSU_RL_MIRROR_DOWNLOAD": "https://osu.direct/api/d/{set}?noVideo=1",
}

if __name__ == "__main__":
    project = Path(sys.prefix).parent
    if not (project / "testmode").is_dir():
        sys.exit(f"{project} is not osu-rl: `python` in host.toml must name the .venv inside it")
    for name, value in MIRROR.items():
        os.environ.setdefault(name, value)
    os.chdir(project)
    sys.path[0] = str(project)
    sys.argv = ["testmode"]
    runpy.run_module("testmode", run_name="__main__")

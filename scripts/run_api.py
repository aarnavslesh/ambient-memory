import os
import sys

PROJECT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

# Double-fork so the server becomes a true background daemon and the
# calling shell returns immediately.
try:
    if os.fork() > 0:
        sys.exit(0)
except OSError as e:
    print(f"fork 1 failed: {e}", file=sys.stderr)
    sys.exit(1)

os.setsid()
os.umask(0)

try:
    if os.fork() > 0:
        sys.exit(0)
except OSError as e:
    print(f"fork 2 failed: {e}", file=sys.stderr)
    sys.exit(1)

os.chdir(PROJECT_DIR)

sys.stdout.flush()
sys.stderr.flush()

with open("/tmp/ambient_api.log", "a") as f:
    os.dup2(f.fileno(), 1)
    os.dup2(f.fileno(), 2)

if PROJECT_DIR not in sys.path:
    sys.path.insert(0, PROJECT_DIR)

import phase4_api as api
import uvicorn

uvicorn.run(api.app, host="127.0.0.1", port=8000, log_level="warning")

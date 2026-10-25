import os
import sys
import subprocess

FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))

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

os.chdir(FRONTEND_DIR)

sys.stdout.flush()
sys.stderr.flush()

with open("/tmp/ambient_vite.log", "a") as f:
    os.dup2(f.fileno(), 1)
    os.dup2(f.fileno(), 2)

env = os.environ.copy()
env["NODE_ENV"] = "development"

vite_bin = os.path.join(FRONTEND_DIR, "node_modules", ".bin", "vite")
subprocess.Popen(
    [vite_bin, "--host", "127.0.0.1", "--strictPort"],
    env=env,
    cwd=FRONTEND_DIR,
)
sys.exit(0)

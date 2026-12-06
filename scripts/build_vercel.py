"""Build the existing React app; Vercel runs Django collectstatic afterwards."""
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
subprocess.run(['npm', 'ci', '--no-audit', '--no-fund'], cwd=root / 'frontend', check=True)
subprocess.run(['npm', 'run', 'build'], cwd=root / 'frontend', check=True)
target = root / 'backend' / 'templates'
target.mkdir(exist_ok=True)
shutil.copyfile(root / 'frontend' / 'dist' / 'index.html', target / 'index.html')
# Database migrations and dataset imports are release steps, never build hooks.

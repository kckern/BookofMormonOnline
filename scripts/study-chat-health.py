#!/usr/bin/env python3
"""Run the production Study Groups report using the homeserver's existing SSH helper."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
window = sys.argv[1] if len(sys.argv) == 2 else "1h"
if len(sys.argv) > 2 or window not in ("15m", "1h", "6h", "24h", "7d"):
    sys.exit("Usage: python3 scripts/study-chat-health.py [15m|1h|6h|24h|7d]")
command = """
exec ssh -F none -T -i "$PROD_KEY_FILE" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o ConnectTimeout=10 -o HostKeyAlias=bom-prod -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile="$HOME/.ssh/bom_secrets_known_hosts" \
    "ubuntu@$PROD_HOST" python3 - "$1"
"""
runtime = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
with tempfile.TemporaryDirectory(dir=runtime) as tmp:
    with (root / "ops/telemetry/study-chat.py").open("rb") as report:
        result = subprocess.run(
            [root / "scripts/with-prod-secrets.sh", "ssh", "--", "bash", "-c", command, "report", window],
            stdin=report, env={**os.environ, "XDG_RUNTIME_DIR": tmp},
        )
sys.exit(result.returncode)

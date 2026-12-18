#!/usr/bin/env python3
"""
Instant GitHub Actions -> MIT Athena ~/www sync webhook for scripts.mit.edu.
Install at ~/web_scripts/deploy.cgi (chmod 755).
See mit-sync/README.md for full setup instructions.
"""

import hashlib
import hmac
import json
import os
import subprocess
import sys
import time

REPO_URL = "https://github.com/sdkyuanpanda/sdkyuanpanda.github.io.git"
BRANCH = "mit-deploy"

HOME = os.path.expanduser("~")
SECRET_FILE = os.path.join(HOME, "Private", "mit-deploy", "secret")
MIRROR_DIR = os.path.join(HOME, ".site-mirror")
WWW_DIR = os.path.join(HOME, "www")


def respond(status: str, body: dict):
    print(f"Status: {status}")
    print("Content-Type: application/json")
    print()
    print(json.dumps(body))
    sys.exit(0)


def main():
    if os.environ.get("REQUEST_METHOD", "") != "POST":
        respond("405 Method Not Allowed", {"error": "POST required"})

    try:
        with open(SECRET_FILE, "r", encoding="utf-8") as f:
            secret = f.read().strip().encode("utf-8")
    except OSError:
        respond("500 Internal Server Error", {"error": "Secret file missing"})

    length = int(os.environ.get("CONTENT_LENGTH") or "0")
    if length <= 0 or length > 16384:
        respond("400 Bad Request", {"error": "Invalid content length"})

    raw_body = sys.stdin.buffer.read(length)
    sig_header = os.environ.get("HTTP_X_DEPLOY_SIGNATURE", "")
    expected = "sha256=" + hmac.new(secret, raw_body, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(sig_header, expected):
        respond("403 Forbidden", {"error": "Invalid signature"})

    try:
        payload = json.loads(raw_body.decode("utf-8"))
        ts = int(payload.get("ts", 0))
    except (ValueError, TypeError):
        respond("400 Bad Request", {"error": "Invalid JSON payload"})

    # Reject replayed requests older than 5 minutes
    if abs(time.time() - ts) > 300:
        respond("403 Forbidden", {"error": "Stale timestamp"})

    try:
        if not os.path.isdir(os.path.join(MIRROR_DIR, ".git")):
            subprocess.run(
                ["git", "-c", "safe.directory=*", "clone", "--depth", "1", "--branch", BRANCH, REPO_URL, MIRROR_DIR],
                check=True,
                capture_output=True,
                text=True,
            )
        else:
            subprocess.run(
                ["git", "-c", "safe.directory=*", "-C", MIRROR_DIR, "fetch", "--depth", "1", "origin", BRANCH],
                check=True,
                capture_output=True,
                text=True,
            )
            subprocess.run(
                ["git", "-c", "safe.directory=*", "-C", MIRROR_DIR, "reset", "--hard", f"origin/{BRANCH}"],
                check=True,
                capture_output=True,
                text=True,
            )
            subprocess.run(
                ["git", "-c", "safe.directory=*", "-C", MIRROR_DIR, "clean", "-fdx"],
                check=True,
                capture_output=True,
                text=True,
            )

        # Sync clean static files into ~/www without exposing .git
        # (-rt instead of -a avoids spurious exit-23 perm/group warnings on AFS)
        subprocess.run(
            ["rsync", "-rt", "--delete", "--exclude=.git", f"{MIRROR_DIR}/", f"{WWW_DIR}/"],
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        respond(
            "500 Internal Server Error",
            {"error": "Sync failed", "stderr": (exc.stderr or "")[-500:]},
        )

    respond("200 OK", {"status": "synced", "sha": payload.get("sha", "")})


if __name__ == "__main__":
    main()

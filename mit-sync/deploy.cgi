#!/usr/bin/env python3
"""
Instant GitHub Actions -> MIT Athena ~/www sync webhook for scripts.mit.edu.
Compatible with Python 3.3+ (scripts.mit.edu runs Python 3.3.2).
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


def respond(status, body):
    sys.stdout.write("Status: {0}\r\n".format(status))
    sys.stdout.write("Content-Type: application/json\r\n\r\n")
    sys.stdout.write(json.dumps(body) + "\n")
    sys.stdout.flush()
    sys.exit(0)


def run_cmd(args, cwd=None):
    proc = subprocess.Popen(
        args,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    stdout, stderr = proc.communicate()
    if proc.returncode != 0:
        err_text = stderr.decode("utf-8", "replace")
        raise RuntimeError(
            "Command {0} failed ({1}): {2}".format(
                " ".join(args), proc.returncode, err_text[-500:]
            )
        )
    return stdout.decode("utf-8", "replace")


def main():
    if os.environ.get("REQUEST_METHOD", "") != "POST":
        respond("405 Method Not Allowed", {"error": "POST required"})

    try:
        with open(SECRET_FILE, "r", encoding="utf-8") as f:
            secret = f.read().strip().encode("utf-8")
    except OSError:
        respond("500 Internal Server Error", {"error": "Secret file missing"})

    try:
        length = int(os.environ.get("CONTENT_LENGTH") or "0")
    except ValueError:
        length = 0

    if length <= 0 or length > 16384:
        respond("400 Bad Request", {"error": "Invalid content length"})

    raw_body = sys.stdin.buffer.read(length)
    sig_header = os.environ.get("HTTP_X_DEPLOY_SIGNATURE", "")
    expected = "sha256=" + hmac.new(secret, raw_body, hashlib.sha256).hexdigest()

    if not hmac.compare_digest(sig_header.encode("utf-8"), expected.encode("utf-8")):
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
            run_cmd(
                [
                    "git",
                    "-c",
                    "safe.directory=*",
                    "clone",
                    "--depth",
                    "1",
                    "--branch",
                    BRANCH,
                    REPO_URL,
                    MIRROR_DIR,
                ]
            )
        else:
            run_cmd(
                ["git", "-c", "safe.directory=*", "fetch", "--depth", "1", "origin", BRANCH],
                cwd=MIRROR_DIR,
            )
            run_cmd(
                ["git", "-c", "safe.directory=*", "reset", "--hard", "origin/" + BRANCH],
                cwd=MIRROR_DIR,
            )
            run_cmd(
                ["git", "-c", "safe.directory=*", "clean", "-fdx"],
                cwd=MIRROR_DIR,
            )

        # Sync clean static files into ~/www without exposing .git
        # (-rt instead of -a avoids spurious exit-23 perm/group warnings on AFS)
        run_cmd(
            ["rsync", "-rt", "--delete", "--exclude=.git", MIRROR_DIR + "/", WWW_DIR + "/"]
        )
    except Exception as exc:
        respond(
            "500 Internal Server Error",
            {"error": "Sync failed", "detail": str(exc)[-500:]},
        )

    respond("200 OK", {"status": "synced", "sha": payload.get("sha", "")})


if __name__ == "__main__":
    main()

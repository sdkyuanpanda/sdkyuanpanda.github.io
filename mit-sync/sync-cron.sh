#!/usr/bin/env bash
# Optional cron-based sync for scripts.mit.edu (no HTTP webhook needed).
# Pulls the compiled `mit-deploy` branch into ~/www cleanly without `.git`.

set -euo pipefail

REPO_URL="https://github.com/sdkyuanpanda/sdkyuanpanda.github.io.git"
BRANCH="mit-deploy"
MIRROR_DIR="$HOME/.site-mirror"
WWW_DIR="$HOME/www"

if [ ! -d "$MIRROR_DIR/.git" ]; then
  git -c safe.directory='*' clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$MIRROR_DIR" >/dev/null 2>&1
else
  git -c safe.directory='*' -C "$MIRROR_DIR" fetch --depth 1 origin "$BRANCH" >/dev/null 2>&1
  git -c safe.directory='*' -C "$MIRROR_DIR" reset --hard "origin/$BRANCH" >/dev/null 2>&1
  git -c safe.directory='*' -C "$MIRROR_DIR" clean -fdx >/dev/null 2>&1
fi

rsync -rt --delete --exclude='.git' "$MIRROR_DIR/" "$WWW_DIR/"

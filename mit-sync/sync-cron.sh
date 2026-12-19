#!/usr/bin/env bash
# Lightweight pull-based sync for scripts.mit.edu cron (immune to Azure IP blocks).
# Checks remote SHA first so idle runs do zero AFS writes; only fetches & rsyncs on change.

set -euo pipefail

REPO_URL="https://github.com/sdkyuanpanda/sdkyuanpanda.github.io.git"
BRANCH="mit-deploy"
MIRROR_DIR="$HOME/.site-mirror"
WWW_DIR="$HOME/www"

REMOTE_SHA=$(git ls-remote "$REPO_URL" "refs/heads/$BRANCH" | awk '{print $1}')
if [ -z "$REMOTE_SHA" ]; then
  exit 0
fi

if [ -d "$MIRROR_DIR/.git" ]; then
  LOCAL_SHA=$(cd "$MIRROR_DIR" && git -c safe.directory='*' rev-parse HEAD 2>/dev/null || true)
  if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
    exit 0
  fi
  (
    cd "$MIRROR_DIR"
    git -c safe.directory='*' fetch --depth 1 origin "$BRANCH" >/dev/null 2>&1
    git -c safe.directory='*' reset --hard "origin/$BRANCH" >/dev/null 2>&1
    git -c safe.directory='*' clean -fdx >/dev/null 2>&1
  )
else
  git -c safe.directory='*' clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$MIRROR_DIR" >/dev/null 2>&1
fi

rsync -rt --delete --exclude='.git' "$MIRROR_DIR/" "$WWW_DIR/"

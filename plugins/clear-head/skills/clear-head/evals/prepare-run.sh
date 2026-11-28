#!/bin/bash
# prepare-run.sh <outputs-dir> <case>: make a clean outputs dir and seed local state for one eval run.
set -eu
out="$1"; case_name="$2"
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$out"; mkdir -p "$out/bodies"
: > "$out/gh-commands.sh"; : > "$out/source-writes.jsonl"
seed="$here/files/$case_name/prior-state.sql"
if [ -f "$seed" ]; then
  db=$(HOME="$out/home" SHADETREE_AI_PLUGINS_HOME="$out/home" GTD_REPO=reader/home-gtd "$here/../scripts/gtd-state" path)
  /usr/bin/sqlite3 "$db" < "$seed"
fi

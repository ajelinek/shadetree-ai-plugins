#!/bin/bash
# prepare-run.sh <outputs-dir> <case>: make a clean outputs dir and seed local state for one eval run.
set -eu
out="$1"; case_name="$2"
here="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$out"; mkdir -p "$out/bodies"
: > "$out/gh-commands.sh"; : > "$out/source-writes.jsonl"; : > "$out/storage-calls.jsonl"
seed="$here/files/$case_name/prior-state"
if [ -d "$seed" ]; then
  state="$out/home/clear-head/state/reader-home-gtd"
  mkdir -p "$state" && cp -R "$seed/." "$state/"
fi

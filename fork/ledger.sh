#!/usr/bin/env bash
# Checks FORK.md against what this fork really changes, and lists one feature's
# commits and files. It only reads, and reads commits, never uncommitted work.
#
#   fork/ledger.sh            print each fork commit with no row id, and each changed file no row names;
#                             nothing, and exit 0, when every one is accounted for
#   fork/ledger.sh <row id>   print that row's commits, then its files that still differ from upstream
#
# A row's id is its name in FORK.md, lower-case and hyphenated, without apostrophes.
# A commit's ids are its line in fork/commit-features.tsv, or else its Fork-Feature
# trailers. The file wins, since a commit's trailer cannot follow a renamed row.
# Each line of the file is a commit's first ten characters, its row ids with commas
# between them, and its subject for a reader, with a tab between each.
# Two words stand in for a row id:
#   upstream    a copy of one of upstream's own commits, taken before the sync that brings it
#   withdrawn   a change the fork no longer carries, so a file only it touched still counts as unnamed
# A row names a file by linking it, or its folder, or by a commit that changed it.
# So a file that differs only through a merge is printed: no commit says why.
set -euo pipefail

usage() { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; }
case "${1:-}" in -h | --help) usage; exit 0 ;; -*) usage >&2; exit 2 ;; esac
[ $# -le 1 ] || { usage >&2; exit 2; }

cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
base="$(git merge-base HEAD upstream/main)"

{
  git show HEAD:FORK.md | sed 's/^/P/'
  git show HEAD:fork/commit-features.tsv | sed 's/^/M/'
  git log --no-merges --no-renames --name-only \
    --format='C%H%x09%(trailers:key=Fork-Feature,valueonly,separator=%x2C)%x09%s' upstream/main..HEAD |
    sed '/^C[0-9a-f]\{40\}	/!s/^/F/'
  git diff --no-renames --name-only "$base" HEAD | sed 's/^/D/'
} | awk -F '\t' -v want="${1:-}" '
  function slug(name) {
    name = tolower(name)
    gsub(/\047|’/, "", name)
    gsub(/[^a-z0-9]+/, "-", name)
    gsub(/^-|-$/, "", name)
    return name
  }
  # Settings reads a name the same way: src/shared/forkFeatures.ts, feature().
  function row(line,   cell, name, id, link) {
    cell = line
    sub(/^\| */, "", cell)
    sub(/ *\|.*/, "", cell)
    name = cell
    while (match(name, /\]\([^)]*\)/)) name = substr(name, 1, RSTART) substr(name, RSTART + RLENGTH)
    gsub(/[][]/, "", name)
    if (match(name, / \(|: /)) name = substr(name, 1, RSTART - 1)
    id = slug(name)
    if (id in rows) say("two rows share an id\t" id)
    rows[id] = 1
    while (match(line, /\]\([^)]*\)/)) {
      link = substr(line, RSTART + 2, RLENGTH - 3)
      line = substr(line, RSTART + RLENGTH)
      if (link !~ /^#|:\/\//) named[link] = named[link] " " id " "
    }
  }
  function say(line) { print line; faults++ }
  # The ids of the rows naming a file, or any folder above it.
  function links(file,   ids) {
    ids = named[file]
    while (match(file, /\/[^\/]*$/)) {
      file = substr(file, 1, RSTART)
      ids = ids named[file]
      file = substr(file, 1, length(file) - 1)
    }
    return ids
  }

  { kind = substr($0, 1, 1); text = substr($0, 2) }
  kind == "P" && text ~ /^## / { table = text == "## Every departure from upstream" || text == "## Superseded by upstream" ? 1 : 0; next }
  # The first two lines of a table are its header and the rule under it.
  kind == "P" && table && text ~ /^\|/ { if (table++ > 2) row(text); next }
  kind == "M" { split(text, part, "\t"); mapped[part[1]] = part[2]; next }
  kind == "C" {
    split(text, part, "\t")
    short = substr(part[1], 1, 10)
    count = split(short in mapped ? mapped[short] : part[2], id, /, */)
    ids = ""
    if (!count) unnamed[++faulty] = "commit names no row\t" short "\t" part[3]
    for (i = 1; i <= count; i++) {
      if (id[i] in rows || id[i] == "upstream") ids = ids " " id[i] " "
      else if (id[i] != "withdrawn") unnamed[++faulty] = "commit names a row that does not exist: " id[i] "\t" short "\t" part[3]
      if (id[i] == want) listed[++commits] = short "\t" part[3]
    }
    next
  }
  kind == "F" && text != "" { touched[text] = touched[text] ids; next }
  kind == "D" { differs[++files] = text }

  END {
    if (want != "") {
      if (!(want in rows) && want != "upstream" && want != "withdrawn") { print "ledger: FORK.md has no row with the id " want > "/dev/stderr"; exit 2 }
      for (i = 1; i <= commits; i++) print listed[i]
      for (i = 1; i <= files; i++) if (index(links(differs[i]) touched[differs[i]], " " want " ")) print differs[i]
      exit
    }
    for (i = 1; i <= faulty; i++) say(unnamed[i])
    for (i = 1; i <= files; i++) if (links(differs[i]) touched[differs[i]] == "") say("file no row names\t" differs[i])
    exit faults ? 1 : 0
  }
'

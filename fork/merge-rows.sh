#!/usr/bin/env bash
# Git's merge driver for FORK.md: merges its two feature tables row by row and
# everything else as git does. Git merges by line, so two changes that add rows
# at one spot, or a row beside one the other edits, clash without it. Two
# different edits of one row still clash, as does an edit of a row the other
# side removes.
#
# .gitattributes names it; git runs it only in a repository that also holds
#
#   git config merge.fork-rows.driver 'bash fork/merge-rows.sh %O %A %B'
#
# and merges FORK.md by line where that is missing.
set -euo pipefail

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Writes one version with each row between two lines naming it, in one order
# shared by all three versions, so no two rows are neighbours. A row a version
# lacks leaves its two lines empty. A repeated name exits 3: its rows cannot be
# told apart.
slots() {
  awk -v which="$1" '
    FNR == 1 { file++; table = 0 }
    /^## / { table = $0 == "## Every departure from upstream" ? 1 : $0 == "## Superseded by upstream" ? 2 : 0; line = 0 }
    { isrow = table && /^\|/ && ++line > 2 }
    isrow {
      name = $0
      sub(/^\| */, "", name)
      sub(/ *\|.*/, "", name)
      sub(/ \(.*|: .*/, "", name)
      key = table " " name
      if ((file, key) in text) { bad = 3; exit bad }
      text[file, key] = $0
      # Ours sets the order; a row only theirs has follows the row above it there.
      if (file == 1) { next_[last[1, table]] = key; last[1, table] = key; placed[key] = 1 }
      if (file == 2) {
        if (!(key in placed)) { above = last[2, table]; next_[key] = next_[above]; next_[above] = key; placed[key] = 1 }
        last[2, table] = key
      }
    }
    FNR == 1 { last[file, 1] = "table 1"; last[file, 2] = "table 2" }
    file == which && !isrow {
      body[++lines] = $0
      if (table && line == 2 && !(table in at)) at[table] = lines
    }
    END {
      if (bad) exit bad
      for (i = 1; i <= lines; i++) {
        print body[i]
        for (t = 1; t <= 2; t++) if (at[t] == i)
          for (key = next_["table " t]; key != ""; key = next_[key]) {
            print "\001 " key
            if ((which, key) in text) print text[which, key]
            print "\001 end " key
          }
      }
    }
  ' "$ours" "$theirs" "$base"
}

base="$1" ours="$2" theirs="$3"
if slots 1 >"$work/ours" && slots 2 >"$work/theirs" && slots 3 >"$work/base"; then
  clashes=0
  git merge-file -p -L ours -L base -L theirs "$work/ours" "$work/base" "$work/theirs" >"$work/merged" || clashes=$?
  [ "$clashes" -lt 128 ] || exit "$clashes"
  sed "/^$(printf '\001') /d" "$work/merged" >"$ours"
  [ "$clashes" -eq 0 ] || exit 1
else
  git merge-file -L ours -L base -L theirs "$ours" "$base" "$theirs" || exit 1
fi

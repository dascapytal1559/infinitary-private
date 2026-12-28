"""Print the commit main was at when this run was created.

Each job of a branch check finds the change's base for itself, minutes or, in
a rerun, days apart. When main meanwhile gains commits the branch is built on,
the commit the branch left main at moves with it, so two jobs would measure
two different changes and split the reached tests two ways, leaving some
unrun. A run's `created_at` stays the same in every attempt, and GitHub's
record of main's moves says where main was then, so every job of a run reads
the same commit whenever it starts.

Takes the commit the job's checkout has for main. The first move since the run
was created names the commit main moved from; with no such move it is the
checkout's commit. Exits 1 with an error after three failed tries: falling
back to main's present commit could leave tests unrun without a word.
"""

import json
import os
import re
import sys
import threading
import time
import urllib.request

# Every job of the branch check waits on this step, as on earlier-versions.py,
# whose deadline each try shares. BATCH_RUNS_DEADLINE_SECONDS and
# MAIN_READ_PAUSE_SECONDS shorten the waits in tests.
DEADLINE_SECONDS = float(os.environ.get("BATCH_RUNS_DEADLINE_SECONDS", "20"))
PAUSE_SECONDS = float(os.environ.get("MAIN_READ_PAUSE_SECONDS", "10"))
TRIES = 3


def read(url):
    request = urllib.request.Request(
        url, headers={"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    )
    if token := os.environ.get("BATCH_RUNS_TOKEN", ""):
        request.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(request, timeout=DEADLINE_SECONDS) as answer:
        following = re.search(r'<([^>]+)>;\s*rel="next"', answer.headers.get("Link") or "")
        return json.load(answer), following and following[1]


def moves(repository):
    """Main's moves, newest first."""
    url = f"{repository}/activity?ref=refs/heads/main&per_page=100"
    while url:
        page, url = read(url)
        yield from page


def main_at_start(checked_out):
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    repository = f"{api}/repos/{os.environ['GITHUB_REPOSITORY']}"
    created = read(f"{repository}/actions/runs/{os.environ['GITHUB_RUN_ID']}")[0]["created_at"]
    at = checked_out
    seen = []
    for move in moves(repository):
        seen.append(move["after"])
        # Both are UTC to the second in one format, so they sort as text.
        if move["timestamp"] <= created:
            break
        at = move["before"]
    # A record that trails the fetch by a moment would hide the very move that
    # matters. A main never pushed to since the record began has no moves.
    if seen and checked_out not in seen:
        raise LookupError(f"GitHub's record of main's moves does not name {checked_out} yet")
    return at


def main():
    for attempt in range(1, TRIES + 1):
        found = {}

        def run(found=found):
            try:
                found["main"] = main_at_start(sys.argv[1])
            except Exception as error:  # noqa: BLE001 - any failure is tried again
                found["error"] = error

        # A daemon thread, so a read still arriving at the deadline is
        # abandoned rather than holding the step open.
        worker = threading.Thread(target=run, daemon=True)
        worker.start()
        worker.join(DEADLINE_SECONDS)
        if "main" in found:
            print(found["main"])
            return
        if attempt < TRIES:
            time.sleep(attempt * PAUSE_SECONDS)
    reason = found.get("error") or f"no answer within {DEADLINE_SECONDS:g} seconds"
    print(
        f"::error title=Main's version unread::Could not read which commit main was at when this run was "
        f"created ({reason}), after three tries; run this check's failed jobs again.",
        file=sys.stderr,
    )
    sys.exit(1)


main()

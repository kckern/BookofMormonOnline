#!/usr/bin/env python3
"""Read compact chat diagnostics from local VictoriaLogs. No credentials or writes."""
import json
import sys
import urllib.parse
import urllib.request

GROUPS = {
    "Activity": "feed_request history_page thread_read group_created invite_accepted",
    "Socket": "ready connected disconnected reconnect auth_denied sync_error",
    "Writes": "attempts stored_root stored_reply dm_stored bot_stored replay broadcast",
    "Client": "ack_ok ack_missing recovered history_error feed_error",
    "Refusals": "invalid limited denied",
    "Errors": "send_error after_store_error slow_send feed_server_error group_error edit_error delete_error read_error reaction_error",
}
SOURCE = '_stream:{container_name=~"bookofmormon-online-.*"}'
CHAT = SOURCE + ' "study_chat" | unpack_json from _msg | filter component:="study_chat"'


def query(selector, window):
    data = urllib.parse.urlencode({"query": selector, "start": window}).encode()
    with urllib.request.urlopen("http://127.0.0.1:9428/select/logsql/query", data, timeout=15) as response:
        return json.load(response)


def main(window):
    if window not in ("15m", "1h", "6h", "24h", "7d"):
        sys.exit("Choose a window of 15m, 1h, 6h, 24h or 7d")
    fresh = query(SOURCE + " | stats count() as rows", "5m")
    if not int(fresh["rows"]):
        sys.exit("No backend logs in 5 minutes. Check Vector and VictoriaLogs before trusting chat counts.")
    names = [name for group in GROUPS.values() for name in group.split()]
    sums = ", ".join(f"sum({name}) as {name}" for name in names)
    row = query(CHAT + " | stats count() as windows, " + sums, window)
    print(f"Chat in the last {window}  |  {row['windows']} summaries  |  {fresh['rows']} app logs in 5m")
    if not int(row["windows"]):
        sys.exit("No chat samples. Verify the deployed revision or open Discussions and recheck in 90 seconds.")
    # VictoriaLogs returns NaN for sparse counters missing from every summary.
    counts = {n: 0 if row[n] == "NaN" else int(row[n]) for n in names}
    for title, keys in GROUPS.items():
        print(f"{title:10}  " + "  ".join(f"{n}={counts[n]}" for n in keys.split()))
    stored = sum(counts[n] for n in ("stored_root", "stored_reply", "dm_stored", "bot_stored"))
    if stored != counts["broadcast"]:
        print("Review stored vs broadcast across a wider interval. Broadcast counts server emission only.")
    if counts["ack_missing"]:
        print("Some browsers lost acknowledgements. Check replay and recovery before inferring loss.")
    if any(counts[n] for n in GROUPS["Errors"].split() + ["history_error", "feed_error", "sync_error"]):
        print("Inspect the affected intervals in VMUI. See docs/operations/study-chat.md.")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "1h")

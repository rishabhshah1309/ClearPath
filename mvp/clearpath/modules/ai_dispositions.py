from clearpath.common import AppError, append_event, read_text, require_status


def record(item, current, command, at):
    require_status(item, "in_review")
    issue_id = command.get("issueId")
    issue = next((i for i in current.get("aiPreflight", {}).get("findings", []) if i["id"] == issue_id), None)
    outcome = command.get("outcome")
    if not issue or outcome not in ("accepted", "dismissed", "verified", "reopen"):
        raise AppError(422, "Choose a current AI finding and a valid disposition.")
    note = read_text(command.get("note"), "the reasoning or supporting evidence", 900)
    decisions = current.setdefault("aiDispositions", {})
    if outcome == "reopen" and issue_id not in decisions:
        raise AppError(409, "This finding is already open.")
    entry = dict(issueId=issue_id, outcome=outcome, note=note, at=at)
    if outcome == "reopen":
        del decisions[issue_id]
    else:
        decisions[issue_id] = entry
    append_event(item, "AI finding " + outcome + " · " + issue["title"], "compliance",
                 current["number"], at, disposition=entry)


def pending(version):
    return [f for f in version.get("aiPreflight", {}).get("findings", [])
            if version.get("aiDispositions", {}).get(f["id"], {}).get("outcome") not in ("dismissed", "verified")]

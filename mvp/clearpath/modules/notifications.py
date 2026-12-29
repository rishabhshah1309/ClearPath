"""In-app events plus current SLA exceptions. Access checked at read time."""
from uuid import uuid4
from datetime import date, timedelta
from clearpath.common import AppError
from clearpath.modules import assignment


def emit(workspace, item, action, at):
    if action in ("finding_disposition", "ai_disposition", "priority", "claim"):
        return
    event = item["activity"][-1]
    label = event["type"]
    kind = "Update"
    target = item.get("reviewer")
    if action in ("submit", "assign"):
        kind, label = "Assignment", "Assigned for review" if target else "Reviewer needed"
    elif action in ("request_changes", "revise"):
        kind = "Revision"
    elif action in ("reject", "withdraw", "approve", "reopen"):
        kind = "Decision"
    elif action == "remind":
        kind = "Reminder"
    else:
        kind = "Placement"
    marketing = action in ("request_changes", "approve", "reject", "reopen", "hold_placement",
                           "release_hold", "verify_correction") or (
                           action == "remind" and item["status"] == "changes_requested")
    recipients = item["authors"] if marketing else [target] if target else []
    if not recipients:
        recipients = [m["id"] for m in workspace["members"] if m["active"] and "assign" in m["permissions"]]
    log = workspace.setdefault("notices", [])
    log.append(dict(id=uuid4().hex, record=item["id"], at=at, kind=kind, label=label,
                    role="marketing" if marketing else "compliance", recipients=recipients))
    del log[:-600]


def inbox(workspace, user, rows, today):
    allowed = {r["id"]: r for r in rows}
    read = set(workspace.get("seen", {}).get(user["id"], []))
    events = []

    def add(row, identifier, kind, label, at):
        events.append(dict(id=identifier, record=row["id"], title=row["title"], reference=row["reference"],
                           label=label, kind=kind, at=at, read=identifier in read))

    for n in workspace.get("notices", []):
        if n["record"] in allowed and user["id"] in n["recipients"] and n["role"] == user["role"]:
            add(allowed[n["record"]], n["id"], n["kind"], n["label"], n["at"])
    lead = "assign" in user["permissions"] or "manage" in user["permissions"]
    for row in rows:
        target = row.get("reviewDue") or row["launch"]
        reviewer = assignment.current(workspace, row)
        own = user["id"] == reviewer
        if row["status"] in ("submitted", "in_review", "resubmitted") and (lead or own) and target < today:
            days = (date.fromisoformat(today) - date.fromisoformat(target)).days
            label = f"Review overdue by {days} day" + ("s" if days != 1 else "")
            key = f'late-{row["id"]}-{target}-{reviewer}-{row["versions"][-1]["number"]}'
            add(row, key, "Escalation", label + " · " + ("Unassigned" if not reviewer else "Review target " + target), target)
        if row["status"] == "expired" and (own or lead or user["id"] in row["authors"]):
            end = row["decision"]["validThrough"]
            add(row, "expired-" + row["id"] + end, "Expiration", "Approval expired · Pause distribution",
                (date.fromisoformat(end) + timedelta(days=1)).isoformat())
    events.sort(key=lambda n: n["at"], reverse=True)
    events.sort(key=lambda n: (n["read"], n["kind"] not in ("Escalation", "Expiration")))
    return events


def acknowledge(workspace, user, rows, today, command):
    allowed = {n["id"] for n in inbox(workspace, user, rows, today)}
    ids = command.get("ids")
    if not isinstance(ids, list) or not ids or len(ids) > 100 or any(not isinstance(i, str) or i not in allowed for i in ids):
        raise AppError(409, "Notifications changed. Refresh the inbox.")
    seen = workspace.setdefault("seen", {})
    seen[user["id"]] = list(allowed.intersection(seen.get(user["id"], [])) | set(ids))

"""Approval validity is inclusive through the selected Pacific calendar day."""
from datetime import datetime
from clearpath.common import AppError, append_event, read_text, require_status
from clearpath.modules.queue import BUSINESS_ZONE, review_due

ACTIVE = ("submitted", "resubmitted", "in_review", "changes_requested")
CLOSED = ("approved", "rejected", "withdrawn", "expired")


def today(now):
    return now.astimezone(BUSINESS_ZONE).date().isoformat()


def expire(row, now):
    end = (row.get("decision") or {}).get("validThrough")
    if row["status"] == "approved" and end and end < today(now):
        row["status"] = "expired"


def close(item, current, command, at):
    rejecting = command["action"] == "reject"
    require_status(item, *(("in_review",) if rejecting else ACTIVE))
    role = "compliance" if rejecting else "marketing"
    status = "rejected" if rejecting else "withdrawn"
    note = read_text(command.get("note"), "a decision reason", 1600)
    item["closure"] = dict(status=status, previous=item["status"], at=at, rationale=note,
                           version=current["number"], by=role)
    item["status"] = status
    append_event(item, status.capitalize(), role, current["number"], at, note=note)


def reopen(item, current, command, at):
    require_status(item, *CLOSED)
    if any(not c["closedAt"] for c in item.get("placement", {}).get("followups", [])):
        raise AppError(409, "Resolve the open placement case first. Reopening cannot bypass a hold.")
    note = read_text(command.get("note"), "a reason for reopening", 1600)
    previous = item.get("closure") or item["decision"]
    item.setdefault("pastDecisions", []).append({**previous, "status": item["status"],
        "dispositions": current.pop("dispositions", {}), "aiDispositions": current.pop("aiDispositions", {})})
    if item.get("placement"):
        item["pastDecisions"][-1]["placement"] = item.pop("placement")
    item.pop("closure", None)
    item["decision"] = None
    item["status"] = "changes_requested" if previous.get("previous") == "changes_requested" else "in_review"
    item["reviewDue"] = review_due(item, {"at": at, "findings": current["findings"]})
    append_event(item, "Review reopened", "compliance", current["number"], at, note=note)

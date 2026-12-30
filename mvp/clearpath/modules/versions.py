from clearpath.common import AppError, append_event, read_text, require_status
from clearpath.modules import preflight
from clearpath.modules.queue import review_due


def snapshot(details, data, number, at, note="", workspace=None):
    copy = read_text(data.get("copy"), "the exact creative copy", 5000)
    return {
        "number": number, "at": at, "by": "marketing", "copy": copy, "note": note,
        "evidence": read_text(data.get("evidence"), "supporting offer evidence", 1800),
        "findings": preflight.scan(copy, details["product"], details["channel"], details.get("partner", ""), workspace),
        "dispositions": {}, "policyVersion": preflight.version(workspace), "proof": data.get("proof"),
    }


def revise(item, current, command, at, workspace=None):
    require_status(item, "changes_requested")
    if command.get("_demo", True) and len(item["versions"]) >= 8:
        raise AppError(409, "This demo submission has reached its version limit.")
    note = read_text(command.get("note"), "a summary of what changed", 900)
    proof = command.get("proof") or (current.get("proof") if command.get("keepProof") is True else None)
    revised = snapshot(item, {**command, "proof": proof}, current["number"] + 1, at, note, workspace)
    if (revised["copy"] == current["copy"] and revised["evidence"] == current["evidence"]
            and (proof or {}).get("id") == (current.get("proof") or {}).get("id")):
        raise AppError(422, "Update the creative, proof, or evidence before resubmitting.")
    item["versions"].append(revised)
    item["status"] = "resubmitted"
    item["reviewDue"] = review_due(item, revised)
    append_event(item, "Revision submitted", "marketing", revised["number"], at)

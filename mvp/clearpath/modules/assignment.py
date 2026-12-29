"""Route work to active specialists. Recheck authority on every transition."""
from collections import Counter

from clearpath.common import AppError, append_event
from clearpath.modules.team import require


def eligible(user, item):
    return (user["active"] and user["role"] == "compliance" and item["product"] in user["products"]
            and user["id"] not in item.get("authors", []))


def current(workspace, item):
    return next((m["id"] for m in workspace["members"]
                 if m["id"] == item.get("reviewer") and eligible(m, item)), None)


def workload(workspace):
    return Counter(current(workspace, i) for i in workspace["submissions"] if i["status"] != "approved"
                   or any(not c["closedAt"] for c in i.get("placement", {}).get("followups", [])))


def route(workspace, item, actor, loads=None):
    if loads is None:
        loads = workload(workspace)
    candidates = [m for m in workspace["members"] if eligible(m, item) and m["available"]]
    reviewer = min(candidates, key=lambda m: loads[m["id"]], default=None)
    item["reviewer"] = reviewer["id"] if reviewer else None
    if reviewer:
        loads[reviewer["id"]] += 1
    item["activity"][-1].update(assignedTo=reviewer["name"] if reviewer else "Unassigned",
                                reviewerId=item["reviewer"], actor=actor["name"], actorId=actor["id"])


def assign(workspace, item, actor, command, at):
    target = command.get("reviewer")
    owner = current(workspace, item)
    if owner or target != actor["id"]:
        require(actor, "assign")
    user = next((m for m in workspace["members"] if m["id"] == target and eligible(m, item)), None)
    if target is not None and not user:
        raise AppError(422, "Choose an eligible reviewer who did not supply this creative.")
    if target == owner:
        raise AppError(409, "This assignment is already current.")
    if item["status"] == "approved" and item["channel"] != "Affiliate":
        raise AppError(409, "The review is complete.")
    item["reviewer"] = target
    label = "Assigned to " + user["name"] if user else "Reviewer unassigned"
    append_event(item, label, "compliance", item["versions"][-1]["number"], at,
                 previousReviewer=owner, reviewerId=target)


def authorize(workspace, item, actor, action):
    if actor["role"] != "compliance" or action == "assign":
        return
    owner = current(workspace, item)
    if not eligible(actor, item) or (owner != actor["id"] and (owner or action != "claim")):
        raise AppError(403, "Only the assigned independent reviewer can take this action.")
    if action == "approve":
        require(actor, "approve")
    if action == "release_hold":
        require(actor, "release")
    if not owner:
        item["reviewer"] = actor["id"]

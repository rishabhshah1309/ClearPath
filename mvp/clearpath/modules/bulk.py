"""All selected revisions must validate before the workspace can be committed."""
from clearpath.common import AppError, append_event, require_role, timestamp
from clearpath.modules import assignment, lifecycle, notifications, team


def execute(store, workspace, user, command, now):
    from clearpath.index import load
    require_role(user["role"], "compliance")
    team.require(user, "assign")
    picks, task = command.get("items"), command.get("operation")
    if task not in ("priority", "assign", "remind") or not isinstance(picks, list) or not 1 <= len(picks) <= 25:
        raise AppError(422, "Choose an operation and up to 25 active reviews.")
    at = timestamp(now)
    seen = set()
    for pick in picks:
        if not isinstance(pick, dict) or not isinstance(pick.get("id"), str) or pick["id"] in seen:
            raise AppError(422, "Choose each review once.")
        seen.add(pick["id"])
        row = load(store, workspace, user, pick["id"])
        if (type(pick.get("revision")) is not int or row["revision"] != pick["revision"]
                or row["status"] not in lifecycle.ACTIVE):
            raise AppError(409, "Selection changed. Refresh and select active reviews again.")
        version = row["versions"][-1]["number"]
        if task == "assign":
            if not command.get("reviewer"):
                raise AppError(422, "Choose a reviewer.")
            if assignment.current(workspace, row) == command["reviewer"]:
                continue
            assignment.assign(workspace, row, user, command, at)
        elif task == "priority":
            if command.get("priority") not in ("urgent", "normal"):
                raise AppError(422, "Choose Urgent or Normal.")
            row["priority"] = command["priority"]
            append_event(row, "Priority set to " + row["priority"], "compliance", version, at)
        else:
            if row["status"] != "changes_requested" and not assignment.current(workspace, row):
                raise AppError(409, "Assign unowned reviews before sending reminders.")
            append_event(row, "Revision reminder" if row["status"] == "changes_requested" else "Review reminder",
                         "compliance", version, at)
        row["activity"][-1].update(actor=user["name"], actorId=user["id"])
        row["revision"] += 1
        notifications.emit(workspace, row, task, at)

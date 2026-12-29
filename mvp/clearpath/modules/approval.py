from datetime import datetime
from clearpath.modules import ai_dispositions, lifecycle
from clearpath.modules.intake import launch_date
from clearpath.common import AppError, append_event, read_text, require_status


def approve(item, current, command, at):
    require_status(item, "in_review")
    if any(finding["id"] not in current.get("dispositions", {}) for finding in current["findings"]):
        raise AppError(409, "Address every finding on this version before approval. You can also request changes from marketing.")
    if ai_dispositions.pending(current):
        raise AppError(409, "Verify or dismiss each AI finding with a reason, or request a revision.")
    end = command.get("validThrough")
    if end:
        end = launch_date(end)
        if end < max(item["launch"], lifecycle.today(datetime.fromisoformat(at))):
            raise AppError(422, "Approval must cover today and the planned launch.")
    if command.get("confirmed") is not True:
        raise AppError(422, "Confirm that you reviewed this version, its evidence, and its placement.")
    item["decision"] = {"version": current["number"], "at": at, "by": "compliance",
                        "rationale": read_text(command.get("note"), "the approval rationale", 1600)}
    if end:
        item["decision"]["validThrough"] = end
    item["status"] = "approved"
    append_event(item, "Approved", "compliance", current["number"], at)

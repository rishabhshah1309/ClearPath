from clearpath.common import AppError, append_event, read_text, require_status


def request_changes(item, current, command, at):
    require_status(item, "in_review")
    note = read_text(command.get("note"), "the changes required", 1600)
    quote = read_text(command.get("quote"), "the cited excerpt", 320, False)
    if quote and quote not in current["copy"]:
        raise AppError(422, "Choose an excerpt from this version of the creative.")
    finding_id = command.get("findingId") or ""
    if finding_id and not any(finding["id"] == finding_id for finding in current["findings"]):
        raise AppError(422, "Choose a finding on the current version.")
    item["changes"].append({"version": current["number"], "note": note, "quote": quote,
                            "findingId": finding_id, "at": at, "by": "compliance"})
    item["status"] = "changes_requested"
    append_event(item, "Changes requested", "compliance", current["number"], at)


def record_disposition(item, current, command, at):
    require_status(item, "in_review")
    finding = next((entry for entry in current["findings"] if entry["id"] == command.get("findingId")), None)
    if not finding:
        raise AppError(422, "Choose a finding on the current version.")
    dispositions = current.setdefault("dispositions", {})
    outcome = command.get("outcome")
    if outcome == "reopen":
        if finding["id"] not in dispositions:
            raise AppError(409, "This finding is already open.")
        del dispositions[finding["id"]]
        append_event(item, "Finding reopened · " + finding["title"], "compliance", current["number"], at)
        return
    if outcome not in ("verified", "not_applicable"):
        raise AppError(422, "Choose a finding disposition.")
    note = read_text(command.get("note"), "the evidence or rationale for this finding", 900)
    record = {"findingId": finding["id"], "outcome": outcome, "note": note, "at": at, "by": "compliance"}
    dispositions[finding["id"]] = record
    append_event(item, "Finding addressed · " + finding["title"], "compliance", current["number"], at, disposition=record)

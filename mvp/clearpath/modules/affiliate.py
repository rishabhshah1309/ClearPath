from uuid import uuid4

from clearpath.common import AppError, append_event, placement_url, read_text

ACTIONS = ("observe_placement", "hold_placement", "submit_correction", "verify_correction", "release_hold")


def compare_placement(item, approved, recorded):
    return {
        "matchesCopy": recorded["copy"].split() == approved["copy"].split(),
        "matchesPlacement": recorded["url"] == item["url"],
    }


def matches(result):
    return result["matchesCopy"] and result["matchesPlacement"]


def record_observation(item, approved, command, at, case=None, correction=None):
    observations = item["placement"]["observations"]
    if command.get("_demo", True) and len(observations) >= 16:
        raise AppError(409, "This demo submission has reached its placement check limit.")
    observed = {"url": placement_url(command.get("url"), True),
                "copy": read_text(command.get("copy"), "the observed affiliate copy", 5000)}
    note = read_text(command.get("note"), "the verification rationale" if correction else "the observation note", 800, bool(correction))
    observation = {
        "id": str(uuid4()), "at": at, "by": "compliance", "approvedVersion": approved["number"],
        **observed, "note": note, **compare_placement(item, approved, observed),
        "caseRef": case["reference"] if case else None, "correctionId": correction["id"] if correction else None,
    }
    observations.append(observation)
    return observation


def observe(item, approved, command, at, case):
    observation = record_observation(item, approved, command, at, case)
    followups = item["placement"]["followups"]
    if matches(observation):
        action = f"Matching placement observed · {case['reference']}" if case else "Affiliate placement verified"
    elif case is None:
        reference = f"{item['reference']}-F{len(followups) + 1}"
        observation["caseRef"] = reference
        followups.append({"reference": reference, "observationId": observation["id"], "approvedVersion": approved["number"],
                          "owner": "compliance", "stage": "awaiting_hold", "openedAt": at, "closedAt": None,
                          "resolutionId": None, "hold": None, "corrections": []})
        action = "Affiliate discrepancy opened · " + reference
    elif case.get("stage") == "ready_for_release":
        case.update(stage="awaiting_correction", owner="marketing", resolutionId=None)
        action = f"New discrepancy blocked hold release · {case['reference']}"
    else:
        action = f"Affiliate discrepancy observed · {case['reference']}"
    append_event(item, action, "compliance", approved["number"], at)


def apply_hold(item, approved, command, at, case, stage):
    if stage != "awaiting_hold" or case.get("hold"):
        raise AppError(409, "This placement already has a hold.")
    reason = read_text(command.get("note"), "a reason for the hold", 800)
    case["hold"] = {"placedAt": at, "placedBy": "compliance", "reason": reason, "releasedAt": None}
    case.setdefault("corrections", [])
    case.update(stage="awaiting_correction", owner="marketing")
    append_event(item, f"Placement hold applied · {case['reference']}", "compliance", approved["number"], at)


def report_correction(item, approved, command, at, case, stage):
    if stage != "awaiting_correction":
        raise AppError(409, "This case is not waiting for a marketing correction.")
    if command.get("_demo", True) and len(case["corrections"]) >= 8:
        raise AppError(409, "This demo case has reached its correction limit.")
    case["corrections"].append({
        "id": str(uuid4()), "by": "marketing", "at": at, "approvedVersion": approved["number"],
        "url": placement_url(command.get("url"), True), "copy": read_text(command.get("copy"), "the corrected affiliate copy", 5000),
        "note": read_text(command.get("note"), "a summary of the correction", 800), "proof": command.get("proof"),
    })
    case.update(stage="awaiting_verification", owner="compliance")
    append_event(item, f"Marketing correction submitted · {case['reference']}", "marketing", approved["number"], at)


def verify(item, approved, command, at, case, stage, correction):
    if stage != "awaiting_verification":
        raise AppError(409, "This correction is no longer awaiting verification.")
    observed = record_observation(item, approved, command, at, case, correction)
    observed["correctionMatches"] = matches(compare_placement(item, approved, correction))
    verified = matches(observed) and observed["correctionMatches"]
    case.update(stage="ready_for_release" if verified else "awaiting_correction",
                owner="compliance" if verified else "marketing", resolutionId=observed["id"] if verified else None)
    label = "Correction verified" if verified else "Correction returned to Marketing"
    append_event(item, f"{label} · {case['reference']}", "compliance", approved["number"], at)


def release(item, approved, command, at, case, stage):
    if stage != "ready_for_release" or not case.get("resolutionId"):
        raise AppError(409, "Verify the latest correction before releasing the hold.")
    reason = read_text(command.get("note"), "a reason for the release", 800)
    case["hold"].update(releaseReason=reason, releasedBy="compliance", releasedAt=at)
    case.update(stage="closed", owner=None, closedAt=at)
    append_event(item, f"Placement hold released · {case['reference']}", "compliance", approved["number"], at)


def handle(item, current, command, at):
    if item["channel"] != "Affiliate" or item["status"] not in ("approved", "expired") or not item["decision"]:
        raise AppError(409, "Choose an approved affiliate submission.")
    approved = next(version for version in item["versions"] if version["number"] == item["decision"]["version"])
    placement = item.setdefault("placement", {"observations": [], "followups": []})
    case = next((entry for entry in placement["followups"] if not entry.get("closedAt")), None)
    action = command["action"]
    if item["status"] == "expired" and (not case or action == "observe_placement"):
        raise AppError(409, "Approval expired. Only an existing case can be completed.")
    if action == "observe_placement":
        observe(item, approved, command, at, case)
        return
    if not case or case["reference"] != command.get("caseRef"):
        raise AppError(409, "This remediation case is no longer active.")
    stage = case.get("stage", "awaiting_hold")
    if action == "hold_placement":
        apply_hold(item, approved, command, at, case, stage)
        return
    if not case.get("hold") or case["hold"].get("releasedAt"):
        raise AppError(409, "Apply a placement hold before continuing remediation.")
    if action == "submit_correction":
        report_correction(item, approved, command, at, case, stage)
        return
    corrections = case["corrections"]
    if not corrections or corrections[-1]["id"] != command.get("correctionId"):
        raise AppError(409, "Select the latest submitted correction.")
    if action == "verify_correction":
        verify(item, approved, command, at, case, stage, corrections[-1])
    else:
        release(item, approved, command, at, case, stage)

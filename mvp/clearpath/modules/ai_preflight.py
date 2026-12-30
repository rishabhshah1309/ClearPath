"""Version-bound AI results, kept separate from deterministic approval gates."""
import hashlib
import logging
import re
from collections import Counter
from datetime import timedelta
from uuid import uuid4

from clearpath import index
from clearpath.common import AppError, require_role, require_status, timestamp
from clearpath.modules import ai_review, assignment, revision_comparison as comparison
from clearpath.modules.intake import intake_details
from clearpath.modules.versions import snapshot
from clearpath.storage import encode_json

PROMPT = ("Run preflight on this marketing creative. Compare the attachment, if present, with the "
          "copy and evidence. Prioritize unsupported claims and mismatches. Quote the exact wording "
          "from the attachment with source proof for claims found only there. Consolidate related "
          "claims. Return only actionable findings and a short summary. Leave rewrite empty.")


def binding(user, details, version, proof_id, item_id=None, revision=None):
    # The client never supplies a trusted finding or a storage path.
    fields = [user["id"], item_id, revision, version["number"], version["copy"], version["evidence"],
              details["product"], details["channel"], details.get("partner", ""), proof_id, version.get("policyVersion")]
    return hashlib.sha256(encode_json(fields)).hexdigest()


def stage(store, workspace, now, scope, report):
    ticket = uuid4().hex
    expires = timestamp(now + timedelta(hours=24))
    store.write_records(workspace["id"], "ai-" + ticket,
                        {"scope": scope, "expires": expires, "report": report}, expires)
    return ticket


def resolve(store, workspace, now, scope, ticket):
    if not isinstance(ticket, str) or not re.fullmatch("[0-9a-f]{32}", ticket):
        raise AppError(422, "Choose a valid AI result.")
    data = store.read_records(workspace["id"], "ai-" + ticket)
    if not data or data["scope"] != scope or data["expires"] <= timestamp(now):
        raise AppError(409, "The AI result expired or the creative changed. Run the check again.")
    return data["report"]


def finding_summary(report):
    """Build reviewer-facing counts from the exact rows used in the comparison."""
    comparison = report.get("comparison")
    if comparison:
        counts = Counter(row["status"] for row in comparison["rows"])
        if not counts:
            return "No comparison findings. Verify the revised creative and evidence manually."
        labels = (("outstanding", "outstanding"), ("new", "new"), ("unverified", "to verify"), ("resolved", "resolved"))
        return "Compared with v{} · ".format(comparison["before"]) + " · ".join(
            f"{counts[key]} {label}" for key, label in labels if counts[key])
    if not report["findings"]:
        return "No AI suggestions returned. Check the source material before deciding."
    return "Check each suggestion against the original creative and offer evidence."


def report_for(result, now):
    return {"state": "complete", "model": result["model"], "at": timestamp(now),
            "includedProof": result["includedProof"],
            "findings": [{**issue, "id": "ai-" + str(i)} for i, issue in enumerate(result["findings"], 1)]}


def prepare(store, budget_store, workspace, user, command, now):
    require_role(user["role"], "marketing")
    item = None
    previous = None
    if "id" in command:
        item = index.load(store, workspace, user, command.get("id"))
        previous = item["versions"][-1]
        require_status(item, "changes_requested")
        if item["revision"] != command.get("revision") or previous["number"] != command.get("version"):
            raise AppError(409, "The version changed. Refresh and check the new draft.")
        details = item
    else:
        if command.get("product") not in user["products"]:
            raise AppError(403, "This product is outside your access.")
        details = intake_details(command)
    draft = snapshot(details, command, previous["number"] + 1 if previous else 1, "", workspace=workspace)
    response = {"findings": draft["findings"], "policyVersion": draft["policyVersion"]}
    prior = comparison.baseline(item, previous) if previous else None
    draft["proof"] = None
    if command.get("rulesOnly") is True:
        report = dict(comparison.EMPTY)
        if previous:
            report["comparison"] = comparison.compare(previous, draft, prior, report)
        return {**response, "aiPreflight": report}
    proof = None
    proof_id = command.get("proofId")
    if proof_id:
        if not isinstance(proof_id, str) or not re.fullmatch("[0-9a-f-]{36}", proof_id):
            raise AppError(422, "Choose a valid attachment.")
        proof = store.read_upload(workspace["id"], proof_id)
        if not proof or proof.get("uploadedBy") != user["id"]:
            raise AppError(422, "Select your own uploaded attachment again.")
    elif previous and command.get("keepProof") is True and previous.get("proof"):
        proof_id = previous["proof"]["id"]
        proof = store.read_proof(workspace["id"], proof_id)
        if not proof:
            raise AppError(422, "The previous proof is unavailable. Upload a replacement.")
    draft["proof"] = {"id": proof_id} if proof else None
    scope = binding(user, details, draft, proof_id or None, item and item["id"], item and item["revision"])
    request = {"draft": {"product": details["product"], "channel": details["channel"],
                         "copy": draft["copy"], "evidence": draft["evidence"], "partner": details.get("partner", "")},
               "question": PROMPT, "includeProof": bool(proof)}
    assessments = []
    try:
        result = ai_review.review(store, budget_store, workspace, user, request, now, draft_proof=proof, prior=prior)
        assessments = result.get("assessments", [])
        report = report_for(result, now)
    except AppError as exc:
        report = {"state": "unavailable", "message": str(exc), "at": timestamp(now), "findings": []}
    except Exception as exc:
        logging.warning("AI preflight unavailable (%s)", type(exc).__name__)
        report = {"state": "unavailable", "message": "AI review could not finish.", "at": timestamp(now), "findings": []}
    if previous:
        report["comparison"] = comparison.compare(previous, draft, prior, report, assessments)
    if report["state"] == "complete":
        report.update(summary=finding_summary(report), summarySource="findings")
    return {**response, "aiPreflight": report, "preflightId": stage(store, workspace, now, scope, report)}


def attach(store, workspace, user, command, item, now):
    version = item["versions"][-1]
    revision = command["action"] == "revise"
    if command.get("policyVersion", version["policyVersion"]) != version["policyVersion"]:
        raise AppError(409, "Compliance published new rules. Run preflight again before submitting.")
    ticket = command.get("preflightId")
    if not ticket:
        report = version["aiPreflight"] = dict(comparison.EMPTY)
        if revision:
            previous = item["versions"][-2]
            report["comparison"] = comparison.compare(previous, version, comparison.baseline(item, previous), report)
        return
    scope = binding(user, item, version, (version.get("proof") or {}).get("id"),
                    item["id"] if revision else None, command.get("revision") if revision else None)
    version["aiPreflight"] = resolve(store, workspace, now, scope, ticket)


def stage_answer(store, workspace, user, command, now, result):
    if not result.get("findings") or command.get("draft") is not None or user["role"] != "compliance":
        return
    item = index.load(store, workspace, user, command.get("id"))
    if item["status"] != "in_review" or assignment.current(workspace, item) != user["id"]:
        return
    version = item["versions"][-1]
    scope = binding(user, item, version, (version.get("proof") or {}).get("id"), item["id"], item["revision"])
    report = report_for(result, now)
    result["aiTicket"] = stage(store, workspace, now, scope, report)
    result["findings"] = report["findings"]


def cite(store, workspace, user, command, item, now):
    """Called only after the normal request_changes authorization and stale-version checks."""
    version = item["versions"][-1]
    ids = command.get("aiFindingIds")
    if not isinstance(ids, str) or not re.fullmatch(r"ai-[123](,ai-[123]){0,2}", ids):
        raise AppError(422, "Choose findings from this review.")
    selected = ids.split(",")
    ticket = command.get("aiTicket")
    if ticket:
        scope = binding(user, item, version, (version.get("proof") or {}).get("id"), item["id"], command["revision"])
        report = resolve(store, workspace, now, scope, ticket)
    else:
        report = version.get("aiPreflight") or {}
    issues = [finding for finding in report.get("findings", []) if finding["id"] in selected]
    if len(issues) != len(selected) or command.get("findingId") or command.get("quote"):
        raise AppError(422, "Only cite AI findings from this version.")
    if not ticket:
        if any(version.get("aiDispositions", {}).get(i["id"], {}).get("outcome") in ("verified", "dismissed") for i in issues):
            raise AppError(409, "Reopen a dismissed or verified finding before requesting a fix.")
        for issue in issues:
            version.setdefault("aiDispositions", {})[issue["id"]] = dict(
                issueId=issue["id"], outcome="requested", actor=user["name"], actorId=user["id"],
                note=item["changes"][-1]["note"], at=timestamp(now))
    item["changes"][-1].update(aiFindings=issues, aiModel=report["model"], aiAt=report["at"],
                               aiOrigin="assistant" if ticket else "preflight",
                               requestedBy=user["name"], proofName=(version.get("proof") or {}).get("name"))
    item["activity"][-1].update(type="Changes requested · AI findings", aiFindingIds=selected)

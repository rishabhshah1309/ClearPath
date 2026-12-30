"""Immutable review documents with an atomic, versioned workspace directory."""
from datetime import datetime
from statistics import mean, median
from uuid import uuid4

from clearpath.common import AppError
from clearpath.modules import assignment, team, analytics, lifecycle, notifications, ai_dispositions, rules, preflight
from clearpath.modules.queue import BUSINESS_ZONE

PAGE_SIZE = 25


def elapsed(end, start):
    return (datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds() * 1000


def summary(item):
    if "_batch" in item:
        return item
    result = {k: item.get(k) for k in ("id", "reference", "title", "product", "channel", "partner", "launch",
              "status", "priority", "reviewDue", "revision", "reviewer", "authors", "importKey", "fingerprint")}
    result["analytics"] = analytics.facts(item)
    versions = item["versions"]
    current = versions[-1]
    result["versions"] = [{"number": current["number"], "findings": [
        {"id": f["id"], "severity": f["severity"]} for f in current["findings"]
        if f["id"] not in current.get("dispositions", {})]}]
    if current.get("aiPreflight"):
        result["versions"][0]["aiPreflight"] = {"state": current["aiPreflight"]["state"],
                                                "count": len(ai_dispositions.pending(current))}
    result["files"] = [v["proof"]["name"] for v in versions if v.get("proof")]
    result["proofIds"] = [v["proof"]["id"] for v in versions if v.get("proof")]
    result["waits"] = [elapsed(versions[c["version"]]["at"], c["at"]) for c in item["changes"]
                       if c["version"] < len(versions)]
    if item.get("source"):
        result["legacyId"] = item["source"]["legacyId"]
        result["legacyStatus"] = item["source"]["status"]
    if item.get("decision"):
        result["decision"] = {"version": item["decision"]["version"], "validThrough": item["decision"].get("validThrough")}
        result["elapsed"] = elapsed(item["decision"]["at"], versions[0]["at"])
        result["reviewMs"] = result["elapsed"] - sum(result["waits"])
    for archived in item.get("pastDecisions", []):
        result["proofIds"].extend(c["proof"]["id"] for case in archived.get("placement", {}).get("followups", [])
                                  for c in case.get("corrections", []) if c.get("proof"))
    if item.get("placement"):
        cases = item["placement"]["followups"]
        result["proofIds"].extend(c["proof"]["id"] for case in cases for c in case.get("corrections", []) if c.get("proof"))
        result["placement"] = {"observations": [True] if item["placement"]["observations"] else [],
                               "followups": [{k: c.get(k) for k in ("reference", "stage", "closedAt")} |
                                             {"hold": {"releasedAt": c["hold"].get("releasedAt")} if c.get("hold") else None}
                                             for c in cases if not c["closedAt"]]}
    return result


def persist(store, workspace):
    # Only changed reviews get new snapshots. A failed CAS never exposes staged data.
    rows = workspace["submissions"]
    if workspace["mode"] == "demo":
        return
    changed = [(i, row) for i, row in enumerate(rows) if "_batch" not in row]
    for start in range(0, len(changed), 50):
        group = changed[start:start + 50]
        batch = uuid4().hex
        store.write_records(workspace["id"], batch, {r["id"]: r for _, r in group}, workspace["expiresAt"])
        for i, item in group:
            rows[i] = {**summary(item), "_batch": batch}


def load(store, workspace, user, identifier):
    for i, row in enumerate(workspace["submissions"]):
        if row["id"] != identifier or row["product"] not in user["products"]:
            continue
        if "_batch" in row:
            batch = store.read_records(workspace["id"], row["_batch"])
            if not batch or identifier not in batch:
                raise AppError(503, "Review temporarily unavailable. Refresh and try again.")
            snapshot = batch[identifier]
            if row.get("_pending"):
                snapshot.update(reviewer=row["reviewer"], revision=row["revision"], updatedAt=row["_pending"][-1]["at"])
                snapshot["activity"].extend(row["_pending"])
            row = workspace["submissions"][i] = snapshot
        return row
    raise AppError(404, "Submission unavailable.")


def public_item(workspace, row):
    clean = {k: v for k, v in row.items() if k not in ("_batch", "_pending", "proofIds", "importKey", "fingerprint", "waits")}
    clean["reviewer"] = assignment.current(workspace, row)
    return clean


def view(workspace, user, now, selected=None, query=None):
    query = query or {}
    rows = [r for r in workspace["submissions"] if r["product"] in user["products"]]
    for r in rows:
        lifecycle.expire(r, now)
    summaries = [summary(r) for r in rows]
    loads = assignment.workload({**workspace, "submissions": rows})
    result = {k: workspace[k] for k in ("mode", "expiresAt", "name", "teamRevision", "generation", "demoId") if k in workspace}
    result.update(workspace=workspace["id"][:8], role=user["role"], me=team.public(user),
                  members=[{**team.public(m), "load": loads[m["id"]]} for m in workspace["members"]
                           if "manage" in user["permissions"] or (m["active"] and m["role"] == "compliance")])
    if "manage" in user["permissions"]:
        result["teamLog"] = workspace["teamLog"][-30:]
    today = now.astimezone(BUSINESS_ZONE).date().isoformat()
    events = notifications.inbox(workspace, user, summaries, today)
    result.update(today=today, unread=sum(not n["read"] for n in events), notifications=events[:100])
    if query.get("list") == "rules":
        result["ruleLibrary"] = rules.library(workspace, user)
        result["ruleLibrary"]["examples"] = [
            {k: r[k] for k in ("id", "title", "reference", "product", "channel")} for r in rows[:100]]
    if query.get("list") == "analytics" and user["role"] == "compliance":
        days = query.get("days", "30")
        if days not in ("7", "30", "90"):
            raise AppError(422, "Choose a reporting interval.")
        result["analytics"] = analytics.report(summaries, today, int(days))
        result["analytics"]["ruleNames"] = {k: r["title"] for k, r in preflight.published(workspace).items()
                                              if k in result["analytics"]["rules"] and rules.allowed(user, r)}
    active = ("submitted", "resubmitted", "in_review")
    result["totals"] = [sum(r["status"] in active[:2] for r in rows),
                        sum(r["status"] == "in_review" for r in rows),
                        sum(r["status"] == "changes_requested" for r in rows),
                        sum(r["status"] in active and (r.get("reviewDue") or r["launch"]) < today for r in rows)]
    approved = [r for r in summaries if r.get("decision")]
    waits = [t for r in summaries for t in r["waits"]]
    result["metrics"] = [median(r["elapsed"] for r in approved) if approved else None,
                         mean(r["reviewMs"] for r in approved) if approved else None,
                         mean(waits) if waits else None,
                         sum(bool(r.get("placement", {}).get("followups")) for r in summaries)]
    result["total"] = len(rows)
    status, owner, search = query.get("status", "all"), query.get("owner", "all"), query.get("q", "").strip().casefold()
    lane = query.get("lane")
    def in_lane(r):
        if lane == "ready":
            return r["status"] in active[:2]
        if lane == "overdue":
            return r["status"] in active and (r.get("reviewDue") or r["launch"]) < today
        if lane in ("in_review", "changes_requested"):
            return r["status"] == lane
        return True

    def matches(r):
        return (in_lane(r) and (owner != "unassigned" or r["status"] in lifecycle.ACTIVE or bool(r.get("placement", {}).get("followups")))
                and (status == "all" or status == r["status"])
                and (owner == "all" or owner == (assignment.current(workspace, r) or "unassigned"))
                and (not search or any(search in (v or "").casefold() for v in
                    (r["title"], r["reference"], r["partner"], r.get("legacyId"), *r["files"]))))
    def priority(r):
        high = any(f["severity"] == "High" for f in r["versions"][-1]["findings"])
        return (0 if r["status"] in active else 1 if r["status"] == "changes_requested" else 2,
                r.get("priority") != "urgent", r.get("reviewDue") or r["launch"], not high)
    # Pick the next eligible review across all pages without claiming it.
    if user["role"] == "compliance":
        candidates = (r for r in summaries if r["status"] in active
                      and (not selected or selected["id"] != r["id"])
                      and assignment.eligible(user, r)
                      and (assignment.current(workspace, r) == user["id"]
                           or (not assignment.current(workspace, r) and r["status"] in active[:2])))
        next_item = min(candidates, key=priority, default=None)
        if next_item:
            result["nextReview"] = {k: next_item[k] for k in ("id", "title", "reference")}
    if query.get("list") == "placements":
        matches_rows = [r for r in summaries if r["channel"] == "Affiliate" and (r["status"] == "approved" or (r["status"] == "expired" and r.get("placement", {}).get("followups")))]
        matches_rows.sort(key=lambda r: not bool(r.get("placement", {}).get("followups")))
    elif "page" in query:
        matches_rows = sorted(filter(matches, summaries), key=priority)
    else:
        matches_rows = rows
    try:
        page = max(1, min(int(query.get("page", 1)), (len(matches_rows) + PAGE_SIZE - 1) // PAGE_SIZE))
    except ValueError:
        raise AppError(422, "Invalid queue page.") from None
    result.update(page=page, pageSize=PAGE_SIZE, count=len(matches_rows))
    subset = matches_rows[(page-1)*PAGE_SIZE:page*PAGE_SIZE]
    if selected:
        result["selectedId"] = selected["id"]
        subset = [selected] + [r for r in subset if r["id"] != selected["id"]]
    result["submissions"] = [public_item(workspace, r) for r in subset]
    return result

"""Period comparisons from saved outcomes and version history, independent of queue pagination."""
from collections import Counter
from datetime import date, datetime, timedelta
from statistics import median
from clearpath.modules.queue import BUSINESS_ZONE


def facts(item):
    versions = item["versions"]
    decisions = [*item.get("pastDecisions", []), item.get("closure") or item.get("decision")]
    outcomes = []
    for d in decisions:
        if not d or d.get("status") == "withdrawn":
            continue
        at = datetime.fromisoformat(d["at"])
        hours = (at - datetime.fromisoformat(versions[0]["at"])).total_seconds() / 3600
        outcomes.append([at.astimezone(BUSINESS_ZONE).date().isoformat(),
                         d.get("status") != "rejected", d["version"], round(hours, 3)])
    return dict(outcomes=outcomes, rules=[f["id"] for v in versions for f in v["findings"]],
                ai=[d["outcome"] for v in versions for d in v.get("aiDispositions", {}).values()])


def period(outcomes, start, end):
    samples = [d for d in outcomes if start <= d[0] < end]
    approved = [d for d in samples if d[1]]
    return dict(completed=len(samples), approved=len(approved),
                median=median(d[3] for d in approved) if approved else None,
                first=round(100 * sum(d[2] == 1 for d in approved) / len(approved)) if approved else None,
                revisions=round(sum(d[2]-1 for d in samples)/len(samples), 1) if samples else None)


def report(rows, today, days):
    data = [r["analytics"] for r in rows if "analytics" in r]
    outcomes = [d for r in data for d in r["outcomes"]]
    end = date.fromisoformat(today) + timedelta(days=1)
    def boundary(n):
        return (end - timedelta(days=n)).isoformat()
    step = {7: 1, 30: 5, 90: 15}[days]
    buckets = []
    for n in range(days, 0, -step):
        start, stop = boundary(n), boundary(n-step)
        buckets.append(dict(day=start, **period(outcomes, start, stop)))
    return dict(days=days, current=period(outcomes, boundary(days), boundary(0)),
                previous=period(outcomes, boundary(2*days), boundary(days)), buckets=buckets,
                rules=Counter(k for r in data for k in r["rules"]),
                ai=Counter(k for r in data for k in r["ai"]), legacy=len(rows)-len(data),
                channels=Counter(r["channel"] for r in rows), states=Counter(r["status"] for r in rows))

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from clearpath.common import append_event, require_status

BUSINESS_ZONE = ZoneInfo("America/Los_Angeles")


def review_due(item, version):
    date = datetime.fromisoformat(version["at"]).astimezone(BUSINESS_ZONE).date()
    days = 1 if any(finding.get("severity") == "High" for finding in version["findings"]) else 2
    while days:
        date += timedelta(days=1)
        if date.weekday() < 5:
            days -= 1
    return min(item["launch"], date.isoformat())


def claim(item, current, command, at):
    require_status(item, "submitted", "resubmitted")
    item["status"] = "in_review"
    append_event(item, "Review started", "compliance", current["number"], at)

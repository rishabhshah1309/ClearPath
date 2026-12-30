import re
from datetime import date
from uuid import uuid4

from clearpath.common import AppError, append_event, placement_url, read_text, require_role
from clearpath.modules.queue import review_due
from clearpath.modules.versions import snapshot

PRODUCTS = ("Personal loan", "Credit card", "Mortgage")
CHANNELS = ("Affiliate", "Email", "Web", "Paid social")


def choose(value, options, label):
    if value not in options:
        raise AppError(422, f"Choose {label}.")
    return value


def launch_date(value):
    text = read_text(value, "a launch date", 10)
    try:
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text):
            raise ValueError
        return date.fromisoformat(text).isoformat()
    except ValueError:
        raise AppError(422, "Enter a valid launch date.") from None


def intake_details(draft):
    channel = choose(draft.get("channel"), CHANNELS, "a channel")
    return {
        "title": read_text(draft.get("title"), "a creative title", 140),
        "product": choose(draft.get("product"), PRODUCTS, "a product"),
        "channel": channel,
        "launch": launch_date(draft.get("launch")),
        "partner": read_text(draft.get("partner"), "the affiliate partner name", 100) if channel == "Affiliate" else "",
        "url": placement_url(draft.get("url"), channel == "Affiliate"),
    }


def draft_preflight(role, draft, workspace=None):
    require_role(role, "marketing")
    return snapshot(intake_details(draft), draft, 1, "", workspace=workspace)["findings"]


def submit(workspace, role, command, at):
    require_role(role, "marketing")
    submissions = workspace["submissions"]
    if workspace.get("mode") != "live" and len(submissions) >= 16:
        raise AppError(409, "This workspace has reached its submission limit.")
    details = intake_details(command)
    version = snapshot(details, command, 1, at, workspace=workspace)
    item = {"id": str(uuid4()), "reference": f"CP-{101 + len(submissions)}", **details,
            "status": "submitted", "revision": 1, "versions": [version], "changes": [], "decision": None, "activity": []}
    item["reviewDue"] = review_due(item, version)
    append_event(item, "Submitted for review", role, 1, at)
    submissions.insert(0, item)
    return item["id"]

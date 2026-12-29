from datetime import timedelta

from clearpath.common import AppError, require_role, timestamp, utc_now
from clearpath.modules import affiliate, approval, feedback, intake, queue, versions

TRANSITIONS = {
    "claim": ("compliance", queue.claim),
    "request_changes": ("compliance", feedback.request_changes),
    "finding_disposition": ("compliance", feedback.record_disposition),
    "revise": ("marketing", versions.revise),
    "approve": ("compliance", approval.approve),
    **{action: ("marketing" if action == "submit_correction" else "compliance", affiliate.handle)
       for action in affiliate.ACTIONS},
}


def apply(workspace, role, command, now=None):
    at = timestamp(now or utc_now())
    action = command.get("action")
    if action == "submit":
        return intake.submit(workspace, role, command, at)
    if not isinstance(action, str) or action not in TRANSITIONS:
        raise AppError(400, "Unknown workflow action.")
    expected_role, transition = TRANSITIONS[action]
    require_role(role, expected_role)
    item = next((entry for entry in workspace["submissions"] if entry["id"] == command.get("id")), None)
    if not item:
        raise AppError(404, "Submission unavailable.")
    current = item["versions"][-1]
    revision, version = command.get("revision"), command.get("version")
    if type(revision) is not int or type(version) is not int or revision != item["revision"] or version != current["number"]:
        raise AppError(409, "The submission changed in another session. Refresh it before continuing.")
    transition(item, current, command, at)
    item["revision"] += 1
    return item["id"]


def build_sample(workspace, now):
    def days(offset):
        return now + timedelta(days=offset)

    def submit(draft, age, launch):
        identifier = apply(workspace, "marketing", {"action": "submit", "launch": days(launch).date().isoformat(), **draft}, days(-age))
        return next(item for item in workspace["submissions"] if item["id"] == identifier)

    def review(item, action, at, **details):
        return apply(workspace, "compliance", {"action": action, "id": item["id"], "revision": item["revision"],
                                             "version": 1, **details}, days(at))

    loan = submit({
        "title": "Personal loan landing page", "product": "Personal loan", "channel": "Affiliate",
        "partner": "RateBridge", "url": "https://ratebridge.example/clearpath-personal-loan",
        "copy": "Payments from $199/month.\nExplore personal loans with ClearPath.\nWe may earn a commission if you apply through links on this page.",
        "evidence": "Demo offer brief PL-104. Pricing approved general eligibility copy. The monthly payment claim needs support from complete offer terms.",
    }, 1, 3)
    card = submit({
        "title": "Rewards card welcome email", "product": "Credit card", "channel": "Email",
        "copy": "Earn rewards on eligible purchases. No annual fee. See your card terms for details.",
        "evidence": "Demo offer brief CC-203. Confirm the fee and accompanying offer terms.",
    }, .5, 6)
    review(card, "claim", -.25)
    mortgage = submit({
        "title": "Mortgage prequalification guide", "product": "Mortgage", "channel": "Web",
        "url": "https://clearpath.example/mortgage-guide",
        "copy": "Explore mortgage prequalification. This is an estimate and does not guarantee loan approval.",
        "evidence": "Demo product brief MP-018. Prequalification is an estimate based on the information the applicant provides.",
    }, 2, 5)
    review(mortgage, "claim", -1.5)
    review(mortgage, "approve", -1, note="Approved the demo guide’s prequalification statement against MP-018.", confirmed=True)
    workspace["demoId"] = loan["id"]

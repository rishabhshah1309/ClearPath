"""Workspace-scoped policy drafts, test evidence and immutable publication history."""
from uuid import uuid4

from clearpath.common import AppError, placement_url, read_text, require_role
from clearpath.modules import intake, preflight, team

ACTIONS = ("save_rule", "test_rule", "publish_rule", "discard_rule")


def authorize(actor):
    require_role(actor["role"], "compliance")
    team.require(actor, "rules")


def allowed(actor, rule):
    return all(p in actor["products"] for p in rule["products"])


def library(workspace, actor):
    authorize(actor)
    live = preflight.published(workspace)
    drafts = workspace.get("ruleDrafts", {})
    entries = []
    for key in dict.fromkeys([*live, *drafts]):
        current, draft = live.get(key), drafts.get(key)
        if current and not allowed(actor, current):
            continue
        if draft and not allowed(actor, draft["rule"]):
            continue
        entries.append(dict(id=key, current=current, draft=draft))
    history = [event for event in reversed(workspace.get("ruleHistory", []))
               if allowed(actor, event["rule"]) and (not event["previous"] or allowed(actor, event["previous"]))]
    return dict(entries=entries, history=history, revision=workspace.get("ruleRevision", 0),
                version=preflight.version(workspace), channels=intake.CHANNELS)


def validate(data, key, actor):
    if not isinstance(data, dict):
        raise AppError(422, "Enter rule details.")
    products = data.get("products")
    if not isinstance(products, list) or not products or any(p not in intake.PRODUCTS for p in products):
        raise AppError(422, "Choose at least one product.")
    if not allowed(actor, data):
        raise AppError(403, "Choose only products you manage.")
    channel = intake.choose(data.get("channel"), ("", *intake.CHANNELS), "a channel or all channels")
    partner = read_text(data.get("partner"), "a partner", 100, False)
    if partner and channel != "Affiliate":
        raise AppError(422, "Select Affiliate to target a partner.")
    condition = intake.choose(data.get("condition"), ("contains", "missing", *preflight.MATCHERS), "a check")
    phrases = data.get("phrases", [])
    if not isinstance(phrases, list) or len(phrases) > 12:
        raise AppError(422, "Use up to 12 phrases, one per line.")
    phrases = list(dict.fromkeys(" ".join(read_text(p, "a phrase", 100).split()) for p in phrases))
    if not phrases and condition in ("contains", "missing"):
        raise AppError(422, "Enter at least one phrase.")
    if type(data.get("enabled")) is not bool:
        raise AppError(422, "Choose whether to enable this rule.")
    source = placement_url(data.get("source"), False)
    if source and not source.startswith("https://"):
        raise AppError(422, "Use an HTTPS reference link.")
    return dict(id=key, title=read_text(data.get("title"), "a rule name", 90),
                guidance=read_text(data.get("guidance"), "reviewer guidance", 640),
                severity=intake.choose(data.get("severity"), ("Review", "High"), "a priority"),
                enabled=data["enabled"], channel=channel, partner=partner, condition=condition,
                products=[p for p in intake.PRODUCTS if p in products], phrases=phrases,
                label=read_text(data.get("label"), "a reference label", 100, False) or "Workspace policy",
                source=source)


def example(command, workspace, actor, store):
    sample = command.get("sample")
    if not isinstance(sample, dict):
        raise AppError(422, "Provide a test case.")
    if sample.get("id"):
        from clearpath import index
        # Loading a saved creative for testing must never rewrite its review or snapshot.
        item = index.load(store, dict(workspace, submissions=list(workspace["submissions"])), actor, sample["id"])
        v = item["versions"][-1]
        return (v["copy"], item["product"], item["channel"], item["partner"],
                f'{item["reference"]} · v{v["number"]}')
    product = intake.choose(sample.get("product"), actor["products"], "a permitted test product")
    channel = intake.choose(sample.get("channel"), intake.CHANNELS, "a test channel")
    partner = read_text(sample.get("partner"), "a test partner", 100, channel == "Affiliate")
    return read_text(sample.get("copy"), "test copy", 5000), product, channel, partner, "Pasted copy"


def change(workspace, actor, command, at, store):
    authorize(actor)
    rev = workspace.get("ruleRevision", 0)
    if type(command.get("ruleRevision")) is not int or command["ruleRevision"] != rev:
        raise AppError(409, "Rules changed in another session. Return to the list and refresh before editing.")
    action = command["action"]
    drafts = workspace.setdefault("ruleDrafts", {})
    live = preflight.published(workspace)
    key = command.get("ruleId")
    if key is None and action in ("save_rule", "test_rule"):
        if len(set(live) | set(drafts)) >= 40:
            raise AppError(422, "This workspace supports up to 40 rules.")
        key = uuid4().hex
    elif not isinstance(key, str) or (key not in live and key not in drafts):
        raise AppError(404, "Rule unavailable.")
    current, draft = live.get(key), drafts.get(key)
    if (current and not allowed(actor, current)) or (draft and not allowed(actor, draft["rule"])):
        raise AppError(403, "Rule outside your product access.")
    author = dict(at=at, actor=actor["name"], actorId=actor["id"])
    result = {"ruleId": key}
    if action in ("save_rule", "test_rule"):
        rule = validate(command.get("rule"), key, actor)
        draft = {**author, "rule": rule}
        if action == "test_rule":
            text, product, channel, partner, source = example(command, workspace, actor, store)
            args = (text, product, channel, partner)
            hit = preflight.evaluate(rule, *args)
            previous = preflight.evaluate(current, *args) if current else None
            # Keep only a summary of the test. Never add pasted text to a submission or log.
            draft["test"] = dict(source=source, inScope=preflight.applies(rule, product, channel, partner),
                                 matched=bool(hit), previous=bool(previous))
            result["rulePreview"] = dict(hit=hit, previous=previous, copy=text,
                                         product=product, channel=channel, partner=partner)
        elif draft["rule"] == (drafts.get(key) or {}).get("rule") and drafts[key].get("test"):
            draft = drafts[key]
        drafts[key] = draft
    elif not draft:
        raise AppError(409, "Save and test a draft first.")
    elif action == "discard_rule":
        del drafts[key]
    elif action == "publish_rule":
        if not draft.get("test", {}).get("inScope"):
            raise AppError(409, "Test the latest draft with an in-scope creative before publishing.")
        rule = draft["rule"]
        if rule == current:
            raise AppError(422, "This draft already matches the published rule.")
        if not current and not rule["enabled"]:
            raise AppError(422, "Enable a new rule before publishing.")
        reason = read_text(command.get("reason"), "a publication reason", 400)
        workspace["policyRelease"] = workspace.get("policyRelease", 0) + 1
        workspace.setdefault("publishedRules", {})[key] = rule
        workspace.setdefault("ruleHistory", []).append(dict(**author, reason=reason, rule=rule, previous=current,
            version=preflight.version(workspace), test={**draft["test"], "actor": draft["actor"], "at": draft["at"]}))
        del drafts[key]
    workspace["ruleRevision"] = rev + 1
    return result

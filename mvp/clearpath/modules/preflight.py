import re

POLICY_VERSION = "CP-2026.12"
CLOSED_END_RULE = "https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d)"
OPEN_END_RULE = "https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-B/section-1026.16"
MORTGAGE_RULE = "https://www.ecfr.gov/current/title-12/chapter-X/part-1014/section-1014.3"
AFFILIATE_RULE = "https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking"

PAYMENT = re.compile(r"\$\s*[0-9][0-9,.]*\s*(?:/\s*(?:mo\b|month\b)|per month\b|a month\b|monthly\b)", re.I)
CARD = re.compile(r"\b(?:[0-9]+(?:\.[0-9]+)?\s*%\s*(?:intro(?:ductory)?\s+)?APR|no annual fee)\b", re.I)
MORTGAGE = re.compile(r"\b(?:guaranteed (?:mortgage )?approval|government[- ](?:approved|endorsed)|pre[- ]?qualification guarantees)\b", re.I)
DISCLOSURE = re.compile(r"\b(?:we (?:may )?(?:earn|receive) (?:a )?(?:commission|compensation)|paid partnership|sponsored by)\b", re.I)


# Only these vetted matchers use patterns. User-entered phrases are literal.
MATCHERS = {"payment": PAYMENT, "card": CARD, "mortgage": MORTGAGE, "affiliate": DISCLOSURE}


def builtin(key, title, guidance, label, source, products, channel=""):
    return dict(id=key, title=title, guidance=guidance, label=label, source=source,
                products=products, channel=channel, partner="", condition=key, phrases=[],
                enabled=True, severity="Review" if key == "card" else "High")


DEFAULTS = {rule["id"]: rule for rule in (
    builtin("payment", "Advertised payment amount",
            "Check the applicable repayment terms and APR against the actual offer and how they are shown in the creative.",
            "Regulation Z § 1026.24(d)", CLOSED_END_RULE, ["Personal loan", "Mortgage"]),
    builtin("card", "Card promotion terms",
            "Verify the terms of the offer and which disclosures apply to the rate or fee claim.",
            "Regulation Z § 1026.16", OPEN_END_RULE, ["Credit card"]),
    builtin("mortgage", "Mortgage representation",
            "Verify the claim against the product and distinguish prequalification from a commitment.",
            "Regulation N § 1014.3", MORTGAGE_RULE, ["Mortgage"]),
    builtin("affiliate", "Affiliate compensation disclosure",
            "Verify the partner’s relationship and assess whether the placement needs a clear disclosure near the recommendation.",
            "FTC Endorsement Guides", AFFILIATE_RULE, ["Personal loan", "Credit card", "Mortgage"], "Affiliate"),
)}


def published(workspace):
    return {**DEFAULTS, **(workspace or {}).get("publishedRules", {})}


def version(workspace):
    n = (workspace or {}).get("policyRelease", 0)
    return POLICY_VERSION + (f".{n}" if n else "")


def applies(rule, product, channel, partner):
    return (product in rule["products"] and (not rule["channel"] or channel == rule["channel"])
            and (not rule["partner"] or rule["partner"].casefold() == partner.strip().casefold()))


def evaluate(rule, copy, product, channel, partner):
    if not rule["enabled"] or not applies(rule, product, channel, partner):
        return None
    condition = rule["condition"]
    match = MATCHERS[condition].search(copy) if condition in MATCHERS else None
    if not match:
        for phrase in rule["phrases"]:
            match = re.search(r"\s+".join(map(re.escape, phrase.split())), copy, re.I)
            if match:
                break
    if bool(match) == (condition in ("missing", "affiliate")):
        return None
    return {**{k: rule[k] for k in ("id", "title", "guidance", "label", "source", "severity")},
            "excerpt": match[0] if match else ""}


def scan(copy, product, channel, partner="", workspace=None):
    return [hit for rule in published(workspace).values()
            if (hit := evaluate(rule, copy, product, channel, partner))]

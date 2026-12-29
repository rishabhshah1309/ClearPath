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


def scan(copy, product, channel):
    findings = []

    def add(rule, title, excerpt, guidance, label, source):
        findings.append({"id": rule, "title": title, "excerpt": excerpt, "guidance": guidance,
                         "label": label, "source": source, "severity": "Review" if rule == "card" else "High"})

    if product != "Credit card" and (match := PAYMENT.search(copy)):
        add("payment", "Advertised payment amount", match[0],
            "Check the applicable repayment terms and APR against the actual offer and how they are shown in the creative.",
            "Regulation Z § 1026.24(d)", CLOSED_END_RULE)
    if product == "Credit card" and (match := CARD.search(copy)):
        add("card", "Card promotion terms", match[0],
            "Verify the terms of the offer and which disclosures apply to the rate or fee claim.",
            "Regulation Z § 1026.16", OPEN_END_RULE)
    if product == "Mortgage" and (match := MORTGAGE.search(copy)):
        add("mortgage", "Mortgage representation", match[0],
            "Verify the claim against the product and distinguish prequalification from a commitment.",
            "Regulation N § 1014.3", MORTGAGE_RULE)
    if channel == "Affiliate" and not DISCLOSURE.search(copy):
        add("affiliate", "Affiliate compensation disclosure", "",
            "Verify the partner’s relationship and assess whether the placement needs a clear disclosure near the recommendation.",
            "FTC Endorsement Guides", AFFILIATE_RULE)
    return findings

import unittest

import test_ai_preflight as base
from test_ai_review import FINDING, response
from test_workflow import CORRECTED, DRAFT
from clearpath.common import AppError
from clearpath.modules import revision_comparison as rc
from clearpath.modules.preflight import scan


def judgment(key="p1", **changes):
    return dict({"key": key, "status": "resolved", "location": "none", "quote": "",
                 "reason": "The claim was removed."}, **changes)


def version(number, copy, findings=(), proof=None):
    return dict(number=number, copy=copy, evidence=DRAFT["evidence"], proof=proof,
                findings=scan(copy, DRAFT["product"], DRAFT["channel"]),
                aiPreflight=dict(state="complete", findings=list(findings), includedProof=bool(proof)))


def compare(before, after, *assessments):
    rows = rc.baseline({"changes": []}, before)
    return rc.compare(before, after, rows, after["aiPreflight"], assessments)["rows"]


class ComparisonTests(unittest.TestCase):
    def test_resolved_outstanding_new_and_unverified_in_one_version(self):
        promise = dict(FINDING, title="Absolute promise", quote="Always eligible")
        missing = dict(FINDING, title="Terms", source="missing", quote="")
        before = version(1, "Always eligible. " + DRAFT["copy"], [FINDING, promise, missing])
        after = version(2, "Everyone qualifies. Free cash.", [
            dict(promise, title="Reworded assurance", quote="Everyone qualifies", priorKey="p2"), dict(FINDING, title="Bonus", quote="Free cash")])
        rows = compare(before, after, judgment(), judgment("p2", status="outstanding", quote="Everyone qualifies", location="copy"))
        self.assertEqual([r["status"] for r in rows], ["resolved", "outstanding", "unverified", "new", "new"])
        self.assertEqual(rows[1]["currentQuote"], "Everyone qualifies")
        self.assertEqual(rows[-2]["rule"], "affiliate")
        self.assertEqual(rows[-1]["title"], "Bonus")

    def test_persistent_rule_overrides_model_and_reused_ai_id_is_not_a_match(self):
        before = version(1, DRAFT["copy"], [dict(FINDING, id="ai-1")])
        after = version(2, "Free cash. " + DRAFT["copy"].replace("199", "179"),
                        [dict(FINDING, id="ai-1", title="Unsupported bonus", quote="Free cash")])
        rows = compare(before, after, judgment())
        self.assertEqual([r["status"] for r in rows], ["outstanding", "new"])
        self.assertEqual(rows[0]["currentQuote"], "$179/month")

    def test_no_resolution_for_omissions_untrusted_quotes_or_duplicate_keys(self):
        before, after = version(1, DRAFT["copy"]), version(2, CORRECTED)
        for judgments in ([], [judgment("p9")], [judgment(), judgment()],
                          [judgment(location="copy", quote="invented")],
                          [judgment(location="evidence", quote="invented")],
                          [judgment(status="approved")], [judgment(match="1")]):
            self.assertEqual(compare(before, after, *judgments)[0]["status"], "unverified")

    def test_combined_request_cannot_link_payment_to_disclosure_or_duplicate_guarantee(self):
        proof = {"id": "original"}
        guarantee = dict(base.PROOF, id="ai-1")
        payment = dict(FINDING, id="ai-2")
        previous = version(1, DRAFT["copy"], [guarantee, payment], proof)
        request = dict(version=1, aiFindings=[guarantee, payment], note="Remove payment and guarantee.")
        rows = rc.baseline({"changes": [request]}, previous)
        disclosure = dict(base.PROOF, title="Affiliate disclosure", quote="We may earn a commission",
                          priorKey="p1", url=rc.ai_review.preflight.AFFILIATE_RULE)
        current = version(2, "Explore personal loans.", [disclosure, dict(guarantee, priorKey="p2")], proof)
        results = rc.compare(previous, current, rows, current["aiPreflight"],
                             [judgment(), judgment("p2", status="outstanding", location="proof",
                                                   quote=guarantee["quote"])])["rows"]
        self.assertEqual([r["status"] for r in results], ["resolved", "outstanding", "new", "new"])
        self.assertEqual(results[1]["currentQuote"], guarantee["quote"])
        self.assertEqual(results[-1]["title"], disclosure["title"])

    def test_missing_or_retained_proof_and_carryover(self):
        proof = {"id": "original"}
        before = version(1, CORRECTED, [base.PROOF], proof)
        for attachment in [None, proof]:
            after = version(2, CORRECTED, proof=attachment)
            rows = compare(before, after, judgment())
            self.assertEqual(rows[0]["status"], "unverified")
            after["aiPreflight"]["comparison"] = {"rows": rows}
            v3 = version(3, CORRECTED, proof={"id": "corrected"})
            third = compare(after, v3, judgment())
            self.assertEqual((third[0]["status"], third[0]["origin"]), ("resolved", 1))

    def test_unlocated_copy_quote_requires_proof_and_followup_keeps_the_current_citation(self):
        original = version(1, CORRECTED, [dict(base.PROOF, source="copy", quote="")], {"id": "pdf"})
        self.assertEqual(compare(original, version(2, CORRECTED), judgment())[0]["status"], "unverified")
        current_issue = dict(base.PROOF, id="ai-1", priorKey="p1")
        current = version(2, CORRECTED, [current_issue], {"id": "pdf"})
        rows = compare(original, current, judgment(status="outstanding"))
        self.assertEqual(rows[0]["currentFinding"], "ai-1")
        current["aiPreflight"]["comparison"] = {"rows": rows}
        request = dict(version=2, aiFindings=[current_issue], note="Replace the proof.")
        next_rows = rc.baseline({"changes": [request]}, current)
        self.assertEqual(len(next_rows), 1)
        self.assertEqual(next_rows[0]["request"], request["note"])
        self.assertEqual(next_rows[0]["source"], "proof")
        self.assertEqual(next_rows[0]["origin"], 2)

    def test_unchecked_excess_rows_stay_visible(self):
        earlier = version(1, CORRECTED, [dict(FINDING, title=str(i), quote=str(i)) for i in range(13)])
        self.assertEqual(len(rc.context(rc.baseline({"changes": []}, earlier))), 12)
        rows = compare(earlier, version(2, CORRECTED), judgment("p13"))
        self.assertEqual(len(rows), 13)
        self.assertEqual(rows[-1]["status"], "unverified")


class RevisionFlowTests(unittest.TestCase):
    send = base.PreflightTests.send
    transition = base.PreflightTests.transition
    item = staticmethod(base.PreflightTests.item)
    upload = base.PreflightTests.upload
    setUp = base.PreflightTests.setUp

    def test_compare_replacement_in_preflight_and_persist_only_trusted_result(self):
        m, c = self.marketing, self.compliance
        draft = dict(DRAFT, copy=CORRECTED, proofId=self.upload(m, True))
        self.provider.side_effect = [{"input_tokens": 800}, response(findings=[base.PROOF]),
                                     response(findings=[], assessments=[judgment()])]
        preview = self.send(m, dict(draft, action="preflight"))
        submitted = self.item(self.send(m, dict(draft, preflightId=preview["preflightId"])))
        reviewed = self.item(self.transition(c, "claim", submitted))
        note = "Remove the guarantee and timing from the artwork."
        request = self.item(self.transition(c, "request_changes", reviewed, aiFindingIds="ai-1", note=note))
        update = dict(copy=CORRECTED, evidence=DRAFT["evidence"], proofId=self.upload(m), note="New PNG")
        preview = self.transition(m, "preflight", request, **update)
        payload = self.provider.call_args.args[1]
        self.assertIn(note, str(payload["input"]))
        self.assertIn("input_image", str(payload["input"]))
        self.assertNotIn("input_file", str(payload["input"]))
        self.assertIn("assessments", payload["text"]["format"]["schema"]["required"])
        comparison = preview["aiPreflight"]["comparison"]
        self.assertTrue(comparison["checkedProof"])
        self.assertEqual(len(comparison["rows"]), 1)
        self.assertEqual(comparison["rows"][0]["status"], "resolved")
        self.assertEqual(comparison["rows"][0]["request"], note)
        revised = self.item(self.transition(m, "revise", request, **update,
                            preflightId=preview["preflightId"], comparison={"rows": []}))
        queued = self.item(self.transition(c, "claim", revised))
        self.assertEqual(queued["status"], "in_review")
        self.assertEqual(queued["versions"][1]["aiPreflight"]["comparison"], comparison)
        self.assertEqual(self.provider.call_count, 3)

    def test_unavailable_and_manual_comparison_are_scoped_read_only(self):
        m, c = self.marketing, self.compliance
        review = self.item(self.transition(c, "claim", self.item(self.send(m, DRAFT))))
        request = self.item(self.transition(c, "request_changes", review, findingId="payment", note="Remove claim"))
        draft = dict(copy=CORRECTED, evidence=DRAFT["evidence"], note="Updated")
        self.provider.side_effect = AppError(429, "Budget reached")
        preview = self.transition(m, "preflight", request, **draft)
        self.assertEqual(preview["aiPreflight"]["comparison"]["rows"][0]["status"], "unverified")
        revised = self.item(self.transition(m, "revise", request, **draft))
        pair = dict(before=1, after=2)
        self.transition(m, "compare_revision", revised, status=403, **pair)
        self.transition(c, "compare_revision", revised, status=409, revision=1, **pair)
        other = self.send(None, {"action": "create"}, status=201)
        self.transition(other["compliance"], "compare_revision", revised, status=404, **pair)
        for start, end in [(True, 2), (2, 1), (1, 3), (0, 1), (1, 1)]:
            self.transition(c, "compare_revision", revised, status=422, before=start, after=end)
        self.assertEqual(self.provider.call_count, 1)
        self.provider.side_effect = None
        self.provider.return_value = response(findings=[], assessments=[judgment()])
        result = self.transition(c, "compare_revision", revised, **pair)
        self.assertEqual(result["rows"][0]["status"], "resolved")
        self.assertFalse(result["priorAI"])
        self.assertEqual(self.send(c)["submissions"][0], revised)

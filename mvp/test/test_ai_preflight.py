import base64
import os
import unittest
from datetime import timedelta
from unittest.mock import patch

import test_workflow as workflow
from test_workflow import DRAFT, CORRECTED
from test_ai_review import response, FINDING
from clearpath.common import AppError
from clearpath.modules import ai_review, ai_preflight

PROOF = dict(FINDING, source="proof", title="Approval guarantee", quote="Guaranteed in 60 seconds.",
             why="Decisions depend on underwriting.", fix="Remove the approval guarantee.", reference="evidence")


class PreflightTests(unittest.TestCase):
    send = workflow.WorkspaceTests.send
    transition = workflow.WorkspaceTests.transition
    item = staticmethod(workflow.WorkspaceTests.item)

    def setUp(self):
        workflow.WorkspaceTests.setUp(self)
        env = patch.dict(os.environ, OPENAI_API_KEY="test-only")
        env.start()
        self.addCleanup(env.stop)
        provider = patch.object(ai_review, "send", return_value=response())
        self.provider = provider.start()
        self.addCleanup(provider.stop)

    def upload(self, user, pdf=False):
        data = base64.b64encode(b"%PDF-1.4 demo" if pdf else b"\x89PNG\r\n\x1a\nimage").decode()
        return self.send(user, dict(action="attach_proof", name="ad.pdf" if pdf else "ad.png", data=data), status=201)["id"]

    def test_freeform_model_answer_cannot_contradict_structured_counts(self):
        self.provider.return_value = response(findings=[], answer="One actionable issue remains.")
        result = self.send(self.marketing, dict(DRAFT, action="preflight"))["aiPreflight"]
        self.assertEqual(result["summarySource"], "findings")
        self.assertIn("No AI suggestions", result["summary"])
        result["comparison"] = dict(before=1, rows=[dict(status="resolved")])
        self.assertEqual(ai_preflight.finding_summary(result), "Compared with v1 · 1 resolved")
        result["comparison"]["rows"].extend(dict(status=k) for k in ("new", "outstanding", "unverified", "new"))
        self.assertEqual(ai_preflight.finding_summary(result), "Compared with v1 · 1 outstanding · 2 new · 1 to verify · 1 resolved")

    def test_pdf_preview_to_live_revision_and_version_history(self):
        keys = self.send(None, dict(action="create", mode="live", name="Review"), status=201)
        m, c = keys["marketing"], keys["compliance"]
        source = dict(DRAFT, copy=CORRECTED, proofId=self.upload(m, True))
        self.provider.side_effect = [{"input_tokens": 800}, response(findings=[PROOF]), response(findings=[])]
        preview = self.send(m, dict(source, action="preflight"))
        self.assertEqual(preview["findings"], [])
        self.assertEqual(preview["aiPreflight"]["findings"][0]["source"], "proof")
        self.assertEqual(self.send(c)["total"], 0)
        saved = self.item(self.send(m, dict(source, preflightId=preview["preflightId"])))
        self.assertEqual(self.provider.call_count, 2)
        queue = self.send(c, query="page=1")["submissions"][0]
        self.assertEqual(queue["versions"][0]["aiPreflight"]["count"], 1)
        reviewed = self.item(self.transition(c, "claim", saved))
        self.assertEqual(reviewed["versions"][0]["aiPreflight"], preview["aiPreflight"])
        request = self.item(self.transition(c, "request_changes", reviewed, aiFindingIds="ai-1",
                                            note="Please remove the guarantee from page 1."))
        change = request["changes"][0]
        self.assertEqual(change["aiFindings"][0]["quote"], PROOF["quote"])
        self.assertEqual(change["proofName"], "ad.pdf")
        self.assertEqual(change["quote"], "")
        self.assertEqual(change["aiOrigin"], "preflight")
        self.assertEqual(request["status"], "changes_requested")
        v2 = dict(copy=CORRECTED, evidence=DRAFT["evidence"], proofId=self.upload(m), note="Replaced artwork.")
        preview2 = self.transition(m, "preflight", request, **v2)
        self.assertIn("input_image", str(self.provider.call_args))
        self.transition(m, "revise", request, status=409, preflightId=preview["preflightId"], **v2)
        revised = self.item(self.transition(m, "revise", request, preflightId=preview2["preflightId"], **v2))
        self.assertEqual(revised["versions"][0]["aiPreflight"]["findings"][0]["title"], PROOF["title"])
        self.assertEqual(revised["versions"][1]["aiPreflight"]["findings"], [])
        reviewed = self.item(self.transition(c, "claim", revised))
        self.transition(c, "request_changes", reviewed, status=422, aiFindingIds="ai-1", note="stale issue")
        approved = self.item(self.transition(c, "approve", reviewed, confirmed=True, note="Verified new proof."))
        self.assertEqual(approved["decision"]["version"], 2)
        self.assertEqual(self.provider.call_count, 3)

    def test_reject_changed_inputs_and_untrusted_findings(self):
        preview = self.send(self.marketing, dict(DRAFT, action="preflight"))
        cmd = dict(DRAFT, preflightId=preview["preflightId"])
        for change in [dict(copy=CORRECTED), dict(proofId=self.upload(self.marketing)),
                       dict(evidence="Different evidence"), dict(channel="Web"), dict(product="Mortgage")]:
            self.send(self.marketing, {**cmd, **change}, status=409)
        self.assertEqual(self.send(self.marketing)["total"], 0)
        item = self.item(self.send(self.marketing, dict(cmd, aiPreflight={"state":"clear"}, findings=[])))
        self.assertEqual(item["versions"][0]["aiPreflight"]["findings"][0]["title"], FINDING["title"])
        self.transition(self.compliance, "request_changes", item, status=409, aiFindingIds="ai-1", note="Wrong stage")
        review = self.item(self.transition(self.compliance, "claim", item))
        self.transition(self.marketing, "request_changes", review, status=403, aiFindingIds="ai-1", note="Wrong role")
        for ids in ["ai-2", "ai-1,ai-1", "untrusted", "", None]:
            self.transition(self.compliance, "request_changes", review, status=422, aiFindingIds=ids, note="bad")
        self.transition(self.compliance, "approve", review, status=409, confirmed=True, note="Rule still open")
        self.assertEqual(self.send(self.compliance)["submissions"][0]["status"], "in_review")

    def test_ai_unavailable_is_not_reported_as_clear(self):
        self.provider.side_effect = AppError(429, "Daily AI limit reached.")
        result = self.send(self.marketing, dict(DRAFT, action="preflight"))
        self.assertEqual(result["findings"][0]["id"], "payment")
        self.assertEqual(result["aiPreflight"]["state"], "unavailable")
        item = self.item(self.send(self.marketing, dict(DRAFT, preflightId=result["preflightId"])))
        self.assertEqual(item["versions"][0]["aiPreflight"]["state"], "unavailable")
        local = self.send(self.marketing, dict(DRAFT, action="preflight", rulesOnly=True))
        self.assertEqual(local["aiPreflight"]["state"], "skipped")
        self.assertEqual(self.provider.call_count, 1)

    def test_no_cross_workspace_or_expired_result_reuse(self):
        other = self.send(None, {"action":"create"}, status=201)
        draft = dict(DRAFT, proofId=self.upload(self.marketing))
        self.send(other["marketing"], dict(draft, action="preflight"), status=422)
        ticket = self.send(self.marketing, dict(DRAFT, action="preflight"))["preflightId"]
        self.send(other["marketing"], dict(DRAFT, preflightId=ticket), status=409)
        self.now += timedelta(hours=25)
        self.send(self.marketing, dict(DRAFT, preflightId=ticket), status=409)

    def test_reviewer_can_cite_multiple_on_demand_findings_and_recheck_retained_file(self):
        m, c = self.marketing, self.compliance
        submitted = self.item(self.send(m, dict(DRAFT, proofId=self.upload(m))))
        review = self.item(self.transition(c, "claim", submitted))
        self.provider.return_value = response(findings=[FINDING, PROOF])
        answer = self.transition(c, "ai_review", review, question="Which claims?", includeProof=True)
        feedback = dict(aiFindingIds="ai-1,ai-2", aiTicket=answer["aiTicket"], note="Correct both issues.")
        other = self.item(self.transition(c, "claim", self.item(self.send(m, DRAFT))))
        self.transition(c, "request_changes", other, status=409, **feedback)
        request = self.item(self.transition(c, "request_changes", review, **feedback))
        self.assertEqual(len(request["changes"][0]["aiFindings"]), 2)
        self.assertEqual(request["changes"][0]["aiOrigin"], "assistant")
        draft = dict(copy=CORRECTED, evidence=DRAFT["evidence"], keepProof=True)
        result = self.transition(m, "preflight", request, **draft)
        self.assertTrue(result["aiPreflight"]["includedProof"])
        self.assertIn("input_image", str(self.provider.call_args))
        self.transition(m, "revise", request, status=409, copy=CORRECTED, evidence=DRAFT["evidence"],
                        note="Proof removed", preflightId=result["preflightId"])

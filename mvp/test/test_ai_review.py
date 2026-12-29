import base64
import io
import json
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch
from urllib.error import HTTPError

from clearpath.common import AppError
from clearpath.modules import ai_review
from clearpath.storage import MemoryStore
import test_workflow as workflow
from test_workflow import DRAFT

FINDING = dict(title="Payment", source="copy", quote="$199/month", reference="payment",
               why="Evidence missing", fix="Remove the payment claim.")


def response(**fields):
    data = dict(answer="Verify the terms.", rewrite="Explore personal loans.", findings=[FINDING])
    return {"status": "completed", "output": [{"type": "message", "content": [
        {"type": "output_text", "text": json.dumps({**data, **fields})}]}]}


class CreativeTests(unittest.TestCase):
    send = workflow.WorkspaceTests.send
    transition = workflow.WorkspaceTests.transition
    item = staticmethod(workflow.WorkspaceTests.item)

    def setUp(self):
        workflow.WorkspaceTests.setUp(self)
        self.saved = self.item(self.send(self.marketing, DRAFT))
        self.request = {"action": "ai_review", "id": self.saved["id"], "revision": 1, "version": 1,
                        "question": "Why is this claim risky?"}
        env = patch.dict(os.environ, OPENAI_API_KEY="test-only")
        env.start()
        self.addCleanup(env.stop)
        provider = patch.object(ai_review, "send", return_value=response())
        self.provider = provider.start()
        self.addCleanup(provider.stop)

    def test_read_only_scoped_payload_and_advisory_answer(self):
        before = self.send(self.compliance)
        result = self.send(self.compliance, dict(self.request, copy="forged", proofId="forged", model="other"))
        payload = self.provider.call_args.args[1]
        self.assertFalse(payload["store"])
        self.assertNotIn("tools", payload)
        self.assertEqual(payload["model"], ai_review.MODEL)
        self.assertTrue(payload["text"]["format"]["strict"])
        self.assertEqual(len(payload["input"][0]["content"]), 1)
        prompt = payload["input"][0]["content"][0]["text"]
        for value in ("forged", self.compliance, DRAFT["url"], self.saved["id"], "test-only"):
            self.assertNotIn(value, prompt)
        self.assertEqual(json.loads(prompt)["copy"], DRAFT["copy"])
        self.assertEqual(result["findings"][0]["url"], ai_review.preflight.CLOSED_END_RULE)
        self.assertEqual(result["remaining"], 15)
        self.assertEqual(before, self.send(self.compliance))

    def test_denied_requests_never_call_provider(self):
        self.send(None, self.request, status=401)
        other = self.send(None, {"action": "create"}, status=201)
        self.send(other["marketing"], self.request, status=404)
        self.send(self.marketing, self.request, origin="https://other.example", status=403)
        self.send(self.compliance, dict(self.request, draft=DRAFT), status=403)
        self.send(self.compliance, dict(self.request, revision=2), status=409)
        self.send(self.compliance, dict(self.request, version=0), status=409)
        self.send(self.compliance, dict(self.request, question=self.marketing), status=422)
        self.send(self.marketing, dict(self.request, includeProof=True), status=422)
        ws, tag = self.demo_store.read(self.keys["id"])
        ws["members"][0]["products"] = ["Mortgage"]
        self.demo_store.replace(self.keys["id"], ws, tag)
        self.send(self.marketing, self.request, status=404)
        self.send(self.marketing, dict(self.request, draft=DRAFT), status=403)
        self.provider.assert_not_called()

    def test_live_proof_only_by_consent_and_from_current_snapshot(self):
        live = self.send(None, {"action":"create", "mode":"live", "name":"Team"}, status=201)
        data = base64.b64encode(b"\x89PNG\r\n\x1a\nfixture").decode()
        uploaded = self.send(live["marketing"], {"action":"attach_proof", "name":"private.png", "data":data}, status=201)
        item = self.item(self.send(live["marketing"], dict(DRAFT, proofId=uploaded["id"])))
        req = dict(self.request, id=item["id"])
        self.send(live["marketing"], req)
        self.assertNotIn(data, str(self.provider.call_args))
        result = self.send(live["compliance"], dict(req, includeProof=True))
        self.assertTrue(result["includedProof"])
        self.assertIn("data:image/png;base64," + data, str(self.provider.call_args))
        self.assertNotIn("private.png", str(self.provider.call_args))

    def test_pdf_budget_check_precedes_generation(self):
        data = base64.b64encode(b"%PDF-1.7 fixture").decode()
        proof = self.send(self.marketing, {"action":"attach_proof", "name":"x.pdf", "data":data}, status=201)
        item = self.item(self.send(self.marketing, dict(DRAFT, proofId=proof["id"])))
        req = dict(self.request, id=item["id"], includeProof=True)
        self.provider.side_effect = [{"input_tokens":12001}, {"input_tokens":300}, response()]
        self.send(self.marketing, req, status=413)
        self.assertEqual(self.provider.call_count, 1)
        self.send(self.marketing, req)
        self.assertIn("data:application/pdf;base64,", str(self.provider.call_args))

    def test_restore_disclosure_and_recheck_final_length(self):
        disclosure = "We may earn a commission if you apply through links on this page."
        result = ai_review.check_rewrite({"rewrite":"Explore loans."}, "Get approved now. " + disclosure,
                                         "Personal loan", "Affiliate", "under 10 words")
        self.assertEqual(result["rewrite"], "Explore loans.\n" + disclosure)
        self.assertTrue(result["restoredDisclosure"])
        self.assertTrue(result["overLimit"])
        self.assertFalse(result["rewriteChecks"])

    def test_do_not_restore_unsupported_claim_or_accept_changed_disclosure(self):
        original = "Guaranteed $199/month and we receive compensation."
        result = ai_review.check_rewrite({"rewrite":"Explore loans."}, original, "Personal loan", "Affiliate", "")
        self.assertEqual(result["rewrite"], "Explore loans.")
        self.assertTrue(result["changedDisclosure"])
        self.assertIn("Affiliate compensation disclosure", result["rewriteChecks"])
        changed = ai_review.check_rewrite({"rewrite":"We may earn a commission."}, original,
                                          "Personal loan", "Affiliate", "")
        self.assertTrue(changed["changedDisclosure"])

    def test_count_words_independent_of_generated_claim(self):
        question = "Make this under 3 words"
        self.assertTrue(ai_review.length_check(question, "Explore personal loans.")["overLimit"])
        self.assertFalse(ai_review.length_check("at most 3 words", "Explore personal loans.")["overLimit"])
        self.assertEqual(ai_review.length_check(question, "Explore loans.")["wordCount"], 2)

    def test_draft_and_followup_leave_no_record(self):
        self.send(self.marketing, dict(self.request, draft=DRAFT, history="Review the earlier claim"))
        prompt = self.provider.call_args.args[1]["input"][0]["content"][0]["text"]
        self.assertEqual(json.loads(prompt)["priorDiscussion"], "Review the earlier claim")
        self.assertEqual(len(self.send(self.marketing)["submissions"]), 1)
        with patch.dict(os.environ, OPENAI_API_KEY=""):
            self.send(self.marketing, self.request, status=503)
        self.assertEqual(self.provider.call_count, 1)

    def test_reject_untrusted_output_and_strip_unmatched_quotes(self):
        self.provider.side_effect = [response(action="approve"), response(findings=[dict(FINDING, url="https://example.org")]),
                                     response(findings=[dict(FINDING, source="proof")]),
                                     response(findings=[dict(FINDING, quote="fabricated")])]
        for _ in range(3):
            self.send(self.compliance, self.request, status=502)
        result = self.send(self.compliance, self.request)
        self.assertEqual(result["findings"][0]["quote"], "")
        self.assertEqual(self.send(self.marketing)["submissions"][0]["status"], "submitted")

    def test_budgets_shared_by_role_and_utc_day(self):
        for minute in range(4):
            for _ in range(4):
                self.send(self.compliance, self.request)
            self.send(self.marketing, self.request, status=429)
            self.now += timedelta(minutes=1)
        self.send(self.marketing, self.request, status=429)
        self.assertEqual(self.provider.call_count, 16)
        self.now += timedelta(days=1)
        self.assertEqual(self.send(self.marketing, self.request)["remaining"], 15)

    def test_concurrent_budget_and_site_cap(self):
        store = MemoryStore()
        def reserve(i):
            try:
                ai_review.reserve(store, "one", self.now)
                return True
            except AppError as exc:
                self.assertEqual(exc.status, 429)
                return False
        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertEqual(sum(pool.map(reserve, range(12))), 4)
        for i in range(96):
            ai_review.reserve(store, str(i), self.now)
        with self.assertRaises(AppError):
            ai_review.reserve(store, "another", self.now)


class TransportTests(unittest.TestCase):
    @patch('clearpath.modules.ai_review.build_opener')
    def test_sanitized_http_errors(self, opener):
        for code, expected in [(401,503),(429,429),(400,502),(500,502)]:
            opener.return_value.open.side_effect = HTTPError("https://api.openai.com", code, "private", {}, io.BytesIO(b"private"))
            with self.assertRaises(AppError) as error:
                ai_review.send("private", {})
            self.assertEqual(error.exception.status, expected)
            self.assertNotIn("private", str(error.exception))

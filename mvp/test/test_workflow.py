import base64
import io
import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import uuid4
from wsgiref.util import setup_testing_defaults

from clearpath.service import create_app
from clearpath.storage import MemoryStore

DRAFT = {
    "action": "submit", "title": "Personal loan landing page", "product": "Personal loan", "channel": "Affiliate",
    "partner": "RateBridge", "launch": "2027-01-14", "url": "https://ratebridge.example/offer",
    "copy": "Payments from $199/month. We may earn a commission if you apply.",
    "evidence": "Illustrative offer terms PL-104.",
}
CORRECTED = "Explore personal loans. We may earn a commission if you apply."


class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2027, 1, 1, 12, tzinfo=UTC)
        self.app = create_app(MemoryStore(), lambda: self.now)
        self.keys = self.send(None, {"action": "create"}, status=201)
        self.marketing = self.keys["marketing"]
        self.compliance = self.keys["compliance"]

    def send(self, token, command=None, *, status=200, origin="https://review.example", query=""):
        environ = {}
        setup_testing_defaults(environ)
        environ.update(HTTP_HOST="review.example", HTTP_ORIGIN=origin, QUERY_STRING=query)
        environ["wsgi.url_scheme"] = "https"
        if token:
            environ["HTTP_AUTHORIZATION"] = "Bearer " + token
        if command is not None:
            data = json.dumps({"requestId": str(uuid4()), **command}).encode()
            environ.update(REQUEST_METHOD="POST", CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(data)))
            environ["wsgi.input"] = io.BytesIO(data)
        result = []
        body = json.loads(b"".join(self.app(environ, lambda line, headers: result.extend([int(line[:3]), dict(headers)]))))
        self.assertEqual(result[1]["Cache-Control"], "no-store")
        if status is None:
            return result[0], body
        self.assertEqual(result[0], status, body.get("error"))
        return body

    def transition(self, token, action, item, status=200, **fields):
        return self.send(token, {"action": action, "id": item["id"], "revision": item["revision"],
                                 "version": item["versions"][-1]["number"], **fields}, status=status)

    @staticmethod
    def item(response):
        return next(item for item in response["submissions"] if item["id"] == response.get("selectedId"))

    def test_role_handoff_preserves_snapshots_and_prevents_stale_approval(self):
        self.send(self.compliance, DRAFT, status=403)
        draft = {**DRAFT, "requestId": str(uuid4())}
        submitted = self.item(self.send(self.marketing, draft))
        self.assertEqual(len(self.send(self.marketing, draft)["submissions"]), 1)
        self.send(self.marketing, {**draft, "title": "Changed"}, status=409)
        self.assertEqual(self.send(self.compliance)["submissions"][0]["id"], submitted["id"])
        claimed = self.item(self.transition(self.compliance, "claim", submitted))
        self.transition(self.compliance, "approve", claimed, status=409, note="Blocked", confirmed=True)
        returned = self.item(self.transition(self.compliance, "request_changes", claimed, findingId="payment",
                                              quote="$199/month", note="Remove the payment claim"))
        revised = self.item(self.transition(self.marketing, "revise", returned, copy=CORRECTED,
                                            evidence=DRAFT["evidence"], note="Removed payment claim."))
        self.assertEqual(revised["versions"][0]["copy"], DRAFT["copy"])
        self.assertEqual(revised["versions"][1]["findings"], [])
        self.assertEqual(revised["changes"][0]["version"], 1)
        self.transition(self.compliance, "approve", claimed, status=409, note="Stale", confirmed=True)
        reviewed = self.item(self.transition(self.compliance, "claim", revised))
        self.transition(self.compliance, "approve", reviewed, status=422, note="Missing confirmation")
        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = list(pool.map(lambda _: self.transition(self.compliance, "approve", reviewed, status=None,
                                                              note="Reviewed evidence.", confirmed=True), range(2)))
        self.assertEqual(sorted(code for code, _ in attempts), [200, 409])
        approved = self.send(self.marketing)["submissions"][0]
        self.assertEqual(approved["decision"]["version"], 2)
        self.assertEqual(len(approved["activity"]), 6)

    def test_access_expiry_origin_and_workspace_isolation(self):
        other = self.send(None, {"action": "create"}, status=201)
        self.send(None, status=401)
        invalid_key = self.marketing.split(".")[0] + "." + other["marketing"].split(".")[1]
        self.send(invalid_key, status=401)
        self.send(self.marketing, DRAFT, origin="https://other.example", status=403)
        self.send(self.marketing, {**DRAFT, "partner": ""}, status=422)
        self.send(self.marketing, {**DRAFT, "url": "javascript:alert(1)"}, status=422)
        self.send(self.marketing, DRAFT)
        self.assertEqual(self.send(other["compliance"])["submissions"], [])
        self.now += timedelta(days=7)
        self.send(self.marketing, status=401)

    def test_draft_preflight_disposition_and_approval_gate(self):
        preview = {**DRAFT, "action": "preflight"}
        self.send(self.compliance, preview, status=403)
        self.assertEqual(self.send(self.marketing, preview)["findings"][0]["excerpt"], "$199/month")
        self.assertEqual(self.send(self.compliance)["submissions"], [])
        created = self.item(self.send(self.marketing, DRAFT))
        claimed = self.item(self.transition(self.compliance, "claim", created))
        payload = dict(findingId="payment", note="Evidence checked.", outcome="verified")
        self.transition(self.marketing, "finding_disposition", claimed, status=403, **payload)
        cleared = self.item(self.transition(self.compliance, "finding_disposition", claimed, **payload))
        self.assertEqual(cleared["versions"][0]["dispositions"]["payment"]["note"], payload["note"])
        reopened = self.item(self.transition(self.compliance, "finding_disposition", cleared, findingId="payment", outcome="reopen"))
        self.transition(self.compliance, "approve", reopened, status=409, note="Cannot approve", confirmed=True)
        rechecked = self.item(self.transition(self.compliance, "finding_disposition", reopened, **payload))
        self.transition(self.compliance, "approve", rechecked, note="Evidence supports the claim.", confirmed=True)

    def test_remediation_requires_matching_recheck_before_release(self):
        submitted = self.item(self.send(self.marketing, {**DRAFT, "copy": CORRECTED}))
        observed = {"url": DRAFT["url"], "copy": CORRECTED, "note": "Compared with approved copy."}
        self.transition(self.compliance, "observe_placement", submitted, status=409, **observed)
        claimed = self.item(self.transition(self.compliance, "claim", submitted))
        approved = self.item(self.transition(self.compliance, "approve", claimed, note="Evidence verified.", confirmed=True))
        mismatch = {**observed, "copy": DRAFT["copy"]}
        flagged = self.item(self.transition(self.compliance, "observe_placement", approved, **mismatch))
        ref = flagged["placement"]["followups"][0]["reference"]
        self.transition(self.marketing, "hold_placement", flagged, status=403, caseRef=ref, note="Stop distribution")
        held = self.item(self.transition(self.compliance, "hold_placement", flagged, caseRef=ref, note="Stop distribution"))

        def correction(item):
            fixed = self.item(self.transition(self.marketing, "submit_correction", item, caseRef=ref, **observed))
            correction_id = fixed["placement"]["followups"][0]["corrections"][-1]["id"]
            return fixed, {"caseRef": ref, "correctionId": correction_id}

        fixed, case = correction(held)
        self.transition(self.compliance, "release_hold", fixed, status=409, **case, note="Too early")
        returned = self.item(self.transition(self.compliance, "verify_correction", fixed, **case, **mismatch))
        self.assertEqual(returned["placement"]["followups"][0]["stage"], "awaiting_correction")
        self.assertIsNone(returned["placement"]["followups"][0]["hold"]["releasedAt"])
        fixed, case = correction(returned)
        verified = self.item(self.transition(self.compliance, "verify_correction", fixed, **case, **observed))
        self.assertEqual(verified["placement"]["followups"][0]["stage"], "ready_for_release")
        self.assertIsNone(verified["placement"]["followups"][0]["hold"]["releasedAt"])
        self.transition(self.marketing, "release_hold", verified, status=403, **case, note="Wrong role")
        reflagged = self.item(self.transition(self.compliance, "observe_placement", verified, **mismatch))
        self.transition(self.compliance, "release_hold", reflagged, status=409, **case, note="Verification invalidated")
        fixed, case = correction(reflagged)
        verified = self.item(self.transition(self.compliance, "verify_correction", fixed, **case, **observed))
        released = self.item(self.transition(self.compliance, "release_hold", verified, **case, note="Verified and released."))
        final = released["placement"]["followups"][0]
        self.assertEqual(final["stage"], "closed")
        self.assertEqual(len(final["corrections"]), 3)
        self.assertEqual(final["hold"]["releaseReason"], "Verified and released.")
        self.assertEqual(released["decision"], approved["decision"])

    def test_guided_case_and_proof_are_shared_only_after_attachment(self):
        guide = self.send(None, {"action": "create", "sample": True}, status=201)
        snapshot = self.send(guide["compliance"])
        self.assertEqual(len(snapshot["submissions"]), 3)
        self.assertEqual(next(item["title"] for item in snapshot["submissions"] if item["id"] == snapshot["demoId"]),
                         "Personal loan landing page")
        data = base64.b64encode(b"\x89PNG\r\n\x1a\nproof").decode()
        proof = self.send(self.marketing, {"action": "attach_proof", "name": "proof.png", "data": data}, status=201)
        query = "proof=" + proof["id"]
        self.send(self.compliance, query=query, status=404)
        self.send(self.marketing, {**DRAFT, "proofId": proof["id"]})
        self.assertEqual(self.send(self.compliance, query=query)["data"], data)
        self.send(guide["compliance"], query=query, status=404)

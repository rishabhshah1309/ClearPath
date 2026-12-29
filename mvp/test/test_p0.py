import base64
import io
import json
import unittest
from datetime import UTC, datetime
from unittest.mock import patch
from uuid import uuid4

import test_workflow as suite
from clearpath.storage import MemoryStore
from clearpath.service import create_app
from clearpath.modules.intake import PRODUCTS


class Onboarding(unittest.TestCase):
    send = suite.WorkspaceTests.send
    transition = suite.WorkspaceTests.transition
    item = staticmethod(suite.WorkspaceTests.item)

    def setUp(self):
        self.now = datetime(2027, 1, 1, 12, tzinfo=UTC)
        self.store = MemoryStore()
        self.app = create_app(MemoryStore(), lambda: self.now, live_store=self.store)
        self.keys = self.send(None, {"action": "create", "mode": "live", "name": "P0",
                                     "marketer": "Taylor", "reviewer": "Riley"}, status=201)
        self.marketing, self.compliance = self.keys["marketing"], self.keys["compliance"]

    def member(self, action="add_member", **fields):
        return self.send(self.compliance, {"action": action, "teamRevision": self.send(self.compliance)["teamRevision"],
                                           "name": "Avery", "role": "compliance", "products": [PRODUCTS[0]],
                                           "permissions": [], **fields})

    def sample(self):
        return {"filename": "Tracker.xlsx", **self.send(self.marketing, {"action": "template"})}

    def test_excel_mapping_duplicates_and_full_remediation(self):
        from openpyxl import load_workbook
        data = self.sample()
        book = load_workbook(io.BytesIO(base64.b64decode(data["data"])))
        sheet = book.create_sheet("Original")
        sheet.append(["Portfolio pending review"])
        sheet.append(["Ad", "Product", "Channel", "Launch", "Copy", "Terms", "Partner", "URL", "ID", "Status"])
        row = [suite.DRAFT[key] for key in ("title", "product", "channel", "launch", "copy", "evidence", "partner", "url")]
        row[3] = self.now.date()
        sheet.append(row + ["ref-A", "Approved"])
        sheet.append(row + ["ref-A"])
        sheet.append(["Bad row"])
        sheet.append(row[:4] + ["=1+1"] + row[5:])
        out = io.BytesIO()
        book.save(out)
        payload = dict(filename="Tracker.xlsx", sheet="Original", header=2, data=base64.b64encode(out.getvalue()).decode())
        preview = self.send(self.marketing, {"action": "preview_import", **payload})
        self.assertTrue(preview["issue"])
        payload["mapping"] = {**preview["mapping"], "title": "0"}
        preview = self.send(self.marketing, {"action": "preview_import", **payload})
        self.assertEqual(preview["rows"][0]["findings"], 1)
        self.assertTrue(preview["rows"][1]["duplicate"])
        self.assertTrue(all(r.get("issue") for r in preview["rows"][2:]))
        self.send(self.compliance, {"action": "import_reviews", "rows": [3], **payload}, status=403)
        self.send(self.marketing, {"action": "import_reviews", "rows": [3, 5], **payload}, status=409)
        self.assertEqual(self.send(self.compliance)["total"], 0)
        data = {"action": "import_reviews", "rows": [3], **payload}
        self.assertEqual(self.send(self.marketing, data)["imported"], 1)
        self.send(self.marketing, data, status=409)
        row = self.send(self.compliance)["submissions"][0]
        self.assertEqual(row["status"], "submitted")
        self.assertNotIn("copy", row["versions"][0])
        item = self.item(self.send(self.compliance, query="review=" + row["id"]))
        self.assertEqual(item["source"]["status"], "Approved")
        self.assertIsNone(item["decision"])
        self.assertEqual(item["source"]["row"], 3)
        item = self.item(self.transition(self.compliance, "claim", item))
        item = self.item(self.transition(self.compliance, "request_changes", item, note="Remove claim", findingId="payment"))
        item = self.item(self.transition(self.marketing, "revise", item, copy=suite.CORRECTED,
                                         evidence=suite.DRAFT["evidence"], note="Removed"))
        item = self.item(self.transition(self.compliance, "claim", item))
        item = self.item(self.transition(self.compliance, "approve", item, confirmed=True, note="Checked"))
        self.assertEqual(item["decision"]["actor"], "Riley")
        observation = dict(copy=suite.CORRECTED, url=item["url"], note="Verified independently")
        item = self.item(self.transition(self.compliance, "observe_placement", item, copy="Wrong", url=item["url"]))
        case = {"caseRef": item["placement"]["followups"][0]["reference"]}
        item = self.item(self.transition(self.compliance, "hold_placement", item, **case, note="Pause"))
        item = self.item(self.transition(self.marketing, "submit_correction", item, **case, **observation))
        case["correctionId"] = item["placement"]["followups"][0]["corrections"][0]["id"]
        item = self.item(self.transition(self.compliance, "verify_correction", item, **case, **observation))
        item = self.item(self.transition(self.compliance, "release_hold", item, **case, note="Confirmed"))
        self.assertEqual(item["placement"]["followups"][0]["stage"], "closed")
        self.assertEqual(item["activity"][-1]["actor"], "Riley")

    def test_balancing_permissions_and_revocation(self):
        added = self.member()
        uid, token = added["user"]["id"], added["token"]
        self.send(self.marketing, {"action": "add_member"}, status=403)
        first = self.item(self.send(self.marketing, suite.DRAFT))
        second = self.item(self.send(self.marketing, {**suite.DRAFT, "copy": suite.CORRECTED}))
        self.assertEqual([first["reviewer"], second["reviewer"]], ["compliance", uid])
        self.transition(token, "claim", first, status=403)
        self.transition(token, "assign", first, status=403, reviewer=uid)
        second = self.item(self.transition(token, "claim", second))
        self.transition(token, "approve", second, status=403, note="Reviewed", confirmed=True)
        self.member("edit_member", memberId=uid, permissions=["approve"], available=False)
        approved = self.item(self.transition(token, "approve", second, note="Reviewed", confirmed=True))
        self.assertEqual(approved["decision"]["actorId"], uid)
        third = self.item(self.send(self.marketing, suite.DRAFT))
        self.assertEqual(third["reviewer"], "compliance")
        third = self.item(self.transition(self.compliance, "assign", third, reviewer=uid))
        self.transition(self.compliance, "claim", third, status=403)
        self.member("revoke_member", memberId=uid)
        self.send(token, status=401)
        self.assertEqual(self.send(self.compliance, query="page=1&owner=unassigned")["count"], 1)
        self.transition(self.compliance, "claim", third, status=409)
        refreshed = self.item(self.send(self.compliance, query="review=" + third["id"]))
        self.transition(self.compliance, "claim", refreshed)
        access = self.member("rotate_member", memberId=uid)
        self.send(token, status=401)
        self.assertNotIn('"key":', json.dumps(self.send(access["token"])))
        self.assertNotIn(access["token"].split(".")[-1], json.dumps(self.store.read(self.keys["id"])))

    def test_product_scope_blocks_files_and_own_work_after_role_change(self):
        member = self.member(role="marketing")
        token, uid = member["token"], member["user"]["id"]
        self.send(token, {"action": "preview_import"}, status=403)
        self.send(token, {**suite.DRAFT, "product": "Mortgage"}, status=403)
        proof = self.send(self.marketing, {"action": "attach_proof", "name": "file.pdf",
                            "data": base64.b64encode(b"%PDF-1.7 example").decode()}, status=201)
        other = self.item(self.send(self.marketing, {**suite.DRAFT, "product": "Mortgage", "proofId": proof["id"]}))
        self.assertEqual(self.send(token)["total"], 0)
        self.send(token, query="proof=" + proof["id"], status=404)
        self.send(token, query="review=" + other["id"], status=404)
        own = self.item(self.send(token, suite.DRAFT))
        switched = self.member("edit_member", memberId=uid, permissions=["approve"])
        self.send(token, status=401)
        self.transition(self.compliance, "assign", own, reviewer=uid, status=422)
        self.transition(switched["token"], "claim", own, status=403)

    def test_large_csv_paging_isolation_and_record_fetch(self):
        csv = "Title,Product,Channel,Launch,Copy,Terms,ID\n" + "".join(
            f"Ad {n},Credit card,Web,01/20/2027,{'a'*2000},Proof,XL-{n}\n" for n in range(250))
        cmd = {"action": "import_reviews", "filename": "Reviews.csv", "data": base64.b64encode(csv.encode()).decode(),
               "requestId": str(uuid4()), "rows": list(range(2, 252))}
        self.assertEqual(self.send(self.marketing, cmd)["imported"], 250)
        self.assertEqual(self.send(self.marketing, cmd)["total"], 250)
        with patch.object(self.store, "read_records", wraps=self.store.read_records) as fetch:
            page = self.send(self.compliance, query="page=10")
            self.assertEqual(len(page["submissions"]), 25)
            self.assertFalse(fetch.called)
            self.assertEqual(self.send(self.compliance, query="since=" + str(page["generation"])), {"unchanged": True})
            row = self.send(self.compliance, query="page=1&q=xl-200")["submissions"][0]
            self.assertEqual(row["title"], "Ad 200")
            item = self.item(self.send(self.compliance, query="review=" + row["id"]))
            self.assertEqual(fetch.call_count, 1)
            self.assertEqual(len(item["versions"][0]["copy"]), 2000)
        with patch.object(self.store, "write_records", wraps=self.store.write_records) as write:
            self.transition(self.compliance, "claim", item)
            self.assertEqual(len(write.call_args.args[2]), 1)
        self.assertEqual(self.send(self.compliance, query="page=1&status=in_review")["count"], 1)

    def test_old_workspace_migrates_without_losing_links(self):
        from clearpath.workflow import apply
        wid = self.keys["id"]
        ws, tag = self.store.read(wid)
        ws["keys"] = {m["role"]: m["key"] for m in ws.pop("members")}
        apply(ws, "marketing", suite.DRAFT, self.now)
        self.store.replace(wid, ws, tag)
        item = self.send(self.compliance)["submissions"][0]
        self.transition(self.compliance, "claim", item)
        self.assertIn("_batch", self.store.read(wid)[0]["submissions"][0])
        self.assertEqual(self.send(self.marketing)["submissions"][0]["status"], "in_review")

    def test_thousand_record_blob_directory_and_unchanged_poll(self):
        from clearpath.storage import BlobStore, encode_json
        from copy import deepcopy
        store = BlobStore(live=True)
        self.app = create_app(MemoryStore(), lambda: self.now, live_store=store)
        blobs = {}
        def put(path, value, *args):
            blobs[path] = deepcopy(value)
        def get(path):
            return deepcopy(blobs.get(path)), "etag"
        with patch.object(store, "_put", side_effect=put), patch.object(store, "_get", side_effect=get), \
                patch.object(store, "_meta", return_value="etag"):
            keys = self.send(None, {"action": "create", "mode": "live", "name": "Archive"}, status=201)
            for batch in range(4):
                csv = "Title,Product,Channel,Launch,Copy,Terms,ID\n" + "".join(
                    f"Ad {batch}-{n},Credit card,Web,01/20/2027,Reward offer,Brief,ID-{batch}-{n}\n" for n in range(250))
                self.send(keys["marketing"], {"action": "import_reviews", "filename": "Reviews.csv",
                         "data": base64.b64encode(csv.encode()).decode(), "rows": list(range(2, 252))})
            directory = blobs["live/workspaces/" + keys["id"] + ".json"]
            self.assertIn("directoryV1", directory)
            self.assertLess(len(encode_json(directory)), 450000)
            page = self.send(keys["compliance"], query="page=40")
            self.assertEqual((page["count"], len(page["submissions"])), (1000, 25))
            with patch("clearpath.storage.zlib.decompress", side_effect=AssertionError):
                self.assertTrue(self.send(keys["marketing"], query="since=" + str(page["generation"]))["unchanged"])
            self.transition(keys["compliance"], "claim", page["submissions"][0])
            self.assertEqual(self.send(keys["marketing"], query="page=1&status=in_review")["count"], 1)

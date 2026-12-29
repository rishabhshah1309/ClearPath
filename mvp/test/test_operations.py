import os
import unittest
from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

import test_p0 as onboarding
from test_workflow import DRAFT, CORRECTED
from test_ai_review import response, FINDING
from clearpath.modules import ai_review


class Operations(unittest.TestCase):
    setUp = onboarding.Onboarding.setUp
    send = onboarding.Onboarding.send
    transition = onboarding.Onboarding.transition
    item = staticmethod(onboarding.Onboarding.item)
    member = onboarding.Onboarding.member

    def submit(self, **values):
        return self.item(self.send(self.marketing, {**DRAFT, "copy": CORRECTED, **values}))

    def act(self, action, item, **data):
        who = self.marketing if action in ("withdraw", "revise") else self.compliance
        return self.item(self.transition(who, action, item, **data))

    def bulk(self, rows, op, **data):
        return dict(action="bulk", operation=op, items=[dict(id=r["id"], revision=r["revision"]) for r in rows], **data)

    def test_queue_lanes_and_next_eligible_review(self):
        a = self.submit(title="Deadline", launch="2027-01-01")
        b = self.submit(title="Later", launch="2027-01-15")
        c = self.compliance
        def queue(lane):
            return self.send(c, query="page=1&lane="+lane)
        self.assertEqual(queue("ready")["count"], 2)
        self.assertEqual(queue("ready")["nextReview"]["id"], a["id"])
        self.assertNotIn("nextReview", self.send(self.marketing))
        self.assertEqual(self.send(c,query="review="+a["id"])["nextReview"]["id"], b["id"])
        a = self.act("claim", a)
        self.now += timedelta(days=1)
        self.assertEqual(queue("in_review")["count"], 1)
        self.assertEqual([r["id"] for r in queue("overdue")["submissions"]], [a["id"]])
        a = self.act("request_changes", a, note="Check offer.")
        self.assertEqual(queue("changes_requested")["count"], 1)
        self.assertEqual(queue("overdue")["count"], 0)
        r = self.member()
        self.act("assign", b, reviewer=r["user"]["id"])
        self.assertNotIn("nextReview",queue("ready"))
        self.assertEqual(self.send(r["token"])["nextReview"]["id"],b["id"])
        a = self.act("revise", a, copy=CORRECTED+" Updated.", evidence="PL-2", note="Verified.")
        self.assertEqual(queue("ready")["count"],2)
        self.assertEqual(queue("ready")["nextReview"]["id"],a["id"])

    def test_bulk_atomic_permissions_stale_request_replay_and_order(self):
        c = self.compliance
        r = self.member()
        a = self.submit(title="A")
        b = self.submit(title="B")
        cmd = self.bulk([a, b], "assign", reviewer=r["user"]["id"])
        self.send(self.marketing, cmd, status=403)
        self.send(r["token"], cmd, status=403)
        self.send(c, dict(cmd, operation="approve"), status=422)
        self.send(c, dict(cmd, items=cmd["items"]*2), status=422)
        b = self.item(self.transition(r["token"],"claim",b))
        self.send(c, cmd, status=409)
        self.assertEqual(self.send(c, query="review="+a["id"])["submissions"][0]["reviewer"], "compliance")
        cmd = self.bulk([a,b], "assign", reviewer=r["user"]["id"], requestId=str(uuid4()))
        saved = self.send(c, cmd)
        self.assertTrue(all(s["reviewer"] == r["user"]["id"] for s in saved["submissions"]))
        self.assertEqual(saved["generation"], self.send(c, cmd)["generation"])
        self.assertTrue(self.send(r["token"])["unread"])
        urgent = next(s for s in saved["submissions"] if s["id"] == a["id"])
        self.send(c, self.bulk([urgent], "priority", priority="urgent"))
        queued = self.send(c, query="page=1")["submissions"]
        self.assertEqual(queued[0]["id"], a["id"])
        self.send(c, self.bulk(queued, "remind"))
        inbox = self.send(r["token"])["notifications"]
        self.assertEqual(sum(n["kind"] == "Reminder" for n in inbox), 2)

    def test_past_due_escalation_scope_read_and_revision_reminder(self):
        c, m = self.compliance, self.marketing
        r = self.member()
        other = self.member(name="Card specialist", products=["Credit card"])["token"]
        submitted = self.submit(launch="2027-01-01")
        assigned = self.act("assign", submitted, reviewer=r["user"]["id"])
        self.assertFalse(self.send(other)["notifications"])
        self.now += timedelta(days=1)
        inbox = self.send(c)["notifications"]
        alert = next(n for n in inbox if n["kind"]=="Escalation")
        mark = dict(action="acknowledge", ids=[alert["id"]])
        self.send(other, mark, status=409)
        self.send(c, mark)
        self.assertTrue(next(n for n in self.send(c)["notifications"] if n["id"]==alert["id"])["read"])
        self.assertFalse(next(n for n in self.send(r["token"])["notifications"] if n["id"]==alert["id"])["read"])
        reviewed = self.item(self.transition(r["token"],"claim",assigned))
        returned = self.item(self.transition(r["token"],"request_changes",reviewed,note="Fix copy."))
        self.assertFalse(any(n["kind"]=="Escalation" for n in self.send(c)["notifications"]))
        self.send(c,self.bulk([returned],"remind"))
        self.assertEqual({n["kind"] for n in self.send(m)["notifications"]},{"Revision","Reminder"})
        self.act("revise",self.item(self.send(m,query="review="+returned["id"])),copy=CORRECTED+" Updated.",evidence="PL-2",note="Updated.")
        self.assertTrue(any(n["kind"]=="Revision" for n in self.send(r["token"])["notifications"]))

    def test_reject_withdraw_reopen_archive_and_period_metrics(self):
        c, m = self.compliance, self.marketing
        a = self.submit()
        other = self.member(role="marketing")["token"]
        self.transition(other,"withdraw",a,note="no",status=403)
        self.transition(c,"reject",a,note="no",status=409)
        withdrawn = self.act("withdraw",a,note="Offer pulled")
        self.transition(m,"reopen",withdrawn,note="no",status=403)
        self.transition(c,"reopen",withdrawn,note="",status=422)
        reopened = self.act("reopen",withdrawn,note="Back in market")
        rejected = self.act("reject",reopened,note="Cannot substantiate offer")
        self.assertEqual(rejected["closure"]["status"],"rejected")
        self.transition(c,"approve",rejected,confirmed=True,note="stale",status=409)
        self.now += timedelta(days=8)
        active = self.act("reopen",rejected,note="Recheck terms")
        self.assertEqual([d["status"] for d in active["pastDecisions"]],["withdrawn","rejected"])
        approved = self.act("approve",active,note="Validated terms",confirmed=True)
        dashboard = self.send(c,query="list=analytics&days=7")["analytics"]
        self.assertEqual(dashboard["current"]["completed"],1)
        self.assertEqual(dashboard["previous"]["completed"],1)
        self.assertEqual(dashboard["current"]["median"],192)
        self.assertEqual(dashboard["current"]["first"],100)
        self.assertNotIn("analytics", self.send(m,query="list=analytics"))
        self.send(c, query="list=analytics&days=-1",status=422)
        self.assertIsNone(self.act("reopen",approved,note="Pricing changed")["decision"])

    def test_expiry_pacific_boundary_and_open_hold_protection(self):
        c=self.compliance
        item=self.act("claim",self.submit(launch="2027-01-01"))
        self.transition(c,"approve",item,confirmed=True,note="OK",validThrough="2026-12-31",status=422)
        approved=self.act("approve",item,confirmed=True,note="OK",validThrough="2027-01-01")
        flagged=self.act("observe_placement",approved,copy="Wrong copy",url=DRAFT["url"])
        held=self.act("hold_placement",flagged,caseRef=flagged["placement"]["followups"][0]["reference"],note="Pause")
        self.now+=timedelta(hours=19,minutes=59)
        before=self.send(c)
        self.assertEqual(before["submissions"][0]["status"],"approved")
        self.now+=timedelta(minutes=1)
        after=self.send(c,query=f"page=1&since={before['generation']}&day={before['today']}")
        self.assertEqual(after["submissions"][0]["status"],"expired")
        self.assertIn("Expiration",[n["kind"] for n in after["notifications"]])
        self.assertEqual(self.send(c,query="list=placements")["count"],1)
        self.transition(c,"observe_placement",held,copy=CORRECTED,url=DRAFT["url"],status=409)
        self.transition(c,"reopen",held,note="cancel hold",status=409)

    def test_ai_gate_audit_and_reset_on_reopen(self):
        m,c=self.marketing,self.compliance
        draft=dict(DRAFT,copy=CORRECTED)
        with patch.dict(os.environ,OPENAI_API_KEY="test-only"),patch.object(ai_review,"send",return_value=response(findings=[dict(FINDING,quote="Explore")])):
            ticket=self.send(m,dict(draft,action="preflight"))["preflightId"]
        review=self.act("claim",self.submit(preflightId=ticket))
        cmd=dict(outcome="accepted",issueId="ai-1",note="Need evidence.")
        self.transition(m,"ai_disposition",review,**cmd,status=403)
        self.transition(c,"ai_disposition",review,**dict(cmd,issueId="ai-2"),status=422)
        self.transition(c,"ai_disposition",review,**dict(cmd,note=""),status=422)
        self.transition(c,"approve",review,note="OK",confirmed=True,status=409)
        accepted=self.act("ai_disposition",review,**cmd)
        self.transition(c,"approve",accepted,note="OK",confirmed=True,status=409)
        dismissed=self.act("ai_disposition",accepted,**dict(cmd,outcome="dismissed",note="Not a payment claim"))
        self.assertEqual(dismissed["activity"][-1]["disposition"]["actor"],"Riley")
        self.transition(c,"request_changes",dismissed,aiFindingIds="ai-1",note="Closed",status=409)
        opened=self.act("ai_disposition",dismissed,**dict(cmd,outcome="reopen"))
        verified=self.act("ai_disposition",opened,**dict(cmd,outcome="verified",note="PL-104"))
        approved=self.act("approve",verified,note="Supported",confirmed=True)
        again=self.act("reopen",approved,note="Check new terms.")
        self.assertNotIn("aiDispositions",again["versions"][0])
        self.transition(c,"approve",again,confirmed=True,note="Old review",status=409)
        request=self.act("request_changes",again,aiFindingIds="ai-1",note="Clarify terms.")
        self.assertEqual(request["versions"][0]["aiDispositions"]["ai-1"]["outcome"],"requested")

    def test_analytics_across_pages_and_revision_rate(self):
        for i in range(26):
            self.submit(title=str(i))
        item=self.act("claim",self.submit(copy=DRAFT["copy"]))
        returned=self.act("request_changes",item,note="Remove payment.")
        self.now+=timedelta(hours=3)
        revised=self.act("revise",returned,copy=CORRECTED,evidence="PL-104",note="Removed.")
        self.act("approve",self.act("claim",revised),confirmed=True,note="Checked")
        report=self.send(self.compliance,query="list=analytics&page=1")["analytics"]
        self.assertEqual(report["channels"]["Affiliate"],27)
        self.assertEqual(report["rules"]["payment"],1)
        self.assertEqual(report["current"],dict(completed=1,approved=1,median=3,first=0,revisions=1))

    def test_reapproval_requires_new_placement_check(self):
        active=self.act("claim",self.submit())
        approved=self.act("approve",active,confirmed=True,note="Evidence OK")
        observed=self.act("observe_placement",approved,copy=CORRECTED,url=DRAFT["url"])
        reopened=self.act("reopen",observed,note="New review cycle")
        final=self.act("approve",reopened,confirmed=True,note="Renewed terms")
        self.assertEqual(len(final["pastDecisions"][0]["placement"]["observations"]),1)
        self.assertNotIn("placement",final)
        self.assertFalse(self.send(self.compliance,query="list=placements")["submissions"][0].get("placement"))

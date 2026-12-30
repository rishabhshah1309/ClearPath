import base64
import json
import unittest
from uuid import uuid4

import test_p0
from test_workflow import DRAFT, CORRECTED
from clearpath.modules import preflight

RULE = dict(title="Approval promise", products=["Personal loan"], channel="Affiliate", partner="RateBridge",
            condition="contains", severity="High", enabled=True, guidance="Remove any approval promise.",
            phrases=["instant approval", "approved instantly"])
SAMPLE = dict(product="Personal loan", channel="Affiliate", partner="RateBridge",
              copy="Apply for INSTANT   approval. We may earn a commission.")


class RuleManager(unittest.TestCase):
    setUp = test_p0.Onboarding.setUp
    send = test_p0.Onboarding.send
    member = test_p0.Onboarding.member
    transition = test_p0.Onboarding.transition
    item = staticmethod(test_p0.Onboarding.item)

    def library(self, key=None):
        return self.send(key or self.compliance, query="list=rules")["ruleLibrary"]

    def update(self, action, key=None, status=200, **fields):
        data = dict(action=action, ruleRevision=self.library()["revision"], ruleId=key)
        return self.send(self.compliance, {**data, **fields}, status=status)

    def publish(self, rule=RULE, key=None, sample=SAMPLE):
        result=self.update("test_rule",key,rule=rule,sample=sample)
        self.update("publish_rule",result["ruleId"],reason="Policy update")
        return result["ruleId"]

    def test_test_required_retest_on_edit_discard_and_conflicts(self):
        key=self.update("save_rule",rule=RULE)["ruleId"]
        self.update("publish_rule",key,409,reason="Untested")
        self.update("test_rule",key,rule=RULE,sample=dict(SAMPLE,partner="Another partner"))
        self.update("publish_rule",key,409,reason="Wrong scope")
        tested=self.update("test_rule",key,rule=RULE,sample=SAMPLE)
        self.assertEqual(tested["rulePreview"]["hit"]["excerpt"], "INSTANT   approval")
        self.assertNotIn(SAMPLE["copy"],json.dumps(self.library()))
        self.assertFalse(self.send(self.marketing,dict(DRAFT,**SAMPLE,action="preflight",rulesOnly=True))["findings"])
        self.update("publish_rule",key,422,reason=" ")
        self.update("save_rule",key,rule=dict(RULE,severity="Review"))
        self.update("publish_rule",key,409,reason="Stale",ruleRevision=tested["ruleLibrary"]["revision"])
        self.update("publish_rule",key,409,reason="Changed after test")
        self.update("discard_rule",key)
        self.assertEqual(len(self.library()["entries"]),4)

    def test_publication_affects_new_versions_and_approval_but_preserves_previous_snapshots(self):
        m,c=self.marketing,self.compliance
        source=dict(DRAFT,**SAMPLE)
        item=self.item(self.send(m,source))
        original=item["versions"][0]
        preview=self.send(m,dict(source,action="preflight"))
        key=self.publish(sample={"id":item["id"]})
        self.assertEqual(self.library()["history"][0]["test"]["source"], "CP-101 · v1")
        self.assertEqual(self.item(self.send(c,query="review="+item["id"])),item)
        self.send(m,dict(source,preflightId=preview["preflightId"]),status=409)
        self.send(m,dict(source,policyVersion=preview["policyVersion"]),status=409)
        self.assertEqual(self.send(m)["total"],1)
        current=self.item(self.transition(c,"claim",item))
        returned=self.item(self.transition(c,"request_changes",current,note="Add terms."))
        revised=self.item(self.transition(m,"revise",returned,copy=SAMPLE["copy"]+" Terms apply.",
                                          evidence="Reference",note="Added terms."))
        self.assertEqual(original,revised["versions"][0])
        self.assertEqual(revised["versions"][1]["findings"][0]["id"],key)
        self.assertNotEqual(original["policyVersion"], revised["versions"][1]["policyVersion"])
        claimed=self.item(self.transition(c,"claim",revised))
        self.transition(c,"approve",claimed,status=409,confirmed=True,note="Premature")
        self.publish(dict(RULE,enabled=False),key)
        self.transition(c,"approve",claimed,status=409,confirmed=True,note="Old rule still applies")
        self.assertFalse(self.item(self.send(m,source))["versions"][0]["findings"])
        self.assertEqual(self.library()["history"][0]["previous"]["title"], RULE["title"])
        self.assertEqual(self.library()["history"][0]["actor"], "Riley")

    def test_modify_builtin_and_reactivate_with_original_settings(self):
        current=preflight.DEFAULTS["payment"]
        result=self.update("test_rule","payment",sample=DRAFT,rule=dict(current,enabled=False))
        self.assertEqual(result["rulePreview"]["previous"]["excerpt"],"$199/month")
        self.assertIsNone(result["rulePreview"]["hit"])
        self.update("publish_rule","payment",reason="Testing a deactivation")
        self.assertFalse(self.item(self.send(self.marketing,DRAFT))["versions"][0]["findings"])
        self.publish(current,"payment",DRAFT)
        self.assertEqual(self.item(self.send(self.marketing,DRAFT))["versions"][0]["findings"][0]["id"],"payment")
        self.assertEqual(len(self.library()["history"]),2)

    def test_permissions_scope_cross_workspace_and_test_sample_access(self):
        reviewer=self.member()["token"]
        for token in (reviewer,self.marketing):
            self.send(token,query="list=rules",status=403)
            self.send(token,dict(action="test_rule",ruleRevision=0,rule=RULE,sample=SAMPLE),status=403)
            self.assertNotIn("ruleLibrary",self.send(token))
        editor=self.member(name="Editor",permissions=["rules"])["token"]
        self.assertEqual(self.library(editor)["entries"],[])
        for rule in [dict(RULE,products=["Mortgage"]),preflight.DEFAULTS["card"]]:
            self.send(editor,dict(action="save_rule",ruleRevision=0,rule=rule),status=403)
        self.send(editor,dict(action="save_rule",ruleId="payment",ruleRevision=0,rule=RULE),status=403)
        other=self.item(self.send(self.marketing,dict(DRAFT,product="Credit card")))
        self.send(editor,dict(action="test_rule",ruleRevision=0,rule=RULE,sample={"id":other["id"]}),status=404)
        new=self.send(editor,dict(action="test_rule",ruleRevision=0,rule=RULE,sample=SAMPLE))
        self.send(editor,dict(action="publish_rule",ruleId=new["ruleId"],ruleRevision=1,reason="New"),status=200)
        demo=self.send(None,dict(action="create",sample=True),status=201)
        self.assertEqual(self.library(demo["compliance"])["revision"],0)
        self.assertEqual(self.library()["revision"],2)
        self.update("test_rule",status=404,rule=RULE,sample={"id":self.send(demo["marketing"])["demoId"]})

    def test_input_validation_missing_disclosures_and_escaped_patterns(self):
        for override in [dict(phrases=[]),dict(enabled="yes"),dict(products=[]),dict(severity="Critical"),
                         dict(phrases=["a"]*13),dict(channel="Web"),dict(source="javascript:alert(1)"),
                         dict(condition="eval"),dict(phrases=[" "]),dict(guidance="")]:
            self.update("save_rule",status=422,rule={**RULE,**override})
        key=self.publish(dict(RULE,condition="missing",phrases=["Terms apply","[disclaimer].*"]))
        for changes,expected in [({},True),({"partner":"ratebridge"},True),({"partner":"Third party"},False),
                                 ({"product":"Credit card"},False),({"copy":"terms APPLY."},False),
                                 ({"copy":"[disclaimer].*"},False),({"copy":"disclaimer"},True)]:
            draft=dict(DRAFT,**SAMPLE,action="preflight",rulesOnly=True)
            response=self.send(self.marketing,{**draft,**changes})
            self.assertEqual(any(f["id"]==key for f in response["findings"]),expected)

    def test_import_preview_and_idempotent_publication(self):
        raw="Creative title,Product,Channel,Launch,Copy,Terms,Partner,URL\nDemo,Personal loan,Affiliate,2027-01-15,Instant approval. We may earn a commission.,Brief,RateBridge,https://example.org/"
        cmd=dict(action="preview_import",filename="tracker.csv",data=base64.b64encode(raw.encode()).decode())
        prior=self.send(self.marketing,cmd)
        result=self.update("test_rule",rule=RULE,sample=SAMPLE)
        key=result["ruleId"]
        pub=dict(action="publish_rule",ruleRevision=1,ruleId=key,reason="Test",requestId=str(uuid4()))
        for _ in range(2):
            self.assertEqual(len(self.send(self.compliance,pub)["ruleLibrary"]["history"]),1)
        preview=self.send(self.marketing,cmd)
        self.assertEqual(preview["rows"][0]["findings"],1)
        commit=dict(cmd,action="import_reviews",rows=[2],policyVersion=prior["policyVersion"])
        self.send(self.marketing,commit,status=409)
        saved=self.send(self.marketing,dict(commit,policyVersion=preview["policyVersion"]))
        self.assertEqual(saved["submissions"][0]["versions"][0]["findings"][0]["id"],key)
        self.assertEqual(self.send(self.compliance,query="list=analytics")["analytics"]["ruleNames"][key], RULE["title"])

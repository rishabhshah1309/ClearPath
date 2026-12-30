# ClearPath Review

ClearPath Review is a shared marketing compliance workspace for a fictional consumer lender. Both modes use separate Marketing and Compliance links to work on the same versioned submission.

| Entry point | Use it for | Storage |
|---|---|---|
| [Interactive walkthrough](https://clearpath-review-rose.vercel.app/demo?walkthrough=1) | Follow one new campaign through both roles, including a hold and correction | Separate seven-day practice workspace |
| [Guided demo](https://clearpath-review-rose.vercel.app/demo) | Sample cases and blank practice workspaces | Private, expires after seven days |
| [Live workspace](https://clearpath-review-rose.vercel.app/live) | Marketing submissions, creative files, approvals, and placement history | Private, no demo expiration |

Name the workspace and its two leads, then save their private access links separately. Marketing can submit PDF, PNG, or JPEG creative files up to 2 MB with the exact copy and supporting evidence. Each version retains its linked file. From the submitted record, choose **Open in Compliance** to open the same submission with Compliance access. **Copy review link** shares the record address without the role credential. A recipient without that role's access will be prompted for their access link.

**Two-tab demo.** On the [demo setup page](https://clearpath-review-rose.vercel.app/demo), select **Start guided demo**, open the two role links, and choose **Open guided case** in Compliance. The three sample cases cover an affiliate loan landing page, a credit card email, and a mortgage guide. Try the payment finding in the loan case. Keep the existing Marketing and Compliance tabs open to see each handoff.

## Fast evaluator path

From the [home page](https://clearpath-review-rose.vercel.app/), **Explore review queue** opens a fresh Compliance demo. Select a workload count to filter the queue. **Next review** opens the highest-priority eligible case across pages without claiming it. **Open guided case** starts the sample affiliate review.

Request a change, switch to Marketing and send the sample revision. Compare highlighted copy, evidence and artwork side by side. Use **Open in Compliance** to return to the revised record. After approval, **Print summary** opens a printable decision history. **Download record** exports the structured JSON. Follow placement handoffs directly to the correction and verification forms. Holds are internal records and require separate coordination with the affiliate.

## Rule management

[Try rule management](https://clearpath-review-rose.vercel.app/?demo=rules) opens a separate demo when you click **Try rule management**. From the standard home page, select **Explore review queue → Rule management**. The Compliance lead has access by default. Under **Team & access**, grant **Manage and publish rules** to designated Compliance reviewers. They must have access to every product in a rule.

1. Choose **Edit rule** or **Create rule**. In a demo, **Use example rule** fills in a check for instant approval claims and a matching test case.
2. Set the product, channel, optional affiliate, priority, reviewer guidance and optional policy reference. A phrase check flags any listed phrase. A missing disclosure check flags copy when none of the listed phrases appear. Matching ignores case and extra spaces. The four existing checks can use additional phrases or a replacement condition.
3. **Test rule** compares the draft with the active rule on pasted copy or the latest version of a recent saved submission. The test saves the draft and a result summary without retaining pasted copy or modifying the submission. Check both matching and non-matching examples. The server requires an in-scope test of the exact draft and a publication reason.
4. **Publish rule** activates it in this workspace. To disable a rule, clear **Enabled when published**, test and publish the deactivation. **History** shows the previous and published definitions, test, reason, author and date. To roll back an edit, restore the previous definition as a draft, retest and publish.
5. New preflights, imports, submissions and revisions use the published rules. Earlier versions keep their findings, dispositions and policy identifiers. If a rule changes after preview, refresh the preview before submitting.

The editor supports up to 40 rules per workspace and 12 literal phrases per rule. It checks creative text. AI review of files and suggestions runs separately. Editing a check does not change the model instructions, approval permissions or review deadline logic.

## Interactive walkthrough and on-device help

Choose **Start walkthrough → Use sample creative**. Run preflight, submit and use **Open in Compliance** in the same tab. Try asking **Why is approval blocked?** in **Help**. Use **Show me** to locate the finding. Request a change, revise in Marketing and approve the corrected version in Compliance. Open the placement record, simulate a discrepancy and follow the hold through independent verification and release. Return to the submission for **Download record**.

**Help & AI** opens on any page. The walkthrough highlights real controls. **Next step** previews guidance without acting. Progress follows the saved review state and visible form. Closing the panel pauses guidance. The tab keeps the open or paused preference for each workspace. Questions clear on closing or moving to another review context.

### Ask AI about a creative

1. Open **New submission → Use sample creative → AI review** in a demo workspace. Choose **Review creative** to inspect the draft. Questions and suggestions do not submit anything.
2. After submission, open the same record in Compliance. Choose **AI review** and optionally select **Include proof** for the saved version’s PDF, PNG or JPEG. Ask “Does the proof match the payment claim? What should I ask Marketing to change?”
3. Check the cited wording, supporting terms and reference links. **Copy suggestion** copies a draft for a person to edit. Use the existing request, revision and approval controls to record the decision. The model has no tools, write access or approval authority.

**Try the integrated review.** Start a walkthrough and choose **Use PDF example → Run preflight**. The text omits an unsupported approval guarantee in the PDF. Preflight runs rule checks and AI on the draft, including its file. Review the result and submit. **Open in Compliance → Start review**. Verify the PDF and choose **Request revision** on an AI suggestion, or request all suggested fixes. Edit the instructions, then **Send to marketing**. **Open in Marketing → Revise submission → Use corrected proof → Resubmit version 2**. Check the new preflight and the original request in Compare versions.

- Marketing can run preflight explicitly. Submitting or resubmitting in the UI runs it automatically if the current draft was not checked. An unchanged preview is reused. Updating the copy, evidence or attachment invalidates the previous check. Retaining an earlier file checks it with the revised text.
- **Use rule checks only** keeps the draft and file out of OpenAI for preflight. AI outages and budget limits show an incomplete status and leave manual review available. Bulk imports, legacy records and direct API submissions without a preflight receipt do not trigger paid review.
- AI suggestions are advisory. Rule checks still require resolution. Only the assigned Compliance reviewer can send revision requests while in review. The reviewer can also select findings returned in a new **AI review** chat during that review. A request records the original version, selected findings, source quotes, reviewer and edited note. A proof excerpt stays distinct from a verified copy excerpt.
- The API stages structured results privately for up to 24 hours of reuse. A receipt is scoped to the member, workspace, content, proof, product, channel and version. The saved version keeps its preflight result. A chat finding is added to feedback only if the reviewer sends it. The audit export retains these records.

**Help** for navigation still uses the [local classifier](src/modules/guide/agent.js). The [creative assistant](src/modules/ai-review/CreativeReview.jsx) sends requests to the [Python service](clearpath/modules/ai_review.py) only on explicit action. Configure the server-only secret `OPENAI_API_KEY` in Vercel and deploy. Without it, creative analysis reports unavailability and the existing preflight and workflow controls remain available.

The server authenticates the workspace and enforces product scope. Saved reviews use the latest version, with a revision check. Draft chat sends text only. Marketing preflight includes the selected or retained file by default. The OpenAI Responses API receives the question, one bounded previous exchange, product, channel, status, version, copy, offer evidence and open check titles. For a separate chat on a saved version, select **Include proof** to send its file. Use only authorized, redacted inputs. ClearPath requests `store: false` and keeps free-form conversations out of the review history. [OpenAI provider retention policies](https://developers.openai.com/api/docs/guides/your-data) still apply.

The model is GPT-5.4 mini. Structured results are validated, quoted copy is checked against the original and reference URLs come from a fixed server list. Suggested rewrites are checked again with preflight. A missing standalone commission disclosure in a recognized form is restored from the source. Other changes to recognized affiliate disclosures disable the copy button for that suggestion. This check only covers phrases recognized by the sample rules. Proof transcriptions, interpretations and edits can be wrong. Compare them against the original before use. No model output is executed. Suggestions do not replace human review.

A private daily usage counter shared across demo and live deployments limits each workspace to 4 requests per minute and 16 per UTC day, with 100 per UTC day across the site. Attempts count even on provider errors. PDF input is checked against a 12,000-token request limit. Generated output is capped at 1,450 tokens plus 125 per prior concern for revision comparisons, up to 2,950 tokens. These limits constrain usage and do not guarantee a dollar ceiling. Run `npm test` to test access control, request and output validation, budgets and failures without API charges.

The walkthrough uses the [Scribe Guide Me](https://support.scribehow.com/articles/2872363521-how-to-launch-guide-me-for-interactive-walkthroughs) and [Sidekick](https://support.scribehow.com/articles/8006769210-using-scribe-sidekick) interaction patterns. [OpenScribe](https://github.com/sammargolis/OpenScribe) is a medical transcription project. ClearPath uses its own guidance logic and interface, with no recording or transcription dependency.

## Review a revision before approval

After resubmitting the PDF example, open **Compare versions** or **Submission → Open in Compliance → Start review**. Select a count in **Revision comparison** to filter the evidence. Review the original quote, the edited change request, and what changed. Use **Request follow-up** to draft a further revision for Marketing. The assigned reviewer edits and sends it.

- **Outstanding** includes recurring rule checks and AI findings that persist or were only partly fixed.
- **New issues** are current rule or AI findings without an earlier match. This is relative to the findings available on the earlier version.
- **Needs verification** covers missing or conflicting assessments, missing proof and uncertain corrections. Check the actual files.
- **Resolved** indicates that the model found evidence for a correction. Compliance still checks the originals, addresses open rules and records the approval rationale.

The same revision preflight request compares up to 12 prior concerns with the revised copy, evidence and selected proof. It includes prior quotes, guidance and applicable reviewer notes, including unresolved concerns from older rounds. Extra concerns remain for manual review. The comparison is saved with the submitted version and included in the record export. When a saved comparison is unavailable or you select a different pair, Compliance can use **Compare with AI** for a session-only check. This sends the selected later version and its proof with earlier concerns to OpenAI and uses one review from the budget. Existing decisions and versions stay unchanged.

## Review operations

Open the guided demo as Compliance to see one active overdue example, one new submission and one approved record. The walkthrough starts with an empty practice workspace. Both modes calculate metrics from actual workspace events.

- **Analytics** compares 7, 30 or 90 Pacific calendar days to the immediately preceding interval, across all accessible products and pages. Closed reviews count approval and rejection events. First-pass rate counts approvals on version one. Reopened decisions remain in history. Older live summaries without event data are flagged and gain details when updated.
- **Notifications** shows assignments, revision handoffs, reminders, decisions and placement updates. Overdue reviews escalate in-app to reviewers and leads and clear when the target or state changes. Alerts and expiration are evaluated on workspace access and polling. No email or external delivery is configured. Each member has separate read state. The inbox shows up to 100 updates at once, prioritizing unread alerts, from 600 recent workspace events plus active exceptions.
- **Bulk actions** require assignment rights. Select up to 25 active rows on one page, then choose a reviewer, set urgent or normal priority, or remind next owners in-app. Changed or ineligible selections abort the batch. Urgent reviews sort ahead of other active reviews without changing the deadline.
- **Review finding** on a saved AI suggestion records a version-specific rationale. Accept means a fix is needed. Verify with evidence or dismiss with a reason to clear the finding. Request revision sends the selected fixes to Marketing. Chat answers and comparison explanations remain advisory.
- **Decisions** allow a contributor to withdraw an active submission and an assigned approver to reject or reopen. Approval can include a last valid day covering launch. After that Pacific day, distribution must pause. Existing affiliate cases must be completed before reopening. Closing a hold does not renew approval. Reopening archives decisions and resets finding dispositions. The decision record includes a JSON export.

## Onboard a team

1. Open **Compliance → Team & access**. Add a member, choose their products and permissions, then copy the private link for that person. The lead can edit permissions, revoke access and replace links. A role change issues a new credential. The activity feed records member actions. Team managers can delegate privileges and replace credentials, so reserve management for trusted leads.
2. In **Marketing → Import reviews**, use **Try sample workbook** in the demo or download the empty Excel template. Upload UTF-8 CSV or Excel XLSX up to 2 MB and 250 rows. Select a sheet and header, match fields and review individual errors. Use ISO dates or US month/day/year. Formulas are ignored. Select valid rows to submit as a batch. Reimporting a legacy ID or matching creative skips it. An earlier decision stays in the source panel. Only a new review can approve publication.
3. Filter the product-scoped queue by reviewer, status or a legacy ID. Automatic assignment considers product eligibility, availability and the smallest open workload. Reviewers keep their assignments across revisions. Leads can reassign from a submission. Unassigned work can be claimed. A creator or contributor cannot review their own work, including after a role change. Revoking access or removing a product clears affected assignments.
4. Confirm that opening the same submission as another reviewer leaves decisions disabled. Reviewers need explicit approval and hold release privileges for those actions. Marketing can submit corrections. All permissions and product restrictions are enforced by the API, including proof downloads.

## Walk through all seven modules

| Module | Try it in the app | What to observe |
|---|---|---|
| 1. Structured intake | Choose **Create blank demo**, open both links, then in Marketing choose **New submission → Use sample creative**. | Intake collects exact copy, product, channel, launch, offer evidence, and any affiliate details. An optional PDF, PNG, or JPEG proof stays with its submitted version. |
| 2. Queue and routing | Submit the draft, open it from the Compliance queue, and select **Start review**. | The queue shows next owner, open findings, review target, and launch date. Active reviews sort by target date, with high-priority items first on ties. |
| 3. Compliance preflight | Before submission, select **Run preflight**. | Rule findings and AI suggestions are separated. The submitted version preserves its findings and attachment scope. |
| 4. Feedback and remediation | In Compliance, select **Request change** on the finding and ask Marketing to remove or substantiate the payment claim. | The request preserves the finding, source version and excerpt. For items that do not need edits, a reviewer can address the finding with an evidence-backed disposition. |
| 5. Version comparison | In Marketing, use the sample revision and send version two for review. In Compliance, select **Compare versions**. | The reviewer sees additions, removals, any evidence changes, and the earlier feedback. The version selectors allow older comparisons. |
| 6. Decision and audit record | Start review on version two, open **Approve**, and add the rationale and confirmation. | Approval requires a disposition for every rule and saved AI finding on the current version. Both roles see the version-two decision. The record download includes saved copy, evidence notes, proof metadata, dispositions, feedback, decisions, and activity. |
| 7. Affiliate verification and remediation | Open **Open placement record**, use sample live copy, and record the check. Apply a hold and pass the case between Marketing and Compliance. | Marketing submits a correction. Compliance verifies the published copy and explicitly releases the hold. The original creative approval stays in the record. |

## Demo the placement hold

1. After approving the guided case's revision, open its placement record as Compliance. Choose **Use sample live copy** and **Record placement check** to open a case against the approved version.
2. Enter a reason and choose **Place on hold**. Marketing sees the hold in **Affiliate placements** and on the approved submission.
3. In Marketing, open the placement record. Choose **Use sample correction** to attach corrected copy and a sample screenshot, then **Send correction for verification**.
4. In Compliance, open the correction, select **Use matching sample copy**, and record a verification rationale. **Verify correction** compares both Marketing's correction and the independently observed URL and copy to the approval. A discrepancy returns the case to Marketing while retaining the hold.
5. Enter a release rationale and choose **Release placement hold**. The closed case retains the original discrepancy, approved version, correction, verification, and release in the record.

A hold appears in ClearPath’s queue and placement record. Marketing coordinates the pause and relaunch directly with the affiliate.

Use **Refresh** in the other tab to check immediately. The compliance queue shows elapsed turnaround, time with compliance, and time awaiting revisions from recorded events. Guided-workspace data is synthetic. The review target is one weekday for high-priority findings and two weekdays otherwise, capped at launch date. Review targets use Pacific time and skip weekends.

## Source layout

Each workflow module has a React folder and a Python file. The React components render the forms, queues, and records. Python validates inputs and enforces role, version, approval, and placement transitions.

| Module | React | Python |
|---|---|---|
| Imports | [imports/](src/modules/imports/) | [imports.py](clearpath/modules/imports.py) |
| Team access | [team/](src/modules/team/) | [team.py](clearpath/modules/team.py) |
| Reviewer assignment | [assignment/](src/modules/assignment/) | [assignment.py](clearpath/modules/assignment.py) |
| Intake | [intake/](src/modules/intake/) | [intake.py](clearpath/modules/intake.py) |
| Queue and routing | [queue/](src/modules/queue/) | [queue.py](clearpath/modules/queue.py) |
| Revision comparison | [revision-comparison/](src/modules/revision-comparison/) | [revision_comparison.py](clearpath/modules/revision_comparison.py) |
| Analytics | [analytics/](src/modules/analytics/) | [analytics.py](clearpath/modules/analytics.py) |
| Notifications | [notifications/](src/modules/notifications/) | [notifications.py](clearpath/modules/notifications.py) |
| Bulk routing | [bulk/](src/modules/bulk/) | [bulk.py](clearpath/modules/bulk.py) |
| Lifecycle | [lifecycle/](src/modules/lifecycle/) | [lifecycle.py](clearpath/modules/lifecycle.py) |
| AI dispositions | [ai-dispositions/](src/modules/ai-dispositions/) | [ai_dispositions.py](clearpath/modules/ai_dispositions.py) |
| Preflight | [preflight/](src/modules/preflight/) | [preflight.py](clearpath/modules/preflight.py) |
| Review feedback | [feedback/](src/modules/feedback/) | [feedback.py](clearpath/modules/feedback.py) |
| Revisions and version comparison | [versions/](src/modules/versions/) | [versions.py](clearpath/modules/versions.py) |
| Approval and audit | [approval/](src/modules/approval/) | [approval.py](clearpath/modules/approval.py) |
| Affiliate checks, holds, and remediation | [affiliate/](src/modules/affiliate/) | [affiliate.py](clearpath/modules/affiliate.py) |

[App.jsx](src/App.jsx) manages role sessions and navigation. [workspace.py](api/workspace.py) exposes the API through [service.py](clearpath/service.py). [workflow.py](clearpath/workflow.py) dispatches commands, and [storage.py](clearpath/storage.py) handles persistence.

The workspace design takes its layout cues from [Hallmark’s Dusk theme](https://www.usehallmark.com/themes/dusk/).

## Build and run

Use Node.js 22 for the React build and Python 3.12 or later for the API. From this directory:

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install openpyxl==3.1.5 defusedxml==0.7.1
npm ci
npm test
npm run dev
```

Open [localhost:4173](http://localhost:4173). The local Python server stores demo workspaces in memory. Vercel builds this directory as the project root, serves the React build in `dist/`, and runs the Python function at `/api/workspace`. The hosted app uses the private store connected through `BLOB_READ_WRITE_TOKEN`. Live records and retained creative files use the `live/` namespace. Live uploads that have not been attached expire after one day.

- Each access link grants the current permissions of a named member. Demo access expires after seven days. Live workspace access uses a bearer link valid until replaced or revoked. There is no identity provider, email verification or MFA. The creator sees both initial links, so use synthetic data for evaluation. The secret moves from the URL fragment into the tab’s session storage. Only its digest is stored on the server.
- Version snapshots and the approval are retained as separate records within a submission. Conditional storage writes reject stale concurrent changes. Each mutation carries a request ID for retries.
- Creative proofs are limited to 2 MB and stored privately. Reviewers can view image proofs and download the proof for each version. PDF proofs are downloadable. Marketing supplies exact copy for the automated checks.
- Preflight is a targeted set of heuristics. Affiliate verification compares reviewer-entered copy and URL against the approved snapshot. New decisions include the member name and ID. Existing shared links become the corresponding lead accounts on migration. Replace shared credentials before using named assignments.
- Marketing submits corrections and proof. Compliance alone can place, verify, and release holds. A new discrepancy recorded after verification invalidates that verification before release.

## Storage and boundaries

Live workspaces keep a private, versioned directory of queue summaries, membership, proof references and retry keys. Full reviews are immutable snapshot objects, grouped in batches of up to 50 on import. Opening a record fetches its batch. A single edit writes one new review snapshot and conditionally swaps the directory using its ETag. A rejected write cannot publish a partial import. Old inline workspaces migrate on their next successful write. The queue returns 25 records per page. The live directory compresses queue and history data starting at 25 records. Unchanged polls skip decompression and detail reads. Live records no longer have the demo caps of 16 submissions, eight versions, 16 checks and eight corrections.

This is a bounded-workload design. The directory is still read for authorization and filtering, and writes within one workspace contend on its ETag. Superseded snapshots and abandoned writes need a retention and garbage collection policy. For sustained concurrent enterprise loads, move the directory and event history to indexed transactional storage. Keep private file storage separate. The import stores mapped fields, file checksum, sheet and row, without retaining the workbook. Review the 2 MB proof limit, auth, logs, retention and recovery before processing real customer data.

## PromptArmor and the assignment

PromptArmor’s public product focuses on AI risk intelligence. Its security and vendor-risk users evaluate AI capabilities, data handling, model provenance, and permissions, then track changes over time. PromptArmor describes pushing that intelligence into existing tools. Its transparency product also packages evidence for customers reviewing an AI system.

The product pattern that translates to ClearPath is to gather evidence up front, surface the risk signal in context, preserve the decision, and check the asset after it goes live. The reviewed asset and decision criteria differ. ClearPath reviews consumer-finance creative against advertising policy and offer evidence. A security team could use PromptArmor to assess an AI provider or connector if ClearPath adopted one for review. ClearPath combines deterministic checks, optional AI advice and a human decision.

- [PromptArmor AI risk intelligence](https://www.promptarmor.com/)
- [PromptArmor AI transparency](https://www.promptarmor.com/transparency)
- [Regulation Z advertising terms](https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d))
- [FTC endorsement guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking)

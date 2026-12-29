# ClearPath Review

ClearPath Review is a shared marketing compliance workspace for a fictional consumer lender. Both modes use separate Marketing and Compliance links to work on the same versioned submission.

| Entry point | Use it for | Storage |
|---|---|---|
| [Guided demo](https://clearpath-review-rose.vercel.app/demo) | Sample cases and blank practice workspaces | Private, expires after seven days |
| [Live workspace](https://clearpath-review-rose.vercel.app/live) | Marketing submissions, creative files, approvals, and placement history | Private, no demo expiration |

Create a named live workspace and save the two role access links. Marketing can submit PDF, PNG, or JPEG creative files up to 2 MB with the exact copy and supporting evidence. Each version retains its linked file. From the submitted record, choose **Open in Compliance** to open the same submission with Compliance access. **Copy review link** shares the record address without the role credential. A recipient without that role's access will be prompted for their access link.

**Quick evaluator path.** Select **Start guided demo**, open the two role links, and choose **Open guided case** in Compliance. The three sample cases cover an affiliate loan landing page, a credit card email, and a mortgage guide. Try the payment finding in the loan case. Keep the existing Marketing and Compliance tabs open to see each handoff.

## Walk through all seven modules

| Module | Try it in the app | What to observe |
|---|---|---|
| 1. Structured intake | Choose **Create blank demo**, open both links, then in Marketing choose **New submission → Use sample creative**. | Intake collects exact copy, product, channel, launch, offer evidence, and any affiliate details. An optional PDF, PNG, or JPEG proof stays with its submitted version. |
| 2. Queue and routing | Submit the draft, open it from the Compliance queue, and select **Start review**. | The queue shows next owner, open findings, review target, and launch date. Active reviews sort by target date, with high-priority items first on ties. |
| 3. Compliance preflight | Before submission, select **Run preflight**. | The sample payment claim is highlighted with a reason and a source reference. The submitted version preserves its findings. |
| 4. Feedback and remediation | In Compliance, select **Request change** on the finding and ask Marketing to remove or substantiate the payment claim. | The request preserves the finding, source version and excerpt. For items that do not need edits, a reviewer can address the finding with an evidence-backed disposition. |
| 5. Version comparison | In Marketing, use the sample revision and send version two for review. In Compliance, select **Compare versions**. | The reviewer sees additions, removals, any evidence changes, and the earlier feedback. The version selectors allow older comparisons. |
| 6. Decision and audit record | Start review on version two, open **Approve**, and add the rationale and confirmation. | Approval requires a disposition for every finding on the current version. Both roles see the version-two decision. The record download includes saved copy, evidence notes, proof metadata, dispositions, feedback, decisions, and activity. |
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
| Intake | [intake/](src/modules/intake/) | [intake.py](clearpath/modules/intake.py) |
| Queue and routing | [queue/](src/modules/queue/) | [queue.py](clearpath/modules/queue.py) |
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
npm ci
npm test
npm run dev
```

Open [localhost:4173](http://localhost:4173). The local Python server stores demo workspaces in memory. Vercel builds this directory as the project root, serves the React build in `dist/`, and runs the Python function at `/api/workspace`. The hosted app uses the private store connected through `BLOB_READ_WRITE_TOKEN`. Live records and retained creative files use the `live/` namespace. Live uploads that have not been attached expire after one day.

- Each workspace link grants a single role. Demo access expires after seven days. Live workspace access uses a bearer link that stays valid. The secret moves from the URL fragment into the tab’s session storage. Only its digest is stored on the server.
- Version snapshots and the approval are retained as separate records within a submission. Conditional storage writes reject stale concurrent changes. Each mutation carries a request ID for retries.
- Creative proofs are limited to 2 MB and stored privately. Reviewers can view image proofs and download the proof for each version. PDF proofs are downloadable. Marketing supplies exact copy for the automated checks.
- Preflight is a targeted set of heuristics. Affiliate verification compares reviewer-entered copy and URL against the approved snapshot. Role links provide demo access and decisions are attributed to the role.
- Marketing submits corrections and proof. Compliance alone can place, verify, and release holds. A new discrepancy recorded after verification invalidates that verification before release.

## PromptArmor and the assignment

PromptArmor’s public product focuses on AI risk intelligence. Its security and vendor-risk users evaluate AI capabilities, data handling, model provenance, and permissions, then track changes over time. PromptArmor describes pushing that intelligence into existing tools. Its transparency product also packages evidence for customers reviewing an AI system.

The product pattern that translates to ClearPath is to gather evidence up front, surface the risk signal in context, preserve the decision, and check the asset after it goes live. The reviewed asset and decision criteria differ. ClearPath reviews consumer-finance creative against advertising policy and offer evidence. A security team could use PromptArmor to assess an AI provider or connector if ClearPath adopted one for review. This MVP uses deterministic checks and a human decision.

- [PromptArmor AI risk intelligence](https://www.promptarmor.com/)
- [PromptArmor AI transparency](https://www.promptarmor.com/transparency)
- [Regulation Z advertising terms](https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d))
- [FTC endorsement guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking)

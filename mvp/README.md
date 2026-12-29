# ClearPath Review

ClearPath Review is a shared marketing compliance workspace for a fictional consumer lender. The demo uses separate Marketing and Compliance links to work on the same versioned submission.

[Open the live app](https://clearpath-review-rose.vercel.app)

**Quick evaluator path.** Select **Start guided demo**, open the two role links, and choose **Open guided case** in Compliance. The three sample cases cover an affiliate loan landing page, a credit card email, and a mortgage guide. Try the payment finding in the loan case. Keep the existing Marketing and Compliance tabs open to see each handoff.

## Walk through all seven modules

| Module | Try it in the app | What to observe |
|---|---|---|
| 1. Structured intake | Choose **Create blank workspace**, open both links, then in Marketing choose **New submission → Use sample creative**. | Intake collects exact copy, product, channel, launch, offer evidence, and any affiliate details. An optional PDF, PNG, or JPEG proof stays with its submitted version. |
| 2. Queue and routing | Submit the draft, open it from the Compliance queue, and select **Start review**. | The queue shows next owner, open findings, review target, and launch date. Active reviews sort by target date, with high-priority items first on ties. |
| 3. Compliance preflight | Before submission, select **Run preflight**. | The sample payment claim is highlighted with a reason and a source reference. The submitted version preserves its findings. |
| 4. Feedback and remediation | In Compliance, select **Request change** on the finding and ask Marketing to remove or substantiate the payment claim. | The request preserves the finding, source version and excerpt. For items that do not need edits, a reviewer can address the finding with an evidence-backed disposition. |
| 5. Version comparison | In Marketing, use the sample revision and send version two for review. In Compliance, select **Compare versions**. | The reviewer sees additions, removals, any evidence changes, and the earlier feedback. The version selectors allow older comparisons. |
| 6. Decision and audit record | Start review on version two, open **Approve**, and add the rationale and confirmation. | Approval requires a disposition for every finding on the current version. Both roles see the version-two decision. The record download includes saved copy, evidence notes, proof metadata, dispositions, feedback, decisions, and activity. |
| 7. Affiliate verification | Open **Open placement record**, use sample live copy, and record the check. Then use matching sample copy and check again. | The first check opens a linked Marketing follow-up. A matching recheck resolves it and both observations stay on the approval record. |

Use **Refresh** in the other tab to check immediately. The compliance queue shows elapsed turnaround, time with compliance, and time awaiting revisions from recorded events. Guided-workspace data is synthetic. The review target is one weekday for high-priority findings and two weekdays otherwise, capped at launch date. The demo calendar uses Pacific time and skips weekends.

## Build and run

Node.js 22 is the deployment runtime. From this directory:

```sh
npm test
npm run dev
```

The local server holds demo data in memory. The hosted application uses a private Vercel Blob store. Vercel builds this directory as its project root, serves `public/`, and runs the workspace function in `api/`.

- Each workspace link grants a single role for seven days. The secret moves from the URL fragment into the tab’s session storage. Only its digest is stored on the server.
- Version snapshots and the approval are retained as separate records within a submission. Conditional storage writes reject stale concurrent changes. Each mutation carries a request ID for retries.
- Creative proofs are limited to 2 MB and stored privately. Reviewers can view image proofs and download the proof for each version. PDF proofs are downloadable. Marketing supplies exact copy for the automated checks.
- Preflight is a targeted set of heuristics. Affiliate verification compares reviewer-entered copy and URL against the approved snapshot. Role links provide demo access and decisions are attributed to the role.

## PromptArmor and the assignment

PromptArmor’s public product focuses on AI risk intelligence. Its security and vendor-risk users evaluate AI capabilities, data handling, model provenance, and permissions, then track changes over time. PromptArmor describes pushing that intelligence into existing tools. Its transparency product also packages evidence for customers reviewing an AI system.

The product pattern that translates to ClearPath is to gather evidence up front, surface the risk signal in context, preserve the decision, and check the asset after it goes live. The reviewed asset and decision criteria differ. ClearPath reviews consumer-finance creative against advertising policy and offer evidence. A security team could use PromptArmor to assess an AI provider or connector if ClearPath adopted one for review. This MVP uses deterministic checks and a human decision.

- [PromptArmor AI risk intelligence](https://www.promptarmor.com/)
- [PromptArmor AI transparency](https://www.promptarmor.com/transparency)
- [Regulation Z advertising terms](https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d))
- [FTC endorsement guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking)

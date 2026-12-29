# ClearPath Review

ClearPath Review is a shared marketing compliance workspace for a fictional consumer lender. The demo uses separate Marketing and Compliance links to work on the same versioned submission.

[Open the live app](https://clearpath-review-rose.vercel.app)

## Walk through all seven modules

| Module | Try it in the app | What to observe |
|---|---|---|
| 1. Structured intake | Create a demo workspace, open both session links in separate tabs, then in Marketing choose **New submission → Use sample creative**. | Intake collects the creative, product, channel, target launch, offer evidence, and the affiliate’s name and URL when applicable. |
| 2. Queue and routing | Submit the draft, open it from the Compliance queue, and select **Start review**. | The same record appears in both sessions. Queue status and next owner change as the record moves through review. |
| 3. Compliance preflight | Before submission, select **Run preflight**. | The sample payment claim is highlighted with a reason and a source reference. The submitted version preserves its findings. |
| 4. Feedback and remediation | In Compliance, select **Request changes** and ask Marketing to remove or substantiate the payment claim. | The request preserves the source version and optional excerpt. Marketing sees the request and can revise the creative and evidence. |
| 5. Version comparison | In Marketing, use the sample revision and send version two for review. In Compliance, select **Compare versions**. | The reviewer sees additions, removals, any evidence changes, and the earlier feedback. The version selectors allow older comparisons. |
| 6. Decision and audit record | Start review on version two, open **Approve**, and add the rationale and confirmation. | Both roles see the version-two decision. The record download includes saved versions, findings, feedback, decisions, and activity. |
| 7. Affiliate verification | Open **Open placement record**, use sample live copy, and record the check. Then use matching sample copy and check again. | The first check opens a linked Marketing follow-up. A matching recheck resolves it and both observations stay on the approval record. |

Use **Refresh** in the other tab to check immediately. The compliance queue shows time to approval and time waiting for submitted revisions from actual workspace events.

## Build and run

Node.js 22 is the deployment runtime. From this directory:

```sh
npm test
npm run dev
```

The local server holds demo data in memory. The hosted application uses a private Vercel Blob store. Vercel builds this directory as its project root, serves `public/`, and runs the workspace function in `api/`.

- Each workspace link grants a single role for seven days. The secret moves from the URL fragment into the tab’s session storage. Only its digest is stored on the server.
- Version snapshots and the approval are retained as separate records within a submission. Conditional storage writes reject stale concurrent changes. Each mutation carries a request ID for retries.
- The demo uses fictional text and evidence notes. Preflight is a targeted set of heuristics. Affiliate verification compares reviewer-entered copy and URL against the approved snapshot.

## PromptArmor and the assignment

PromptArmor’s public product focuses on AI risk intelligence. Its security and vendor-risk users evaluate AI capabilities, data handling, model provenance, and permissions, then track changes over time. PromptArmor describes pushing that intelligence into existing tools. Its transparency product also packages evidence for customers reviewing an AI system.

The product pattern that translates to ClearPath is to gather evidence up front, surface the risk signal in context, preserve the decision, and check the asset after it goes live. The reviewed asset and decision criteria differ. ClearPath reviews consumer-finance creative against advertising policy and offer evidence. A security team could use PromptArmor to assess an AI provider or connector if ClearPath adopted one for review. This MVP uses deterministic checks and a human decision.

- [PromptArmor AI risk intelligence](https://www.promptarmor.com/)
- [PromptArmor AI transparency](https://www.promptarmor.com/transparency)
- [Regulation Z advertising terms](https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d))
- [FTC endorsement guidance](https://www.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking)

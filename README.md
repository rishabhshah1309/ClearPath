# ClearPath Review

A shared marketing compliance workspace for a fictional consumer lender. Start the guided demo to see the review queue, or create a blank workspace to try intake from scratch.

- [Live application](https://clearpath-review-rose.vercel.app)
- [Seven-module walkthrough and implementation](mvp/README.md)
- [Original wireframe](https://rishabhshah1309.github.io/ClearPath/)

## Original wireframe design

ClearPath Financial is a fictional consumer lender. This clickable prototype shows how its marketing compliance team could move more creative through review by catching incomplete submissions early and reducing repeat work on revisions.

[Open the live wireframe](https://rishabhshah1309.github.io/ClearPath/) · [Explore the module map](https://rishabhshah1309.github.io/ClearPath/#modules)

## Walkthrough

Open the wireframe and select **Personal loan landing page** in the review queue. The affiliate draft advertises a monthly payment without enough context to verify the offer. Request changes, switch to the submitter, and apply the sample revision. The next review shows the two versions and the earlier request together. After approving the new version, compare the approved copy with a sample live placement.

Use **New submission** to explore intake from scratch or **Module map** to see how the workflow is composed.

## Proposed modules

| # | Building block | Inputs and outputs | Screen |
|---|---|---|---|
| 1 | Intake and evidence | Product, channel, owner, launch date, partner, placement, creative and offer evidence → complete submission and first version | New submission |
| 2 | Queue and ownership | Submitted version, risk signals and due date → next owner, review state and queue position | Review queue |
| 3 | Preflight findings | Version plus product/channel policy → findings with excerpts, reason and source | Draft preflight and review |
| 4 | Feedback and remediation | Finding or quoted copy plus requested fix → open request tracked through resubmission | Review and revise |
| 5 | Version history and comparison | Prior and current version plus feedback → changes to verify | Compare versions |
| 6 | Approval and evidence record | Reviewer, exact version, placement and rationale → approval or rejection record and event history | Decision record |
| 7 | Affiliate placement verification | Observed copy and URL plus the approved version → comparison result and linked follow-up | Affiliate verification |

## Shared data and ownership

- **Submission** holds product, channel, submitter, reviewer, due date, target launch and placement. The marketing owner is accountable for the package, including affiliate content.
- **Asset version** holds the creative and evidence as submitted. Each resubmission creates a snapshot tied to its own preflight results.
- **Finding** records the version, policy reference and excerpt. **Change request** records the requested fix, the source version and the revision submitted in response.
- **Decision** records the approver, rationale, version, placement and timestamp. Later changes return to review and preserve the original decision.
- **Placement observation** records the approved version, observed copy, URL, result and follow-up. In this design, an affiliate manager can submit on a partner’s behalf.
- **Activity events** capture who took each action and when. Queue age and time waiting by owner can be derived from stage changes.

## Implementation order

1. Connect intake, queue, reviewer feedback, revision and approval around the same submission and version records.
2. Add first-pass checks for a few concrete product/channel scenarios. A reviewer evaluates the findings and records the decision.
3. Add affiliate placement comparison and derive operating metrics from the review events.

## Preview scope

The wireframe uses fictional, editable demo data and simulated roles. Preflight illustrates a few heuristic checks, and live placement comparison uses copy entered by the reviewer. The prototype stores its session in the browser.

Serve these files locally with `python3 -m http.server 4173` and open `http://localhost:4173`, or publish the repository root through GitHub Pages. There are no dependencies or build steps.

## Research references

- [Red Oak marketing compliance review](https://www.redoak.com/marketing-compliance)
- [PerformLine pre-publication review](https://performline.com/products/pre-publication/)
- [Warrant marketing compliance workflow](https://www.hellowarrant.com/platform/warrant-os/)
- [Fintel Check affiliate compliance](https://www.fintelconnect.com/products/fintel-check/)
- [Regulation Z, 12 CFR § 1026.24(d)](https://www.ecfr.gov/current/title-12/chapter-X/part-1026/subpart-C/section-1026.24#p-1026.24(d))

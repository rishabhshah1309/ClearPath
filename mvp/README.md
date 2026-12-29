# ClearPath Review

ClearPath Review is the shared-workspace MVP for ClearPath Financial’s marketing compliance team. It uses fictional campaigns and two independent role links for each workspace.

## Try the workflow

1. Create a demo workspace. Open the marketing and compliance links in separate tabs, browser profiles, or devices.
2. In marketing, open **New submission**, choose **Use sample creative**, then submit the affiliate landing page.
3. In compliance, open the same record, start review, and **Request changes**. Ask marketing to remove the advertised payment unless the offer terms support it.
4. In marketing, return to the submission, choose **Revise submission**, and use the sample revision or supply your own. The next version contains new copy and evidence and stays linked to the original feedback.
5. In compliance, compare versions, start review on version two, and approve that version with a rationale. Marketing sees the same approval and activity history.

The queue refreshes while the tab is visible. Use **Refresh** to check immediately. Each link grants its named role access to the private demo workspace for seven days.

## Build and run

Node.js 22 is the deployment runtime. From this directory:

```sh
npm test
npm run dev
```

The local server holds demo data in memory. The hosted application uses a dedicated private Vercel Blob store connected through the project’s server-side environment. Vercel builds this directory as the project root, serves `public/`, and runs the workspace function under `api/`.

## Workflow and data

- The workspace API authorizes each request using its role link. Bearer keys are passed in the URL fragment on initial open, then retained in the tab’s session storage. Only key digests are stored on the server.
- Each submission preserves its submitted versions, copy, evidence, version-specific findings, changes requested, and a versioned approval with its rationale.
- Intake and resubmission are marketing actions. Claiming a review, requesting changes, and approving are compliance actions.
- Blob updates use conditional writes. A review action carries the workflow revision and exact creative version so stale requests fail without overwriting another session’s work. Failed responses can be retried using the same request ID.
- The preflight illustrates a small set of policy signals and leaves the decision to compliance. This MVP accepts text and evidence notes and focuses on the pre-publication review loop.

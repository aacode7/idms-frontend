# IDMS Frontend

The insertion plan enforces a maximum of four heading levels for inserted sections.
Selections that would reach level 5 or deeper show a blocking message and disable
merge creation. Moving the selection higher or excluding deeper children updates
the check immediately. The current plan must also pass compatibility checks;
missing master numbering levels block submission. Editing the plan invalidates
previous findings, including responses that arrive after the edit.

The Next.js workspace includes projects, uploads, legacy analysis/merge/editor workflows and the read-only DOCX extraction inspector. Read [the inspection guide](docs/EXTRACTION_INSPECTION.md), [E9 checkpoint](../idms-backend/IDMS_EXTRACTION_E9_CHECKPOINT.md) and [support matrix](../idms-backend/docs/EXTRACTION_SUPPORT_MATRIX.md). The supported-profile gate passes; broad Word/enterprise fidelity limits remain explicit. Existing editor/merge contracts stay separate.

Run `npm install`, then `npm run dev`, and open http://localhost:3000. The committed `.env` already points the app at the shared IDMS dev backend; sign in with the account your IDMS admin invites you to. The dev server always uses port 3000, because the backend only accepts requests from that address: if the port is busy, stop the other program first. Put passwords and personal overrides only in `.env.local` (git-ignored, never committed); Docker deployments also need `IDMS_LOCAL_DATABASE_URL` there, see `.env.example`.

Checkboxes reflect each section's actual inclusion, including its heading and own
body. Checking a parent includes its children by default; unchecking a section
removes only that section and keeps checked children. The menu can include all
children, keep only the section's own content, or exclude the complete branch.
There is no indeterminate checkbox state. Sections without children have no menu.

Selecting children never restores unchecked ancestors. Disconnected checked
branches become separate insertion-plan entries in source order, with their own
placement/format controls. This preserves the checked child/grandchild hierarchy
without copying an unchecked parent's heading or body. Multiple pending choices
can be placed together. Use Place, or drag a row/title/button onto a master heading
to insert after it; labelled gaps choose explicit before/after placement. Dragging
an unchecked parent with checked children moves those children without including
the parent. The plan and saved merge summaries describe the actual insertion roots.
Both summaries display included parents, children and grandchildren in an expanded
hierarchy with indentation and branch lines. Exclusions remain separate. Saved
hierarchies use metadata from the pinned source version, including after reload.

Open **Inspect extraction** on a DOCX source/master or in version history. The route pins immutable version and extraction IDs. The configured Neon migration and local deployment are now verified: **http://localhost:9000**. Existing versions are not mass-backfilled; request extraction explicitly. The combined web build includes backend/engine source, while Redis/Celery/dispatcher run separately.

`./run.sh extraction` builds matching images, starts Redis, migrates before starting consumers and runs web/worker/dispatcher without ONLYOFFICE. Back up the intended database before migrations. Startup does not reformat source files. No-argument startup also includes ONLYOFFICE for the existing editing workflow.

Validation: `npm run build`, `npx tsc --noEmit`, then `npm run test:extraction` after installing Chromium with `npx playwright install chromium`. The optional live case requires an explicitly authorized runtime fixture; see the guide. E9 completed on the recorded Sol · High task route; no next task is automatically authorized.

### Local backend deployment

The `web` service reads the backend's private local settings and mounts
`../idms-backend/storage/objects` at `/data/objects`. Set
`IDMS_LOCAL_DATABASE_URL` in `.env.local` to the Docker-network PostgreSQL URL;
keep credentials private. Start the backend's `postgres` service and initialize
its schema before starting this stack. Uploads use the existing same-origin API
proxy; filesystem mode returns signed `/api/v1/storage/objects` URLs. Existing
external S3 upload URLs remain supported by the same client.

Editor Save returns to the relevant merge workspace once the version is persisted.
Download clean DOCX in edit mode saves first and downloads the resulting version.
**View** beside each project version and in full version history opens that exact
version read-only using the same content as **Download clean DOCX**, without field
brackets or editing controls. Historical versions remain selectable
and edits append a new version. Incomplete uploads offer retry/delete, retry the
same backend record, and can finalize an already transferred file. Leaving during
an active transfer invokes the browser's unsaved-work confirmation.

Search and replace distinguishes **Entire merged document**, **Editable section
chosen in editor**, and **Only the clicked occurrence**. The first two replace
all editable matches in that area in one saved version; clicking a result selects
the third target for a single replacement. Confirmation shows the number of
occurrences that will change. Protected generated text and identical replacements
are skipped. With no editable section chosen, selecting that target explains how
to choose one and sends no search or replacement request. The action stays below
the independently scrolling results list.

Opening Search and replace checks the current editable content against the
session's initial content, including rich formatting, tables, images and field
values. If unchanged, it keeps the existing editor mounted and skips force-save,
TOC refresh and reload. Initial-merge name/note changes are saved separately.
Actual edits still pass subsection review and save validation. When a saved
version must be reopened, the popup waits for both the document and editor tools.
The popup identifies the searched version and keeps historical searches on that
snapshot. Replacing text creates a new version from that source, using the latest
version token only as a concurrency check. A concurrent save reports that nothing
was replaced and offers to refresh the same version's matches. Successful counts
and saved version numbers appear as soon as the save response arrives. **Done**
closes the confirmation. Replacement does not reload the editor, change the
opened version, or run another search automatically; the original editor stays
mounted. Failures keep their explicit error and same-version recovery action.

Selected-section editing reviews new or changed numbered paragraphs and pasted
headings only on Save or Download. Typing does not trigger subsection suggestions.
The review previews the numbering that will be saved: the first child of 2.2 is
2.2.1 even when the pasted/typed prefix is 2.2.2. Changing heading levels or
unchecking items recalculates subsequent preview numbers. Native chapter/parent
heading styles and their keyboard shortcuts are unavailable inside a selected
section; new headings must be descendants. Deletion and undo clear stale reviews.
The subsection review offers **Apply suggestions
and save**, **Skip suggestions and save**, and **Keep editing**. Applying lets the
user choose heading levels or keep candidates as body text. Skipping explicitly keeps candidates as body text, clearing inherited heading
formatting so declined headings cannot fail subsection hierarchy validation. Saved heading
styles still follow the server's hierarchy validation and numbering rules.

**Save new version & download** closes the download picker before subsection
review so its suggestions remain visible and clickable. Applying or skipping
the suggestions continues the requested save and download. **Keep editing**
cancels that action and returns to the document with its draft intact.
Publication or download failures reopen the download picker with the error;
retrying a download uses the already saved version.

Numbered lines separated with Shift+Enter or pasted line breaks are reviewed even
inside a longer body paragraph, including missed lines in older saved drafts.
Confirming isolates only that line as a heading while retaining surrounding rich
content. Native editor Save and Ctrl/Cmd+S use the same review. Selected-section
drafts are published only by the application save command; native, timer and
disconnect callbacks cannot bypass review. A missing review bridge blocks Save
until the editor tools are ready.

The server derives new decimal subsection numbers from the selected parent,
shifts its existing child numbers, and expands standard whole-document TOC heading
ranges to include the added depth. It preserves custom TOC scopes and chapter
breaks. Ambiguous parents, skipped heading levels, new headings inside tables or
nested controls, or changes to unrelated heading numbers reject publication.
Generated documents refresh their TOC once after the revision-history update.

The gateway batches synchronous heading-navigation refreshes in the pinned
ONLYOFFICE 10.0.0 UI, retaining the original renderer and all outline entries.
The gateway applies the override to 10.0.0 build hashes, and editor startup
refreshes the version advertised by the running API so stale immutable browser
cache entries are replaced. Before upgrading
ONLYOFFICE, check the upstream module and run
`IDMS_ONLYOFFICE_NAVIGATION_SOURCE=/path/to/served-Navigation.js node --test tests/onlyoffice-navigation.cjs`
against the script actually served by the gateway. The tests check complete
navigation, renames/insertion/deletion, and cancellation of stale rendering chunks.
Measurements and end-to-end checks are in the backend's
[`editor-startup-20261214.json`](../idms-backend/docs/performance/editor-startup-20261214.json).

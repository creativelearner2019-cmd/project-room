# Lifecycle and gates

The scd-studio server enforces every gate. This list explains them so you can tell people
what is blocking and who can unblock it.

| Gate | Passes when | Who unblocks |
|---|---|---|
| Approve an item | No open finding affects it; rationale given for reject, conditions, rework, not applicable | Reviewer or approver |
| Confirm interpretation | No open finding affects a fulfillment step | Reviewer |
| Approve plan | Approver role; no open plan-blocking findings; interpretation confirmed | Approver |
| Task Ready | Plan approved; predecessors done; blocker findings closed; input package approved and its inputs unchanged since (the manifest digest still matches) | Reviewer approves the package (again, after a change) |
| Handoff task (`scd-spec-handoff`) succeeds | spec.json passes the generator schema, cross-references, mandatory content, the ontology's blocking rules on approved content, and the incremental-update rules | Fix the model; the task fails with the reasons |
| Use a task output | Output approved by a person; rejected or failed outputs never flow downstream | Reviewer |
| Approve baseline | No open findings; every requirement and design item reviewed; plan approved; all outputs approved; spec.json validation passed; no blocking ontology rule on approved content; no open rework | Approver |
| Release bundle | Approver or release-authority role; baseline approved; validation passed; no open rework. With `policy.separateRelease` on, only a release authority who is not the baseline approver | Approver (release authority when separation of duties is on) |
| Open / close rework | Approver; baseline approved; accept needs every reworked task done | Approver |

## spec.json and the bundle

spec.json is written in the cartridge generator's format, `oracle-communications-studio-model-spec/v2`
(`studioModel` with domains, product specifications, CFS, characteristics, fulfillment patterns and
functions, and the product → CFS and product → pattern mappings). Governance (label, baseline,
traceability, service and resource model, incremental changes) sits under `x-scd`, which the
generator ignores. Every baseline approval keeps an exact copy (`specs/vN.json`); `compare_versions`
compares any two or a version with the draft. The released bundle holds spec.json, the evidence
manifest (with every input-package manifest), `validation-report.json`, the generation summary and,
from the second version, `changes-since-previous.json`.

## Existing workspaces

`import_workspace(path)` reads an existing Design Studio workspace (output root, workspace folder or
one project) and registers it as a source. The project then becomes an incremental update: spec.json
lists new, changed and unchanged entities and the untouched ones, and a new item whose name belongs
to a different kind of existing entity fails validation. Structural problems in the workspace (not
flat, missing root files, builder order, descriptor dependencies, schema bundles) are reported as
warnings.

## Rework after approval

A person opens a rework on the handoff screen. The server copies the approved baseline, reopens the
named tasks and everything downstream, and keeps the approved baseline as it is. Accepting needs the
reworked tasks done and then a new baseline approval; discarding restores the copy exactly.

## People, roles and team sharing

`roles.json` in the room folder holds the approved people, their logins and roles (viewer, reviewer,
approver, release authority, technical lead). Every saved version is recorded in the audit log with a
digest; a file edited outside the app suspends all roles until an approver restores it. Nobody changes
their own roles.

A room inside a git repository is shared with `sync_room` (commit, pull, push). `audit.jsonl` merges as a
union, so nobody's audit entries are lost; a concurrent change to `room.json` or `roles.json` stops the
sync until a person keeps their version or takes the other side. Every commit first checks that the audit
log only grew. Set `SCD_GIT_AUTOCOMMIT=1` to commit after every change and `SCD_GIT_SIGN=1` to sign commits.
The SQLite search index (`.index.sqlite`) is rebuilt from `room.json` and never committed.

## Material change

A new source version, an answer, or a change to an approved item sends an approved plan and
baseline back to re-review. Items that used a superseded source are marked impacted.

## Room states

capturing → needs_review → confirm_interpretation → awaiting_approval → executing →
awaiting_baseline → completed.

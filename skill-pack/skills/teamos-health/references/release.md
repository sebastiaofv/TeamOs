# Release & Milestone Readiness Protocol (Go / Conditional Go / No-Go)

Use `--read-only` on every CLI call. Never grant acceptance, close Sprints, deploy, publish, or notify customers.

1. **Define the release boundary.** Confirm target Project(s), version/scope (specific Milestone or Phase), target launch date and time zone, accountable decision maker, mandatory exit criteria, and evidence cutoff. Scope strictly to the release boundary rather than every open Workitem in the project.
2. **Gather gate evidence (`--read-only`):**
   - `roadmap show`, `report overview`, scoped `workitem list --milestone <ref>` or `--phase <ref>`, `workitem list --unaccepted`, `control list`, and `workitem get` / `control get` on blockers and gates.
   - Trace upstream `blockedBy` dependencies (including `externalRelations`) even when the blocker lives outside the release Milestone/Phase.
   - Use `sprint analytics` for delivery-pace context only. Explicitly report any unreadable projects or missing evidence.
3. **Evaluate every release gate:**
   - Mandatory Workitems completed vs. unfinished or cancelled Tasks.
   - Human **Functional Acceptance** recorded for every required Story and Bug (a linked/merged PR or 100% Task completion proves neither test success nor acceptance).
   - Open critical/high-severity Bugs within or affecting the release.
   - Unresolved dependencies (`blockedBy` / `externalRelations`).
   - Required **Deliverables** linked to the Phase/Milestone (status `accepted`, valid `deliveredDate`/`acceptedDate`, named `validator` — a `delivered` Deliverable holding progress at 99% does not clear the gate).
   - Overdue or unresolved **Decisions** and high-exposure **Risks** without active mitigation.
   - Ask for external operational evidence if required by the team (test sign-off, rollback/recovery plan, support owner, communications plan).
4. **Emit a dated Gate Checklist:**
   - Table with: Gate/Check · **Pass / Fail / Unknown** · Source ID(s) · Impact · Owner · Remedy · Latest safe recheck date.
   - Separate hard launch blockers from explicitly deferrable scope, and offer a reduced-scope release option with its trade-offs when helpful.
5. **Issue one explicit recommendation:**
   - **No-Go**: any mandatory gate failed or remains unverified.
   - **Conditional Go**: only explicitly deferrable items remain, each with a named owner, deadline, and fallback plan.
   - **Go**: verified evidence satisfies every mandatory gate.
   - State confidence level and the immediate next decision required from the accountable human.

---
name: teamos-release
description: Assess readiness for a TeamOS launch, milestone, customer handover or go/no-go decision. Use for “podemos lançar na sexta?”, release checklists, unresolved acceptance and delivery gates. Read-only, no deployment.
---

Read [shared rules](../teamos-board/CLI-REFERENCE.md). Use `--read-only` throughout. Confirm release boundary (project, version, Phase/Milestone, date, time zone), accountable decision maker, mandatory criteria and evidence cutoff. Avoid treating every open item in the project as release scope.

1. Run `roadmap show`, `report overview`, scoped `workitem list --milestone <ref>` or `--phase <ref>`, `workitem list --unaccepted`, `control list` and supporting details. Intersect by ID. Include upstream dependencies outside scope. Use `sprint analytics` for delivery context only. Identify unreadable projects and missing evidence.
2. Check mandatory work, unfinished and cancelled Tasks, acceptance for each required Story/Bug, critical defects, unresolved dependencies, validation dates and validators for Deliverables, overdue Decisions and material risks. Ask for absent test results, recovery plan, support owner and communications if required. A linked PR proves neither test success nor approval. A percentage alone cannot clear a gate.
3. Produce a dated checklist with pass/fail/unknown, source ID, impact, owner, remedy and latest safe recheck. Separate blockers from deferrable scope. Give a smaller release alternative and its trade-offs if helpful.
4. Recommend **No-Go** for a failed or unverified mandatory condition; **Conditional Go** only for explicitly deferrable conditions with owner, deadline and fallback; **Go** only with evidence for all required checks. Give confidence and the next decision. Final authority stays with the person. Do not accept work, close Sprints, deploy, publish or message customers.

Example: all Tasks done but a required Deliverable is merely delivered. Recommend No-Go pending named validation; verify its actual status again before changing the recommendation.

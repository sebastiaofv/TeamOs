# Definition of Ready

Use project conventions first. For each check mark supported, missing, conflicting or inapplicable and cite the source. Never save a readiness label as a workflow state.

1. Who needs what outcome and why? Separate the need from an assumed UI or architecture. State one explicit exclusion.
2. Apply INVEST where useful: can the team deliver this independently, negotiate scope, demonstrate value, estimate it, finish within an iteration and test the outcome? Explain the material failures.
3. Give concrete inputs and observable results for the main path, empty state, permission failure, boundary dates/values, save and reopen, recovery and accessibility where applicable. Example: Given no hours in April, when I open April, then I see an empty month and no March entries. Avoid vague adjectives and implementation-only tests.
4. For Bugs separate observed and expected outcomes, environment/version, frequency, minimal steps, severity, affected users, workaround and regression check. Label unverified reports. Reuse the default fix Task.
5. Check decisions, blockedBy, external dependencies and downstream impact. Compare child coverage with each criterion. Identify missing tests or Tasks and redundant children.
6. Split vertically by actor, business rule, journey, data range or supported environment. Each slice must deliver an independently demonstrable outcome. UI/API/database are usually Tasks. Preserve exclusions, shared requirements and traceability. Keep original IDs unless the user approves changes.
7. Compare complexity, uncertainty and integration risk with similar delivered work. Offer a range with assumptions, or defer. The team owns final points. Avoid counting child Tasks again.

Give one primary outcome and any secondary concerns: Potential duplicate, Blocked by decision, Blocked by dependency, Too large, Needs refinement, Ready. Ready requires evidence for all applicable team gates. Say what would change your assessment.

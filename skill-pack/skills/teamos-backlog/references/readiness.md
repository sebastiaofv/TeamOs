# Definition of Ready Rubric

Apply project conventions from `.agents/teamos-context.md` first. For each check mark **supported**, **missing**, **conflicting**, or **inapplicable** and cite the source. Never store a readiness label as a workflow state.

1. **User outcome & exclusion**: Who needs what outcome and why? Separate the user need from an assumed UI or implementation, and name at least one explicit exclusion.
2. **INVEST check**: Can the team deliver this independently, negotiate scope, demonstrate user value, estimate it, finish within one Sprint, and test it objectively? Call out material failures.
3. **Observable Acceptance Criteria (Stories)**: Specify concrete inputs and observable outcomes for the main flow, empty state, permission/error handling, boundary dates/values, persistence/reload, and accessibility where relevant. Replace vague adjectives ("fast", "intuitive") with testable assertions.
4. **Reproduction details (Bugs)**: Separate observed vs. expected behavior, environment/version, frequency, minimal steps, severity, affected users, workaround, and regression check. Label unverified reports honestly; reuse the Bug's default child fix Task.
5. **Dependencies & Task coverage**: Check pending Decisions, `blockedBy`, external dependencies, and downstream impact. Cross-check existing child Tasks against each criterion to spot gaps or redundant children.
6. **Vertical slicing**: Split oversized Stories vertically by actor, business rule, user journey, data slice, or environment so each slice delivers independently testable value (keep UI/API/DB layers as Tasks inside a slice). Preserve shared exclusions and traceability.
7. **Estimation**: Compare complexity, uncertainty, and integration risk against similar delivered work using the team's scale (Fibonacci and discussing splits above 8 SP are optional practices — never split by threshold alone). Offer a range with assumptions or defer; the team owns final Story Points. Keep child Tasks point-free.

Assign one primary readiness verdict — **Potential duplicate**, **Blocked by decision**, **Blocked by dependency**, **Too large**, **Needs refinement**, or **Ready** — plus what would change that verdict.

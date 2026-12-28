---
name: teamos-board
description: Inspect, capture, search, triage, and update Workitems, relations, blockers, or comments in a local TeamOS project or portfolio. Use for quick captures, ad-hoc board questions, status moves, or triage when no specialized ceremony skill applies.
---

Operational companion for day-to-day Workitem management in local TeamOS projects. For full CLI flags and shared guardrails, read [`CLI-REFERENCE.md`](CLI-REFERENCE.md).

## Workflow

1. **Discover context.** Run `node .agents/skills/teamos-board/scripts/teamos-cli.mjs discover` and, once the target Project is unambiguous, `project summary` to learn its exact workflow states, allowed transitions, members, tags, and open Sprints.
2. **Understand the request and pick the right branch:**
   - **Query / Triage**: Run `workitem list` with focused filters (`--sprint`, `--category`, `--blocked`, `--unaccepted`, `--responsible`, `--search`) or `workitem get <ref> --comments`. Present concise tables with `displayId`, title, status, responsible person, priority, and blockers.
   - **Single explicit capture or edit**: Validate tags/members against `project summary`, keep Workitem titles ≤80 characters, and run `workitem create`, `workitem update`, `workitem move`, `relation add|remove`, or `comment add`. Remember: creating a Bug auto-creates a child Task unless the user opts out (`--no-child-task`).
   - **Multi-item or structural change**: Run `--dry-run` first, show the exact list of changes (plus any `proposals` or `warnings`), wait for user approval, then commit.
   - **Completion of a User Story or Bug**: Verify all child Tasks are terminal. Move the Story/Bug to a Testing state and ask the user whether they grant **Functional Acceptance** under their **Author Identity**. Run `accept` only after explicit confirmation.
3. **Report the outcome.** State the exact `displayId`(s) created or updated, the new revision, any `automationsApplied`, and any `proposals` still waiting for a decision.

## Completion Criteria

- Every target Workitem, member, tag, and transition was verified against the Project's live configuration (zero guessed IDs or invalid states).
- Any returned `proposals` (`On 1 (confirm)`) or `warnings` were surfaced clearly to the user.
- Response and written content match the project's / user's working language.

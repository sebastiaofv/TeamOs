# Standalone Skill Pack backed by a bundled domain CLI

The user-facing **Skill Pack** lives strictly outside the `src/` browser app (in a dedicated `skill-pack/` directory) and performs all reads and writes through a single bundled, zero-dependency Node.js CLI compiled from `src/src/domain/`.

We kept the Skill Pack decoupled from the browser app so TeamOS remains lean for non-AI users, skills can evolve and be installed independently into any existing **Project Folder** or **Portfolio Folder**, and user-customized skills are never silently overwritten by the app. We chose a compiled domain CLI over raw LLM JSON edits because TeamOS enforces strict invariants (`meta.revision`, immutable IDs, workflow transitions, DAG relations, and a hash-checked `history.json` transaction journal) that `src/src/domain/` already implements in pure TypeScript + Zod with zero browser dependencies.

## Considered Options

- **Provisioning skills from the browser app ("New Project" / Settings)**: Rejected because it couples skill pack releases to the standalone HTML build and adds file-management lifecycle complexity inside the browser app.
- **Pure Markdown skills editing `project.json` directly**: Rejected because raw JSON edits easily break schema invariants, `meta.revision` ordering, or `history.json` transaction hashes, causing reload failures or conflicts in the open browser app.
- **Local MCP server**: Rejected because it requires client-specific server setup instead of a drop-in `.agents/skills/` folder that works immediately across Agent Skills–compatible tools.

## Consequences

- `src/src/domain/` must remain free of browser, React, and Zustand dependencies so the CLI bundle stays runnable in plain Node.js.
- Any schema or invariant change in `src/src/domain/` requires rebuilding and round-trip testing the Skill Pack CLI alongside the app.

---
name: autonomous-delivery
description: >-
  Runs a structured, self-driving Planner -> Executor -> Independent Reviewer
  delivery cycle for the robotics-platform roadmap (Phases 1-8). Use when the
  user wants autonomous multi-step execution on the project with automatic
  verification, terminal command execution, progress reporting in
  docs/PROGRESS.md, and strict human-in-the-loop stops for approvals or missing
  information.
---

# Autonomous Delivery Cycle (`Planner -> Executor -> Reviewer -> Report`)

Use this skill to autonomously advance `robotics-platform` through
[docs/07-roadmap.md](../../../docs/07-roadmap.md) with high engineering rigor,
replacing manual prompt-by-prompt handoffs while enforcing strict safety gates.

## Pre-Flight Check (Once Per Session)

1. Read [docs/PROGRESS.md](../../../docs/PROGRESS.md) and
   [docs/07-roadmap.md](../../../docs/07-roadmap.md).
2. Check if any item in `docs/PROGRESS.md -> Pending User Approvals` directly
   blocks the requested phase/slice.
   - If blocked, STOP immediately and ask the user for the needed decision or
     information before writing code.
3. Verify workspace health if starting fresh (`npm run typecheck`).

---

## The 4-Stage Cycle (Repeat Per Vertical Slice)

### Stage 1 — Architect / Planner (Spec the Next Atomic Slice)
1. **Never rush or skim.** Read every relevant section of the architecture docs for the current phase in full:
   - `docs/01-srs.md`, `docs/02-system-architecture.md`,
     `docs/03-folder-structure.md`, `docs/04-database-design.md`,
     `docs/05-api-architecture.md`, `docs/06-rbac-matrix.md`,
     `docs/08-risks-and-mitigations.md`.
2. Inspect the actual existing code in `packages/shared`, `apps/api`, and
   `apps/web` so nothing is duplicated, broken, or assumed.
3. Select **one cohesive, vertical, testable slice** (for example: "Phase 1
   Frontend Layout Shells & Route Guards", or "Phase 2 Categories API + Shared
   Schemas + Integration Tests").
4. Check all **HITL Stop Conditions** in `AGENTS.md`:
   - If the slice requires credentials, unresolved business decisions, or
     out-of-scope changes -> log the exact question in `docs/PROGRESS.md`,
     inform the user clearly, and **STOP**.
5. Produce a thorough internal **Execution Spec** (zero placeholders or shortcuts):
   - Exact deliverables & files to create/modify
   - Shared contracts / API endpoints / DB indexes / UI routes & `ar`+`en` i18n keys
   - Edge cases, concurrency/idempotency rules, & security/RBAC requirements
   - Concrete verification commands & acceptance criteria

### Stage 2 — Developer / Executor (Build & Verify)
1. Implement the slice cleanly across `packages/shared`, `apps/api`, and/or
   `apps/web` following `AGENTS.md`.
2. Write or update automated unit/integration tests covering both happy paths
   and failure/security paths (RBAC, validation, concurrency/idempotency where
   applicable).
3. Run all required terminal commands directly:
   - `npm run typecheck`
   - `npm run build`
   - Relevant test suites: `npm run test:shared`, `npm run test:api`,
     `npm run test:web`
   - If backend integration tests require local MongoDB/Redis, check
     `npm run infra:ps` first and run `npm run infra:up` if Docker is available.
     If Docker is unavailable/stopped and cannot be started, log the exact
     reason and pause for the user.
4. Fix all build, type, and test failures until every check passes cleanly.

### Stage 3 — Independent QA & Spec Reviewer (Fresh-Eyes Audit)
1. Invoke a `research` subagent (`Role: "QA & Spec Reviewer"`) with:
   - The Execution Spec from Stage 1
   - The exact list of files created/modified
   - The relevant `docs/` sections for this slice
   - The verification command outputs from Stage 2
2. Instruct the reviewer to audit strictly for:
   - Compliance with `docs/` (SRS, API envelopes/codes, DB indexes, RBAC/ABAC,
     Risks)
   - Security flaws (missing auth/permission checks, leaked fields, weak
     validation)
   - Bilingual `ar` (RTL) + `en` (LTR) completeness for any frontend changes
   - Real test coverage (no skipped/weak assertions)
   - Verdict: `APPROVED` or `CHANGES_REQUESTED` with concrete file-level items.
3. If `CHANGES_REQUESTED`:
   - Fix all blocking findings in Stage 2, re-run verification, and re-verify
     with the reviewer (max 2 fix rounds; if a blocker remains unresolved, stop
     and escalate to the user).

### Stage 4 — Report, State Update & Loop Decision
1. Update [docs/PROGRESS.md](../../../docs/PROGRESS.md):
   - Update the Phase Status table and Checklist items.
   - Append a structured **Increment Report** with:
     - Increment ID & Date
     - Slice Completed
     - Files Created / Modified
     - Terminal Commands & Verification Output Summary
     - Independent Reviewer Verdict
     - Next Planned Slice
   - When an entire Phase finishes, also write a concise **Phase Milestone
     Summary** (ready to share if the user wants an external review).
2. Decide whether to continue:
   - If the user's goal/target phase is complete -> present a clear summary to
     the user and finish.
   - If a HITL Stop Condition was hit -> explain clearly what needs user input
     or approval and STOP.
   - Otherwise -> immediately loop back to **Stage 1** for the next slice!

## Tips for Long-Running Execution
- Pair this skill with `/goal` so Antigravity continues cycling through slices
  autonomously until the target phase completes or a HITL gate pauses execution.
- Keep each slice small and self-contained so every increment leaves the
  monorepo compiling and green, making resume after any pause or quota refresh
  instant and lossless.

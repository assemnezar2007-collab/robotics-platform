# Robotics Platform — Workspace Engineering & Autonomous Agent Rules

This repository is the **Robotics & Electronics LMS + Hardware E-Commerce Platform** monorepo (`packages/shared`, `apps/api`, `apps/web`).

Every agent and subagent working in this workspace MUST follow these rules.

## 1. Authoritative Specification
- Treat `docs/01-srs.md` through `docs/08-risks-and-mitigations.md` and `docs/README.md` as the single source of truth.
- Respect all **Locked V1 Decisions** in `docs/README.md`:
  - **Currency:** EGP only in V1 (stored as integer piasters).
  - **Localization:** Bilingual Arabic (`ar`, RTL) + English (`en`, LTR) from Day 1.
  - **Default User Roles:** Newly registered users receive `['student', 'customer']` together.
  - **Video Hosting:** Local dev `IVideoProvider` adapter first (Bunny Stream planned for production).
  - **Payments:** Foundation-stage `IPaymentProvider` + `PaymentProviderRegistry` with independent toggles (`instapay_manual`, physical-only `cod`, dev-only `mock`; Paymob/Fawry disabled until merchant onboarding). Never trust frontend payment callbacks; never mark `cod` paid at creation.
  - **Instructor Payouts:** Out of scope for V1.
- Track active work and completed increments in `docs/PROGRESS.md`.

## 2. Scope Boundary
- Work strictly inside the robotics-platform monorepo files (`packages/shared`, `apps/api`, `apps/web`, `docker`, `docs`, root configs).
- **Do NOT modify or delete unrelated sibling directories** (such as `ai-study-hub/` or `eclinpath-hematology-atlas/`).

## 3. Architecture & Code Quality Standards
- **Precision & Quality Over Speed (Non-Negotiable):** Take full time on every slice. Never rush, skip requirements, leave `TODO` / placeholder / stub implementations, or bypass edge cases. Every requirement from `docs/01-srs.md` through `docs/08-risks-and-mitigations.md` must be implemented accurately and completely.
- Keep shared DTOs, Zod schemas, enums, and RBAC permission constants in `packages/shared` so backend and frontend stay strictly typed and synchronized.
- Backend (`apps/api`): follow modular monolith boundaries (`routes -> controller -> service -> repository/model`), validate all inputs with Zod, use `AppError` hierarchy, enforce RBAC + ownership ABAC, and log sensitive admin/payment/security actions to `AuditLog`.
- Frontend (`apps/web`): use the existing design system primitives (`src/components/ui`, `src/components/feedback`), TanStack Query + typed `api-client`, and full `ar` (RTL) + `en` (LTR) translation keys for every user-facing string.
- Never hardcode secrets, credentials, or production keys in code or database records.

## 4. Mandatory Verification Gate
Before marking any task or increment complete, run and verify:
1. `npm run typecheck`
2. `npm run build`
3. Relevant test suites (`npm run test:shared`, `npm run test:api`, `npm run test:web`)

Never claim a test passed without actually running it and observing its output.

## 5. Strict Human-in-the-Loop (HITL) Stop Conditions
**STOP immediately, record the blocker in `docs/PROGRESS.md`, and wait for explicit user approval/input** whenever ANY of the following occurs:
1. **Secrets & External Accounts:** Real API keys, passwords, SMTP/S3/Bunny/Paymob/Fawry credentials, or bank/InstaPay details are required.
2. **Unresolved Business / Legal Decisions:** Implementation reaches an open decision listed in `docs/README.md` (e.g., Phase 4 reservation TTLs, COD order caps/zones, tax/legal compliance, international currencies).
3. **Destructive or High-Risk Actions:** Deleting non-generated user data, dropping non-test databases, force-pushing git history, deploying to production, or changing system-level machine configuration.
4. **Spec Ambiguity or Scope Change:** A requirement contradicts `docs/` or introduces features outside `docs/07-roadmap.md`.
5. **Unrecoverable Environment Blocker:** A required local service (e.g., Docker Desktop for MongoDB/Redis integration tests) cannot be started automatically or fails after diagnostics.

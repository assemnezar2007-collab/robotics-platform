# Electronics, Embedded Systems, IoT & Robotics — LMS + E-Commerce Platform

> **Status:** Planning & Architecture Review (Phase 0 — Pre-Implementation)  
> **Stack:** MongoDB, Mongoose, Express.js, Node.js, React.js, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Zod  
> **Architecture Style:** TypeScript Monorepo (`apps/api`, `apps/web`, `packages/shared`) with a **Modular Monolith** backend designed for future service extraction.

---

## Executive Summary

This platform combines a full-featured **Learning Management System (LMS)** and a **Hardware E-Commerce Store** under a **Unified Admin Dashboard**, purpose-built for learners, makers, engineers, and educators in **Electronics, Embedded Systems, IoT, and Robotics**.

What makes this platform distinct from generic LMS or e-commerce templates is **tight educational-to-hardware integration**:
- **Hardware-Linked Courses:** Courses specify required and optional hardware kits/components directly from the store catalog (e.g., ESP32-S3 Dev Kit, STM32 Nucleo, ROS2 Lidar Rover Kit).
- **Unified Cart & Checkout:** Users can purchase physical hardware, digital courses, or discounted **Course + Hardware Bundles** in a single checkout transaction, with automatic stock reservation for physical items and server-verified LMS enrollment for digital courses upon confirmed payment. Payment orchestration is designed for the project's foundation stage (prior to commercial registration, tax card, or merchant gateway approval), supporting independently activatable methods including manual InstaPay verification, physical-only Cash on Delivery (COD), and future merchant onboarding for Paymob (cards, Vodafone Cash, mobile wallets) and Fawry Accept.
- **Engineering-Grade Learning Assets:** Lessons support HLS-protected video streaming alongside datasheets, schematics, KiCad/Gerber packages, BOMs (Bill of Materials), firmware repos, lab assignments with rubric grading, timed quizzes, and verifiable certificates.

---

## Documentation Index

| # | Document | Scope |
|---|---|---|
| 01 | [Software Requirements Specification (SRS)](./01-srs.md) | Vision, personas, functional requirements across all 23 modules, domain rules, and non-functional requirements |
| 02 | [System Architecture](./02-system-architecture.md) | High-level topology, modular monolith backend, React frontend architecture, security, video streaming, payments, and scaling |
| 03 | [Folder Structure](./03-folder-structure.md) | Monorepo layout, backend module blueprint, frontend feature architecture, shared packages, and coding conventions |
| 04 | [Database Entities & Relationships](./04-database-design.md) | MongoDB/Mongoose collections, ER diagram, embedding vs. referencing decisions, indexes, and transaction boundaries |
| 05 | [API Architecture](./05-api-architecture.md) | RESTful conventions, envelopes, error codes, pagination, idempotency, security headers, and full endpoint catalog |
| 06 | [Role & Permission Matrix (RBAC/ABAC)](./06-rbac-matrix.md) | Multi-role user model, granular permissions, resource ownership rules, and full module matrix |
| 07 | [Development Roadmap](./07-roadmap.md) | Incremental 8-phase build plan with milestones, dependencies, testing gates, and Definition of Done |
| 08 | [Technical Risks & Mitigations](./08-risks-and-mitigations.md) | Architectural, security, concurrency, video, payment, and operational risk register with concrete solutions |

---

## Key Architectural Decisions (Summary)

| Decision | Choice | Rationale |
|---|---|---|
| **Repository Structure** | Monorepo (`apps/api`, `apps/web`, `packages/shared`) | Share Zod schemas, DTO types, enums, and RBAC permission maps between backend and frontend — eliminating API contract drift. |
| **Backend Pattern** | Modular Monolith (Domain Modules + Clean Layers) | Fast to develop and deploy with strict internal module boundaries (`controller -> service -> repository -> model`), allowing future extraction into microservices (e.g., Orders or Video) if traffic demands it. |
| **Role Model** | Composable Multi-Role RBAC + Ownership ABAC | Every newly registered user receives `['student', 'customer']` together by default. Storing `roles: Role[]` avoids duplicate accounts while preserving strict permission boundaries. |
| **Localization & Currency** | Arabic (`ar`, RTL) + English (`en`, LTR) & EGP-Only in V1 | Bilingual RTL/LTR UI from Day 1; all V1 pricing and accounting operate strictly in **EGP** (stored as integer piasters). |
| **Video Hosting** | Provider Adapter Pattern (`IVideoProvider` — Local Dev First, Bunny Stream for Production) | Never stream raw video through Node/Express. Build with a local dev adapter first and target **Bunny Stream** as the planned production HLS provider with short-lived signed playback tokens. |
| **Payments** | Unified Provider Adapter + Independent Method Activation + Audited Manual Review | Designed for foundation-stage launch (no active merchant account assumed). Abstracted behind `IPaymentProvider` with independently toggleable methods: **Paymob** (cards, Vodafone Cash, mobile wallets) and **Fawry Accept** (reference code / outlet cash) ready for future merchant onboarding; **InstaPay** starting with Admin-verified manual transfers against authoritative bank records (extensible to authorized QR / Request-to-Pay; bank/commercial terms must be verified before production); and physical-only **COD** (never marked paid at creation). All confirmations are server-verified via signed idempotent webhooks or audited Admin review — never frontend callbacks. |
| **Shipping & Tax** | Admin-Configurable Rules (V1) | V1 uses Admin-configurable shipping zones, flat rates, and free-shipping thresholds (**Bosta** integration may be considered later). Tax is configurable in Admin Settings and subject to applicable legal and tax requirements before production. |
| **Inventory Safety** | Atomic Conditional Updates + MongoDB Transactions + Ledger | Prevent overselling during flash sales via atomic `$inc` with `$gte` guards, method-aware checkout reservations, and an immutable `InventoryMovement` audit ledger. |
| **Data Fetching** | TanStack Query + Typed API Client | Normalized server-state caching, optimistic cart updates, background refetching, and clean separation from minimal client UI state. |

---

## Agreed V1 Decisions (Resolved)

The following product and technical decisions are locked for V1:

1. **Currency:** **EGP only** in V1 (stored as integer piasters).
2. **Tax:** **Configurable** in Admin Settings, subject to applicable legal and tax requirements before production launch.
3. **Video Hosting:** **Local development adapter first**; **Bunny Stream** is the planned production HLS provider behind `IVideoProvider`.
4. **Instructor Payouts & Revenue Sharing:** **Out of scope for V1** (no commission ledger or automated instructor payouts in V1).
5. **Shipping:** **Admin-configurable shipping zones, flat rates, and free-shipping threshold** in V1; **Bosta** courier integration may be considered post-V1.
6. **New User Default Roles:** Newly registered users receive **`student` and `customer` together** (`['student', 'customer']`).
7. **Localization:** **Arabic (`ar`, RTL) and English (`en`, LTR)** from Day 1, with full RTL/LTR layout support.

---

## Remaining Open Decisions (Unresolved)

Before Phase 4 implementation and production go-live, the following items still require confirmation:

1. **Reservation & Reference Expiry Durations:** Exact stock reservation TTLs for pending Fawry reference codes and manual InstaPay orders (e.g., 24h vs. 48h) and maximum concurrent pending physical orders per user.
2. **COD Operational Limits:** Maximum order value cap for COD, eligible geographic zones, and whether phone confirmation is required before warehouse dispatch.
3. **Future International Payments:** Whether an international card gateway (e.g., Stripe) or multi-currency support beyond EGP will be introduced in a post-V1 phase.
4. **Pre-Production Legal, Tax & Banking Compliance:** Verification of bank terms of service and applicable commercial/regulatory requirements before accepting live production manual InstaPay transfers (using a personal InstaPay account for commercial payments is **not** automatically permitted), as well as legal/tax registration timing for tax collection and Paymob/Fawry merchant onboarding.

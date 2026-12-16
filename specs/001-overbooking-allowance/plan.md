# Implementation Plan: Controlled Overbooking Allowance

**Branch**: `001-overbooking-allowance` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-overbooking-allowance/spec.md`

**Note**: `/speckit-clarify` was started but not finished. Planning proceeds with the decisions in [research.md](./research.md). If Revenue Management later rejects per-property runtime percentage, the admin contract and policy module will need rework.

## Summary

Relax `reservation-service` so a booking is accepted when it fits under **published rooms plus a 20% overbooking allowance**, counted as whole extra rooms (fractions dropped). Requests that would exceed that ceiling are refused with **no confirmation** (`409`). Existing confirmations are never withdrawn.

The capacity rule stays in `reservation-service` only. `inventory-service` is not modified; it still increments `bookedRooms` with no cap. Because a booking is two awaited HTTP calls (read inventory, then increment), concurrent requests for the same property and room type must be serialized with an in-process lock so two guests cannot both pass the check and oversell.

A per-property percentage override (default **20**) lets Revenue Management tighten or zero the allowance without a redeploy, which is required by FR-009 and User Story 3. Every accept/reject decision is logged with enough fields to reconstruct the math (FR-010).

## Technical Context

**Language/Version**: Node.js 20+ (CommonJS)

**Primary Dependencies**: Express 5.3 (`reservation-service`, `inventory-service`); no new runtime packages

**Storage**: In-memory. Reservations already live in a `Map` in `reservationService`. Overbooking percentage overrides live in a `Map` keyed by `propertyId` (reset to default 20 on process restart). Published/booked counts live in `inventory-service`.

**Testing**: Jest 29.7 + supertest 7.1 (`reservation-service/test/**/*.test.js`)

**Target Platform**: Local Node HTTP services (`reservation-service` port 8080, `inventory-service` port 4000)

**Project Type**: Web service (two Express apps; this feature extends `reservation-service` only)

**Performance Goals**: Capacity check adds one in-memory policy lookup and **no extra network calls** beyond the existing inventory GET. Guest-facing booking remains a single request/response.

**Constraints**: Never confirm then reverse. `inventory-service` must remain untouched. Ceiling is per property **and** room type. Partial fulfillment is forbidden. The concurrency guard is valid only for a **single** `reservation-service` process.

**Scale/Scope**: Lab inventory is two properties, two room types each (BLR-001 DELUXE 10 / SUITE 4; HYD-001 DELUXE 8 / SUITE 2). Feature scope is the booking capacity rule, capacity readout, and per-property percentage admin — not date-specific caps, not multi-instance locking.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is still the unratified template (placeholder principle names and governance). There are **no enforceable constitution gates**. Plan proceeds.

Post-design re-check: still pass. Design extends one existing service, adds no new process, adds no new runtime dependencies, and keeps inventory as a read/increment collaborator.

## Project Structure

### Documentation (this feature)

```text
specs/001-overbooking-allowance/
├── plan.md              # This file
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/           # Phase 1
│   └── reservations-api.yaml
└── tasks.md             # Phase 2 (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
reservation-service/
├── src/
│   ├── app.js
│   ├── index.js
│   ├── clients/
│   │   └── inventoryClient.js          # unchanged collaborator
│   ├── errors/
│   │   └── index.js                    # reuse BookingRejectedError (409)
│   ├── routes/
│   │   ├── reservationsRouter.js       # existing POST/GET reservations
│   │   ├── capacityRouter.js           # NEW: GET capacity
│   │   └── adminRouter.js              # NEW: GET/PUT overbooking %
│   └── services/
│       ├── reservationService.js       # CHANGE: allowance + lock + audit
│       ├── overbookingPolicy.js        # NEW: default 20 + per-property override
│       ├── bookingLock.js              # NEW: async mutex per property|roomType
│       └── bookingAuditLogger.js       # NEW: accept/reject decision log
├── test/
│   └── app.test.js                     # CHANGE: allowance-aware cases
└── package.json

inventory-service/                      # DO NOT MODIFY
├── src/
│   ├── app.js
│   ├── data.js
│   └── index.js
└── package.json
```

**Structure Decision**: Keep the existing two-service layout. All new modules live under `reservation-service/src` next to the current router → service → client split. `inventory-service` stays a count tracker with no capacity rule.

## Complexity Tracking

> No constitution violations. Table left empty on purpose.

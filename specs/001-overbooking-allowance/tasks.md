---
description: "Task list for Controlled Overbooking Allowance"
---

# Tasks: Controlled Overbooking Allowance

**Input**: Design documents from `/specs/001-overbooking-allowance/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/reservations-api.yaml](./contracts/reservations-api.yaml), [quickstart.md](./quickstart.md)

**Tests**: Requested — write the failing tests in a phase before the implementation tasks in that phase.

**Organization**: Setup → policy/capacity math → US1 booking buffer → US2 ceiling → US3 admin/promise → observability. Do **not** add product behavior that is not an FR or user story (no date-specific caps, no inventory-service edits, no new runtime packages, no auth on admin).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1 / US2 / US3 from spec.md
- Every task cites an FR and a file path

## Path Conventions

All implementation lives under `reservation-service/`. `inventory-service/` is out of scope.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Isolated tests without touching inventory-service

- [x] T001 Add inventory stub helper in `reservation-service/test/helpers/inventoryMock.js` so tests can set `publishedRooms` / `bookedRooms` per `(propertyId, roomType)` (FR-002) without changing `inventory-service/`

---

## Phase 2: Foundational — Policy and capacity math (FR-001, FR-002, FR-003, FR-009)

**Purpose**: Default 20% allowance and whole-room capacity. Blocks all user stories.

**⚠️ CRITICAL**: No user story work until this phase is complete

### Tests (write first; they must fail)

- [x] T002 [P] Write failing tests in `reservation-service/test/overbookingPolicy.test.js` for default 20 and `setPercentage` 0–100 (FR-001, FR-009; `data-model.md` OverbookingPolicy.percentage)
- [x] T003 [P] Write failing tests in `reservation-service/test/capacity.test.js` for 10 published → capacity 12, 4 published → capacity 4, 0% → capacity equals published, and available never negative (FR-001, FR-003, FR-009; `data-model.md` Capacity View.capacity, Capacity View.available)

### Implementation

- [x] T004 Implement `getPercentage` / `setPercentage` / test `_reset` in `reservation-service/src/services/overbookingPolicy.js` for `data-model.md` OverbookingPolicy.propertyId (map key) and OverbookingPolicy.percentage (default 20; reject non-numeric, negative, and >100; 0 is valid) (FR-001, FR-009)
- [x] T005 Implement `computeCapacity` and `computeAvailable` in `reservation-service/src/services/overbookingPolicy.js` as `data-model.md` Capacity View.capacity and Capacity View.available, using the property’s percentage and that room type’s published/booked counts only (FR-001, FR-002, FR-003)

**Checkpoint**: `npm test` — policy and capacity tests pass. Booking still uses published rooms only.

---

## Phase 3: User Story 1 - Accept bookings into the overbooking buffer (Priority: P1) 🎯 MVP

**Goal**: A request that fits under published rooms plus whole extra rooms is confirmed with a reservation number (US1, FR-001, FR-004).

**Independent Test**: 10 published DELUXE, 10 already booked, book 1 → 201 and a `reservationNumber`.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T006 [US1] Write failing tests in `reservation-service/test/book.buffer.test.js`: 10 published / 10 booked / book 1 → 201; 11 booked / book 1 → 201; book under published → 201; extra DELUXE does not raise SUITE (US1 scenarios 1–3, FR-001, FR-002, FR-004; `data-model.md` Reservation.reservationNumber created only after accept)

### Implementation for User Story 1

- [x] T007 [US1] Change `book()` in `reservation-service/src/services/reservationService.js` to confirm only when requested rooms ≤ `data-model.md` Capacity View.available at default 20%, and to create `data-model.md` Reservation only after `inventoryClient.incrementBooked` succeeds (FR-001, FR-002, FR-004). Leave `POST /api/reservations` in `reservation-service/src/routes/reservationsRouter.js` unchanged in path and 201 body.

**Checkpoint**: Buffer bookings succeed. Existing 409 path still uses the new available count.

---

## Phase 4: User Story 2 - Stop selling once the ceiling is reached (Priority: P1)

**Goal**: Over-ceiling requests are refused before confirmation; no increment; no partial fill; concurrent last-room does not oversell (US2, FR-005, FR-006, FR-008).

**Independent Test**: At capacity 12 with 12 booked, book 1 → 409, no reservation, increment not called.

### Tests for User Story 2

- [x] T008 [P] [US2] Write failing tests in `reservation-service/test/book.ceiling.test.js`: at ceiling book 1 → 409 and no increment; 1 remaining / request 2 → 409 entire request; `data-model.md` BookingRequest.rooms ≤ 0 is not confirmed (US2 scenarios 1–2, FR-005, FR-006, FR-008)
- [x] T009 [P] [US2] Write failing test in `reservation-service/test/book.concurrent.test.js` that two overlapping `book()` calls for the last remaining room produce at most one 201 (US2 scenario 3, FR-005)

### Implementation for User Story 2

- [x] T010 [US2] Implement in-process async mutex in `reservation-service/src/services/bookingLock.js` keyed by `propertyId|roomType` (FR-002, FR-005)
- [x] T011 [US2] Wrap the full read → capacity check → increment sequence in `reservation-service/src/services/reservationService.js` with `bookingLock`; on reject throw existing `BookingRejectedError` (409) and skip `incrementBooked` (FR-005, FR-008; `data-model.md` Reservation lifecycle)
- [x] T012 [US2] Reject `data-model.md` BookingRequest.rooms when missing, non-integer, or ≤ 0 in `reservation-service/src/services/reservationService.js` before calling inventory (FR-004, FR-008)

**Checkpoint**: US1 still passes. Over-ceiling and concurrent last-room tests pass.

---

## Phase 5: User Story 3 - A confirmation is a promise (Priority: P2)

**Goal**: Revenue Management can set the percentage per property (including 0%). Existing confirmations stay. New bookings use the new ceiling. Available is never negative (US3, FR-007, FR-009).

**Independent Test**: Confirm a reservation, `PUT` percentage to 0, `GET` that reservation still 200.

### Tests for User Story 3

- [x] T013 [P] [US3] Write failing tests in `reservation-service/test/admin.test.js` for `GET|PUT /api/admin/properties/:propertyId/overbooking-percentage`: default 20, PUT 0 then GET 0, PUT 101 or negative → 400 (FR-009; `data-model.md` OverbookingPolicy.percentage; [contracts/reservations-api.yaml](./contracts/reservations-api.yaml))
- [x] T014 [P] [US3] Write failing tests in `reservation-service/test/confirmation.promise.test.js`: after 12 confirmed, PUT 0% does not delete reservations; next book is 409; capacity available is 0 not negative (US3 scenarios 1–2, FR-007, FR-009; `data-model.md` Capacity View.available)

### Implementation for User Story 3

- [x] T015 [US3] Implement `GET|PUT` in `reservation-service/src/routes/adminRouter.js` delegating to `overbookingPolicy` (`data-model.md` OverbookingPolicy.percentage takes effect on the next request; 400 on invalid) (FR-009)
- [x] T016 [US3] Mount admin routes in `reservation-service/src/app.js` at `/api/admin` (FR-009)
- [x] T017 [US3] Keep `find()` in `reservation-service/src/services/reservationService.js` returning existing Map entries after a tighter percentage; do not cancel or rewrite confirmations (FR-007; `data-model.md` Reservation lifecycle)

**Checkpoint**: 0% still allows published rooms. Tightening does not walk guests.

---

## Phase 6: Observability (FR-010) and polish

**Purpose**: Reconstruct accept/reject math; capacity readout from the contract. No extra product features.

### Tests (write first)

- [x] T018 [P] Write failing tests in `reservation-service/test/audit.test.js` that both accept and reject paths record `data-model.md` Booking Decision Audit fields (`outcome`, `propertyId`, `roomType`, `publishedRooms`, `bookedRooms`, `percentage`, `capacity`, `requestedRooms`, and `reservationNumber` on accept) (FR-010)
- [x] T019 [P] Write failing tests in `reservation-service/test/capacity.route.test.js` for `GET /api/properties/:propertyId/rooms/:roomType/capacity` returning `data-model.md` Capacity View fields and 404 for unknown property/type (FR-010; [contracts/reservations-api.yaml](./contracts/reservations-api.yaml))

### Implementation

- [x] T020 Implement `accepted` / `rejected` in `reservation-service/src/services/bookingAuditLogger.js` with `data-model.md` Booking Decision Audit fields only (FR-010)
- [x] T021 Call the audit logger on both branches of `book()` in `reservation-service/src/services/reservationService.js` (FR-010)
- [x] T022 Implement `GET` in `reservation-service/src/routes/capacityRouter.js` and mount it in `reservation-service/src/app.js` for `data-model.md` Capacity View.publishedRooms, bookedRooms, percentage, capacity, available (FR-010)
- [x] T023 Run `npm test` in `reservation-service/` and walk [quickstart.md](./quickstart.md) scenarios A–E against the seeded inventory; confirm `inventory-service/` has no diffs (FR-001–FR-010)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Start immediately
- **Policy/capacity (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **US1 booking path (Phase 3)**: Depends on Phase 2 — MVP
- **US2 ceiling (Phase 4)**: Depends on US1 `book()` using Capacity View.available
- **US3 admin (Phase 5)**: Depends on Phase 2 policy `setPercentage`; uses US1/US2 booking path to prove FR-007
- **Observability (Phase 6)**: Depends on accept and reject paths existing

### User Story Dependencies

- **User Story 1 (P1)**: After Phase 2 — no dependency on US2/US3
- **User Story 2 (P1)**: After US1 formula is in `book()` — lock and 409 assertions
- **User Story 3 (P2)**: After Phase 2 + US1; admin can be coded in parallel with US2 once policy exists, but FR-007 tests need a working `book()`

### Within Each Phase

- Tests MUST fail before implementation
- Policy math before `book()`
- `book()` before admin proof of “do not walk”
- Admin before audit/capacity polish

### Parallel Opportunities

- T002 and T003 (different test files)
- T008 and T009 (different test files)
- T013 and T014 (different test files)
- T018 and T019 (different test files)
- Do **not** mark two tasks [P] if they edit the same file (`reservationService.js`, `app.js`, `overbookingPolicy.js`)

---

## Parallel Example: Phase 2 tests

```bash
Task: "Failing tests in reservation-service/test/overbookingPolicy.test.js"
Task: "Failing tests in reservation-service/test/capacity.test.js"
```

## Parallel Example: User Story 2 tests

```bash
Task: "Failing tests in reservation-service/test/book.ceiling.test.js"
Task: "Failing test in reservation-service/test/book.concurrent.test.js"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1: inventory mock
2. Phase 2: failing policy/capacity tests → `overbookingPolicy.js`
3. Phase 3: failing buffer tests → `book()` uses allowance
4. **STOP and VALIDATE**: 10+1 extra DELUXE confirms

### Incremental Delivery

1. Policy/capacity math → formula is testable without HTTP
2. US1 booking path → guests can overbook within 20%
3. US2 ceiling + lock → no confirm-then-reverse, no double last-room
4. US3 admin config → 0% and tighten-without-walking
5. FR-010 observability → logs + capacity GET

### Out of scope (do not invent)

- Changes under `inventory-service/`
- Date-specific or blackout allowances
- Distributed locks / second reservation-service instance
- New npm dependencies
- Authn/z on admin routes
- Idempotency keys on `POST /api/reservations`

---

## Notes

- [P] = different files, no unfinished dependency
- [USn] maps to spec user stories; FR-xxx in the description is the product bound
- Cite `data-model.md` Entity.field instead of restating min/max rules
- Verify tests fail before implementing
- Commit after each task or phase checkpoint

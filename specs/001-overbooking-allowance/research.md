# Research: Controlled Overbooking Allowance

## 1. Where the ceiling is enforced

**Decision**: Enforce the overbooking ceiling only in `reservation-service` `book()`. Do not change `inventory-service`.

**Rationale**: Inventory already increments `bookedRooms` with no cap (see `POST .../book` comment). The contact-center failure mode is a **confirmation** issued then later withdrawn. Confirmations are created only in `reservation-service`. Putting the rule there keeps one decision point and leaves the inventory service stable.

**Alternatives considered**:
- Cap inside `inventory-service` — would change a service the lab marks as untouched, and would still need reservation-service to avoid creating a confirmation on failure.
- Dual cap in both services — two sources of truth; extra coordination for no extra guest-facing value.

## 2. Capacity formula

**Decision**: `capacity = floor(publishedRooms * (1 + percentage / 100))`. Extra rooms are whole numbers only; fractions are dropped. Remaining availability is `max(0, capacity - bookedRooms)`. A request is accepted only when `requestedRooms <= available`.

**Rationale**: Matches spec FR-001–FR-004 and FR-003 examples (10 published → 2 extra; 4 published → 0 extra). `max(0, …)` covers tightening the allowance after rooms are already sold into the old buffer (edge case: never show negative availability).

**Alternatives considered**:
- Round up — would grant a whole extra room when 20% is less than 1 (4 rooms → 1 extra), exceeding the stated 20% ceiling.
- Round to nearest — same problem at 0.5 and above.
- Property-wide pool — rejected by spec FR-002 (per property **and** room type).

## 3. Percentage: default 20, overridable per property at runtime

**Decision**: Default allowance is **20**. Revenue Management can set a per-property percentage (including **0**) that takes effect on the next booking. Overrides are in-memory and reset to 20 on process restart. Valid range is **0–100** inclusive. Negative or non-numeric values are rejected (`400`).

**Rationale**: Spec User Story 3 and FR-009 require tightening and a 0% case without treating 0% as “no bookings.” A company-wide constant cannot satisfy those stories without a redeploy. `/speckit-clarify` recommended this option; the session was not completed, so this is the planning default.

**Alternatives considered**:
- Hard-coded 20 for all properties — simpler, but cannot test or operate FR-009 / US3.
- Company-wide runtime value — cheaper than per-property, but no-show rates differ by hotel and FR-002 already isolates inventory per property.
- Persistent store — overkill for the lab; restart reset is an explicit limit, not a silent assumption.

## 4. Concurrency: in-process async mutex

**Decision**: Wrap the full read → compute capacity → maybe increment sequence in an async mutex keyed by `` `${propertyId}|${roomType}` ``. Different keys may proceed in parallel. Same-key requests run one after another.

**Rationale**: Node is single-threaded, but `await inventoryClient.getInventory(...)` yields. Two requests can both read `bookedRooms = 11` against capacity 12, both pass, and both increment → 13 booked (oversell). That violates SC-005 and the “never confirm then reverse” rule. Serializing the whole sequence for one key closes the gap **inside one process**.

**Deployment assumption**: Exactly one `reservation-service` process, and nothing else increments that inventory key. Two processes each with their own mutex can still oversell.

**Alternatives considered**:
- Rely on Node being single-threaded — false safety; `await` is the interleaving point.
- Compare-and-swap in `inventory-service` — would modify inventory-service.
- Distributed lock / Redis — extra infrastructure, out of lab scope.
- Lock only the increment — too late; both requests already decided to accept.

## 5. Refusal vs confirmation

**Decision**: Over-capacity → throw existing `BookingRejectedError` → HTTP **409** `{ "error": "<message>" }`, **no** `incrementBooked`, **no** reservation number. Unknown property/room type stays **404**. Success stays **201** with the current reservation body.

**Rationale**: Reuses the starter error handler. A 409 is a conflict with remaining capacity, not a client-syntax error (400) or a missing resource (404). Skipping the increment is what makes “refuse before confirm” true.

**Alternatives considered**:
- 200 with `accepted: false` — would look like a successful booking to naive clients.
- Confirm then compensate — exactly the contact-center failure the spec forbids.

## 6. Observability

**Decision**: One structured log line per decision (`accepted` or `rejected`) with `propertyId`, `roomType`, `publishedRooms`, `bookedRooms`, `percentage`, `capacity`, `requestedRooms`, and reservation number when accepted.

**Rationale**: FR-010 / SC-006 require reconstructing the math from the record alone. Logging is enough for this lab; no separate audit store.

**Alternatives considered**:
- Persist audit rows — extra model, not required to explain a decision in training.
- Log only rejections — accepted overbookings are the ones contact center will be asked about.

## 7. Downstream inventory failure

**Decision**: If the inventory read or increment fails, do not create a reservation. Existing client errors surface as 404 (unknown property) or 500 (other). That is fail-closed: no confirmation when the ceiling cannot be evaluated.

**Rationale**: Confirming without a trustworthy booked count is how guests get walked later.

**Alternatives considered**: Fail-open (book anyway) — higher occupancy, breaks SC-003.

## 8. Scope limits carried into design

**Decision**: No date-specific or blackout allowances. No per-night inventory (continue using current `publishedRooms` / `bookedRooms` counts). No idempotency key on `POST /api/reservations` (retries are new bookings). No change to published-room administration.

**Rationale**: Spec assumptions and existing inventory model. Date-level inventory would be a different feature.

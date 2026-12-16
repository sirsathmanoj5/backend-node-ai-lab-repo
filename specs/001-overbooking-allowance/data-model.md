# Data Model: Controlled Overbooking Allowance

Entities below are logical. Persistence is in-memory unless noted.

## Inventory Snapshot (owned by `inventory-service`, read-only to this feature)

| Field | Meaning | Notes |
|-------|---------|-------|
| `propertyId` | Hotel identifier | e.g. `BLR-001` |
| `roomType` | Room category | e.g. `DELUXE`, `SUITE` |
| `publishedRooms` | Official room count | Source of the 20% math |
| `bookedRooms` | Confirmed rooms already counted | Incremented only after reservation-service accepts |

**Identity**: `(propertyId, roomType)`.

**Invariant this feature relies on, but does not enforce in inventory**: `bookedRooms` may exceed `publishedRooms`. The ceiling is applied **before** increment.

## Overbooking Policy

| Field | Meaning | Notes |
|-------|---------|-------|
| `propertyId` | Hotel the percentage applies to | One override per property |
| `percentage` | Extra rooms allowed, as a percent of published | Integer **0–100**. Default **20** when no override exists |

**Identity**: `propertyId`.

**Validation**:
- Must be a number; reject non-numeric, NaN, negative, and values above 100.
- `0` is valid: capacity equals published rooms; bookings up to published still succeed.

**Lifecycle**:
- Missing override → treat as 20.
- `PUT` stores override immediately; next `book` / capacity read uses it.
- Process restart → map empty → all properties back to 20.
- Lowering percentage after rooms are already sold into the old buffer does **not** cancel reservations. `available` becomes 0 until `bookedRooms` falls under the new capacity.

**Relationship**: Policy is per **property**. Capacity is still computed per **property and room type** using that property’s percentage and that type’s `publishedRooms`.

## Capacity View (computed, not stored)

| Field | Formula |
|-------|---------|
| `publishedRooms` | from inventory |
| `bookedRooms` | from inventory |
| `percentage` | policy for `propertyId` |
| `capacity` | `floor(publishedRooms * (1 + percentage / 100))` |
| `available` | `max(0, capacity - bookedRooms)` |

**Accept rule**: `requestedRooms <= available`. Otherwise reject the entire request.

## Booking Request (input, unchanged)

| Field | Meaning |
|-------|---------|
| `propertyId` | Target hotel |
| `roomType` | Target room category |
| `rooms` | Whole rooms requested; must be a positive integer |
| `guestName` | Guest display name |
| `checkIn` / `checkOut` | Stay dates (carried on the reservation; **not** used in the capacity formula this release) |

**Validation**: `rooms` ≤ 0 or missing → not confirmed. Unknown `propertyId`/`roomType` → 404, no reservation.

## Reservation (output, unchanged shape)

| Field | Meaning |
|-------|---------|
| `reservationNumber` | Guest-facing confirmation, e.g. `BWR-100000` |
| `propertyId`, `roomType`, `rooms`, `guestName`, `checkIn`, `checkOut` | Copy of accepted request |

**Lifecycle**:
- Created only after the ceiling check passes **and** inventory increment succeeds.
- Never cancelled by this feature when the allowance is later tightened or later bookings fill the buffer.
- Stored in the existing in-memory `Map` keyed by `reservationNumber`.

## Booking Decision Audit (log line, not a stored entity)

Emitted once per `book()` attempt:

| Field | When |
|-------|------|
| `outcome` | `accepted` or `rejected` |
| `propertyId`, `roomType` | always |
| `publishedRooms`, `bookedRooms`, `percentage`, `capacity`, `requestedRooms` | always |
| `reservationNumber` | accepted only |

## State transitions

```text
Booking request
    │
    ├─ unknown property/room type ──────────────► 404, no reservation
    ├─ invalid rooms (≤ 0 / non-integer) ───────► not confirmed
    ├─ requestedRooms > available ──────────────► 409, no increment, audit rejected
    └─ requestedRooms ≤ available
            │
            ├─ increment succeeds ──────────────► 201 reservation, audit accepted
            └─ increment fails ─────────────────► no reservation (fail closed)
```

Tightening percentage:

```text
capacity_new < bookedRooms  →  available = 0, existing reservations stay confirmed
```

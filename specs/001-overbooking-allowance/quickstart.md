# Quickstart: Controlled Overbooking Allowance

Validate the feature end-to-end against the seeded Breezewood inventory. Contracts: [reservations-api.yaml](./contracts/reservations-api.yaml). Capacity math: [data-model.md](./data-model.md).

## Prerequisites

- Node.js 20+
- Two terminals (or equivalent) so both services can run together

## Setup

From the repo root:

```bash
# inventory-service — default port 4000; do not modify this app
cd inventory-service
npm install
npm start
```

```bash
# reservation-service — default port 8080, talks to inventory at localhost:4000
cd reservation-service
npm install
npm start
```

Reset booked counts if you re-run scenarios:

```bash
curl -s -X POST http://localhost:4000/api/admin/reset
```

## Scenario A — Book into the 20% buffer (P1)

BLR-001 DELUXE has **10** published rooms. At 20%, capacity is **12**.

1. Confirm starting capacity:

```bash
curl -s http://localhost:8080/api/properties/BLR-001/rooms/DELUXE/capacity
```

Expect `publishedRooms: 10`, `percentage: 20`, `capacity: 12`, `available: 12`.

2. Book 10 rooms (fills published inventory). Expect **201** and a `reservationNumber`.

3. Book 1 more. Expect **201** (`bookedRooms` now 11, `available` 1).

4. Book 1 more. Expect **201** (at ceiling: 12 of 12).

## Scenario B — Hard stop at the ceiling (P1)

5. Book 1 more DELUXE at BLR-001. Expect **409** and `{ "error": "..." }`. No new `reservationNumber`.

6. Capacity readout: `bookedRooms: 12`, `available: 0`.

7. Partial request: with 0 remaining, a request for 2 rooms is also **409** (no partial confirm).

## Scenario C — Small room type drops the fraction (FR-003)

BLR-001 SUITE has **4** published rooms. 20% of 4 is 0.8 → **0 extra**. Capacity is **4**.

8. Book 4 SUITE rooms. Expect **201**.

9. Book 1 more SUITE. Expect **409**.

## Scenario D — 0% means no extra rooms, not no bookings (FR-009)

10. Reset inventory, then set BLR-001 to 0%:

```bash
curl -s -X POST http://localhost:4000/api/admin/reset
curl -s -X PUT http://localhost:8080/api/admin/properties/BLR-001/overbooking-percentage \
  -H 'Content-Type: application/json' \
  -d '{"percentage":0}'
```

11. GET percentage → `{ "percentage": 0 }`. Capacity for DELUXE → `capacity: 10`.

12. Book 10 DELUXE. Expect **201**. Book 1 more. Expect **409**.

## Scenario E — Tightening does not walk existing guests (US3)

13. Reset, restore 20% (`PUT` `{ "percentage": 20 }`), book 12 DELUXE (at ceiling).

14. `PUT` `{ "percentage": 0 }`. GET capacity → `available: 0` (not negative).

15. `GET /api/reservations/{reservationNumber}` for a booking from step 13 still returns **200** with the same body.

## Automated check

```bash
cd reservation-service
npm test
```

Jest should cover the allowance formula, 409-on-over-capacity, 0% still allowing published rooms, and non-negative availability after a tighter percentage. Live concurrent last-room behavior is Scenario B run twice in parallel (two curls at once); at most one **201**.

## Expected mapping

| Guest outcome | HTTP | Inventory increment |
|---------------|------|---------------------|
| Confirmed     | 201  | yes                 |
| Over ceiling  | 409  | no                  |
| Unknown hotel/type | 404 | no              |

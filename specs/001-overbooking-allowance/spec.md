# Feature Specification: Controlled Overbooking Allowance

**Feature Branch**: `001-overbooking-allowance`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Revenue Management wants hotels to accept a limited number of reservations above published room inventory (around 20% extra) to offset expected no-shows. Booking must have a hard ceiling so properties cannot sell unlimited rooms. A confirmed reservation must never later be withdrawn because no room is actually available. Desired live before the holiday booking rush."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Accept bookings into the overbooking buffer (Priority: P1)

A guest requests a stay at a property whose published rooms of that type are already fully reserved. Expected no-shows mean some of those rooms will still go unused. If the extra booking still fits within the overbooking allowance (20% above published rooms, counted as whole rooms), the guest receives a confirmed reservation — the same confirmation they would get for any other accepted booking.

**Why this priority**: This is the revenue outcome Revenue Management asked for. Without it, rooms that no-shows would have left empty continue to go unused, and competitors who already overbook keep the occupancy advantage.

**Independent Test**: For a property and room type with published inventory already fully reserved but still inside the 20% buffer, submit a booking that fits in the remaining buffer and confirm it is accepted with a reservation number.

**Acceptance Scenarios**:

1. **Given** a room type with 10 published rooms and a 20% allowance (2 extra rooms permitted), and 10 rooms already reserved, **When** a guest books 1 more room of that type, **Then** the booking is confirmed.
2. **Given** a room type with 10 published rooms and 11 already reserved (1 of 2 extra rooms used), **When** a guest books 1 more room, **Then** the booking is confirmed.
3. **Given** a room type whose published count is not yet fully reserved, **When** a guest books within published inventory, **Then** the booking is confirmed exactly as it is today.

---

### User Story 2 - Stop selling once the ceiling is reached (Priority: P1)

A guest requests a stay that would push accepted reservations past the overbooking ceiling for that property and room type. The booking is refused before any confirmation is issued. The guest is told the stay is not available. No reservation is created.

**Why this priority**: Revenue Management was explicit that booking must not continue forever. The ceiling is what keeps bounded overbooking from becoming unlimited selling, and it is the control that prevents later "we do not actually have a room" callbacks.

**Independent Test**: For a property and room type already at its ceiling, submit a further booking and confirm it is refused with no reservation created.

**Acceptance Scenarios**:

1. **Given** a room type at its full allowed count (published rooms plus whole extra rooms from the 20% allowance), **When** a guest requests one more room, **Then** the request is refused and no confirmation is issued.
2. **Given** a room type with 1 remaining room under the ceiling, **When** a guest requests 2 rooms, **Then** the entire request is refused (the system does not confirm a partial stay).
3. **Given** two guests trying to take the last remaining room under the ceiling at the same time, **When** both requests are submitted, **Then** at most one is confirmed and the other is refused.

---

### User Story 3 - A confirmation is a promise (Priority: P2)

A guest who already has a confirmed reservation is never contacted later to be told the hotel cannot honor it because of overbooking. Contact-center staff do not have to walk a guest or reverse a confirmation that this feature caused. If a stay cannot be honored, the system refuses it up front instead of confirming and reversing.

**Why this priority**: Contact center reported confirmed guests being called back later. Revenue Management stated that must never happen with this feature. Trust and operational cost sit behind occupancy gains.

**Independent Test**: After a booking is confirmed, reduce remaining availability (including by lowering how much overbooking is still allowed) and verify the existing confirmation remains valid and is not withdrawn.

**Acceptance Scenarios**:

1. **Given** a guest already holds a confirmed reservation, **When** later bookings fill the remaining allowance, **Then** the original confirmation stays confirmed.
2. **Given** a guest already holds a confirmed reservation, **When** staff or Revenue Management later tighten the allowance, **Then** the original confirmation is not cancelled or marked unavailable.
3. **Given** a booking request that would exceed the ceiling, **When** the system refuses it, **Then** the guest never receives a confirmation that would later need to be taken back.

---

### Edge Cases

- Published inventory is small enough that 20% is less than one whole extra room (for example 4 published rooms → 0.8 extra). No extra room is granted; guests can still book up to the published count.
- A request asks for zero rooms, a negative number of rooms, or an unknown property or room type. The request is not confirmed.
- The allowance is later reduced after some extra rooms have already been sold. Existing confirmations stay valid. New bookings are refused until reserved rooms fall back under the new ceiling. Remaining availability is never shown as a negative number.
- A multi-room request that only partly fits under the ceiling is refused in full, not split.
- Stay dates are treated with the same allowance as any other date for this release (no date-specific caps or holiday blackouts).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST allow reservations above a property's published room count, up to a bounded overbooking allowance of 20% extra rooms.
- **FR-002**: The allowance MUST be applied per property and per room type. Extra rooms for one type MUST NOT be used to overbook a different type, and properties MUST NOT share allowance with each other.
- **FR-003**: Extra rooms from the 20% MUST be whole rooms only. Any fractional extra room MUST be dropped (for 10 published rooms, 2 extra rooms are allowed; for 4 published rooms, 0 extra rooms are allowed).
- **FR-004**: A booking request MUST be confirmed only when the requested rooms fit entirely under the remaining allowance (published rooms plus extra rooms, minus rooms already reserved).
- **FR-005**: A booking request that would exceed the ceiling MUST be refused before a confirmation is issued. The system MUST NOT confirm first and reverse later.
- **FR-006**: The system MUST refuse the entire request when it does not fully fit. It MUST NOT confirm a smaller number of rooms than the guest asked for.
- **FR-007**: Once a reservation is confirmed, the system MUST keep that confirmation even if later demand, competing requests, or a tighter allowance would not have allowed it as a new booking.
- **FR-008**: Guests MUST receive a clear outcome for every booking attempt: either a confirmed reservation, or a not-available refusal with no reservation created.
- **FR-009**: When the allowance is 0% extra, guests MUST still be able to book up to the published room count. Zero extra does not mean zero bookings.
- **FR-010**: Staff MUST be able to reconstruct why a given booking was accepted or refused (published count, already reserved count, extra rooms allowed, rooms requested, and the decision).

### Key Entities

- **Property**: A hotel that publishes room inventory and accepts reservations.
- **Room Type**: A category of rooms at a property (for example deluxe or standard). Inventory, reserved count, and the overbooking ceiling are tracked independently for each type at each property.
- **Published Inventory**: The official number of rooms of a type that the property says it has.
- **Overbooking Allowance**: The extra rooms permitted above published inventory. For this release the allowance is 20%, converted to whole extra rooms by dropping any fraction.
- **Reservation**: A confirmed stay for a guest at a property and room type. A reservation number is the guest-facing proof that the stay is honored.
- **Booking Request**: A guest attempt to reserve one or more rooms. It becomes a reservation only if it fits under the ceiling.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Properties can confirm reservations up to 20% above published rooms of a given type (after dropping fractional extra rooms), so expected no-shows no longer leave those rooms unsold.
- **SC-002**: 100% of booking attempts that would exceed the ceiling are refused before a confirmation is issued. No guest in that situation receives a reservation number.
- **SC-003**: Zero confirmed guests are later told that no room is available as a result of this overbooking feature (contact-center "we have to call them back" cases attributable to this change drop to none).
- **SC-004**: Guests who are within the ceiling complete booking in a single attempt, with no extra steps compared with booking under published inventory today.
- **SC-005**: When two guests compete for the last remaining room under the ceiling, at most one confirmation is issued; the other guest is refused rather than both being confirmed.
- **SC-006**: Revenue Management can explain, for any accepted or refused booking, whether it was inside or outside the 20% ceiling using the recorded decision details.

## Assumptions

- Inventory continues to be counted per property and room type, matching how reservations are already taken today. The 20% ceiling follows that same split rather than a single property-wide pool. Revenue Management asked whether the line was per room type or per property; this spec uses per property **and** room type because a king cannot substitute for a double without a separate operational process, which is out of scope.
- 20% extra is the allowance for every property in this release. Per-property or seasonal percentages, blackout dates, and holiday-specific caps are out of scope unless Revenue Management later asks for them.
- Fractional extra rooms are dropped so the ceiling never exceeds the stated 20%. Revenue Management asked whether the math should round up or down; this spec drops the fraction (never grants a whole extra room unless 20% is at least one full room).
- "Never call a confirmed guest back" applies to failures caused by this overbooking rule (confirming past the ceiling, or reversing a confirmation). It does not cover unrelated disruptions such as maintenance outages or force majeure.
- Existing booking channels that already create reservations continue to do so; this feature changes the capacity rule those channels must honor, not the guest-facing booking steps themselves.
- Published room counts remain the source of "how many rooms the hotel says it has." This feature does not change how published counts are set.
- A 0% allowance means "no extra rooms," not "no bookings."
- Timeline (before the holiday booking rush) is a delivery goal, not a change to the booking rule itself.

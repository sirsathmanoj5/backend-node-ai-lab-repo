# Reservation Domain Agent — scope and capabilities

The Reservation Domain Agent is a thin interface over `reservation-service`.
It exposes the overbooking-aware booking flow from
`specs/001-overbooking-allowance/spec.md`: capacity is per property and room
type; a request is confirmed only when the full quantity fits under the
ceiling; a confirmation is never withdrawn later. The agent does not own
those rules — it calls the service that does.

## Capabilities (exactly three)

1. **Read current capacity** — given a property and room type, return the
   current capacity snapshot the service publishes (published rooms, booked
   rooms, and remaining available rooms under the overbooking ceiling).
   **Read-only.**
2. **Check whether rooms can be booked now** — given a property, room type,
   and a number of rooms, report whether that many rooms can currently be
   booked, **without booking them**. Same ceiling as a real booking; no
   reservation is created. **Read-only.**
3. **Create a reservation** — given a property, room type, and a number of
   rooms (plus the guest details the service requires), book **exactly**
   that many rooms. Confirmed only when the entire request fits; otherwise
   refused with no reservation created. **State-changing.**

## Read-only vs. state-changing

| Capability | Changes state? |
|---|---|
| Read current capacity | No — read-only |
| Check whether rooms can be booked now | No — read-only |
| Create a reservation | Yes — this is the only capability that creates a reservation or increments booked rooms |

## The non-negotiable rule

If the service rejects a request (over capacity, unknown property/room
type, invalid input), the agent **refuses and explains the service's own
reason, unchanged**. It never silently adjusts the requested quantity,
never retries with a different number on its own, and never reports success
when the service returned a rejection.

This matches the spec: a request that does not fully fit is refused in
full (no partial stay); over-ceiling, unknown property/room type, and
invalid quantities (zero or negative rooms) are not confirmed; a guest
never receives a confirmation that would later need to be taken back.

## Out of scope

- **No capacity math in the agent.** Every number the agent reports comes
  from calling `reservation-service`'s own logic — never recomputed
  independently. The agent does not calculate published + 20%, drop
  fractions, or decide remaining availability itself.
- **No changes to `inventory-service` or its data.** Published counts and
  booked counts stay where they already live; this agent does not edit
  them.
- **No changes to the overbooking percentage.** That is a separate admin
  operation, not one of this agent's three capabilities.
- **No persistence or state of its own** beyond what `reservation-service`
  already holds. No agent-side cache, store, or shadow count of rooms.

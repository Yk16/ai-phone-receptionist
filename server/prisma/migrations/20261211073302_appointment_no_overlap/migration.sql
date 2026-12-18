-- Hand-written migration: database-level protection against double bookings.
--
-- Application checks alone are racy: two concurrent requests can both see a
-- free slot and both insert. This exclusion constraint makes overlapping
-- *active* appointments for the same business impossible, no matter what the
-- application does.
--
-- `btree_gist` lets a GiST index combine the equality operator on a scalar
-- column ("businessId") with the range overlap operator on tstzrange.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_no_overlap_per_business"
EXCLUDE USING gist (
  "businessId" WITH =,
  tstzrange("startTime", "endTime", '[)') WITH &&
)
WHERE ("status" IN ('PENDING', 'CONFIRMED', 'RESCHEDULED'));

-- An appointment must end after it starts; an inverted range would silently
-- break availability calculations.
ALTER TABLE "Appointment"
ADD CONSTRAINT "Appointment_end_after_start_check"
CHECK ("endTime" > "startTime");

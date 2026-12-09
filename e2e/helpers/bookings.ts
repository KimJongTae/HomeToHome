import pg from "pg";

/**
 * Moves a booking to AWAITING_PAYMENT directly in the test DB, as a host approval would.
 * `deadlineOffsetMs` is relative to the DB clock; negative values make a payment deadline
 * that has already passed while the row still says AWAITING_PAYMENT (lazy expiry).
 */
export async function setAwaitingPayment(bookingId: string, deadlineOffsetMs: number): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    // Columns are timestamp without time zone holding UTC.
    const { rowCount } = await client.query(
      `UPDATE "Booking"
         SET status = 'AWAITING_PAYMENT',
             "paymentDeadline" = (now() AT TIME ZONE 'UTC') + ($2::bigint * interval '1 millisecond'),
             "statusChangedAt" = (now() AT TIME ZONE 'UTC'),
             "updatedAt" = (now() AT TIME ZONE 'UTC')
       WHERE id = $1 AND status = 'REQUESTED'`,
      [bookingId, deadlineOffsetMs],
    );
    if (rowCount !== 1) throw new Error(`Booking ${bookingId} is not REQUESTED`);
  } finally {
    await client.end();
  }
}

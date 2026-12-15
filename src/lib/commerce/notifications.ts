import "server-only"
import { database, rows } from "./db"

type Message = { to: string; subject: string; text: string }

export async function deliverNotifications() {
  const key = process.env.RESEND_API_KEY
  const from = process.env.STALUX_FROM_EMAIL
  // Keep notifications in the outbox without claiming them until a sender is connected.
  if (!key?.trim() || !from?.trim()) return []
  const jobs = await rows<{ id: string; payload: Message }>(`
    update commerce.outbox set available_at=now()+interval '5 minutes',attempts=attempts+1
    where id in (select id from commerce.outbox where sent_at is null and available_at<=now()
      order by available_at limit 20 for update skip locked) returning id,payload`)
  return Promise.allSettled(
    jobs.map(async ({ id, payload }) => {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "Idempotency-Key": id,
        },
        body: JSON.stringify({ from, ...payload }),
      })
      if (!response.ok)
        throw new Error(`Email provider returned HTTP ${response.status}`)
      await database().query(
        "update commerce.outbox set sent_at=now() where id=$1",
        [id]
      )
    })
  )
}

# Payment and cancellation: scenarios to decide

Status: **open, for discussion**. Written 4 Dec 2026.

## Context

Phase 1 payment tracking records whether the clinic received the consultation fee. It never blocks booking, printing or queue actions.

What exists today:

- Each appointment has `paymentStatus` (`unpaid` / `paid`), `paymentAmount` (the doctor's fee at the moment it was marked paid), `paymentMethod` (`cash` / `upi` / `card`), `paymentNote`, `paidBy` / `paidAt`, and `paymentEditedBy` / `paymentEditedAt`.
- `PATCH /appointments/:id/payment` works on **any** token status, cancelled and done included, so mistakes can be corrected.
- Marking a token **unpaid** clears everything: amount, method, note, who and when. **There is no history.**
- Queue `paymentSummary` rules:
  - `cashCollected` (all methods) **includes** paid tokens that were later cancelled.
  - `unpaidCount` **excludes** cancelled tokens.
- Who can mark payments is controlled per clinic by `paymentRoles`. By default that is manager, staff and doctor.
- A reschedule is currently a cancel followed by a new booking, so the new token starts as **Unpaid**.

What the screen does today: a cancelled token shows the same payment control as any other token. That means a **Mark paid** button when it's unpaid, and an editable **Paid** tag when it's paid. Nothing tells the desk that a cancelled token needs any action.

---

## Scenarios

### S1. Cancelled before paying
The patient books, doesn't pay, and the token is cancelled by the patient, the desk or the doctor.

- **Money:** none was taken, and none is owed.
- **Today:** a **Mark paid** button shows on a cancelled token. This confused people.
- **Proposal:** show a muted "—" in the table (tooltip: "No payment, cancelled"). Keep a **Record payment** link only in the Appointments detail panel, for corrections (see S6).
- **Open:** should the queue table allow corrections at all, or only Appointments?

### S2. Paid, then cancelled, and the patient gets the money back
The patient pays ₹200 in cash, then cancels. The desk returns the cash.

- **Money:** ₹200 came in and ₹200 went out. The net is 0.
- **Today:** the desk marks it unpaid, and Collected drops by ₹200. The record that it was ever paid and refunded is **lost**.
- **Risk:** a manager can't see who took the money or who gave it back. Two desks can't reconcile it if the cash drawer is short.
- **Proposal:** a proper **Refunded** state (see "Backend options" below).

### S3. Paid, then cancelled, and the clinic keeps the money
For example a late-cancellation fee or a no-show policy, or the patient says "keep it, I'll come another day".

- **Money:** ₹200 stays in the drawer.
- **Today:** it stays Paid, Collected includes it, and there's no reason recorded unless someone adds a note.
- **Proposal:** a note is required, or a reason is chosen: "Cancellation fee" or "Carried to another visit".
- **Open:** does any clinic actually charge cancellation fees, or is "keep" always "carry to another day" (S4)?

### S4. Paid, then the appointment moved to another day or doctor
The patient paid today, then the visit moves to tomorrow or to another doctor.

- **Money:** paid once, for one consultation that hasn't happened yet.
- **Today:** the old token is cancelled and Paid, and the new token is Unpaid. The desk must mark the old one unpaid and the new one paid by hand. That gives a risk of double counting, or of charging the patient twice.
- **Proposal options:**
  - a. **Manual (Phase 1):** a note on both tokens, e.g. "paid on token 01, 4 Dec".
  - b. **Transfer payment (backend):** moving the token carries `paymentStatus`, amount, method and `paidBy` to the new token, and the old one shows "Moved to token 05, 5 Dec".
- **Open:** if the new doctor's fee differs (₹200 → ₹300), who pays the ₹100 difference, and how is it recorded?

### S5. Cancelled by the clinic (doctor on leave, session closed)
The clinic cancels; the patient did nothing wrong.

- **Money:** if the patient paid, the clinic should refund in full or move the appointment (S2 or S4). Keeping it (S3) shouldn't be allowed.
- **Today:** the app doesn't show who cancelled next to the payment, so the desk can't tell this case from S3.
- **Proposal:** when the clinic cancels a paid token, always flag it as "refund or move". Also consider bulk handling: if a doctor's leave cancels 15 paid tokens, the desk needs a list of them.
- **Open:** does the backend know who cancelled? The cancelling role exists on appointments as `cancellerRole`.

### S6. Marked paid or unpaid by mistake on a cancelled token
Staff tap the wrong row.

- **Today:** fixing it works (the backend allows it). With no history, a wrong Paid followed by Unpaid leaves no trace.
- **Proposal:** keep corrections possible, but in one place (the Appointments detail panel) and with a confirm.

### S7. Patient cancels online after paying at the desk
The patient booked at the desk, paid cash, and later cancels from the patient app.

- **Money:** the clinic holds cash, and the patient isn't at the counter.
- **Today:** the token turns cancelled and Paid with no alert. The desk may never notice.
- **Proposal:** a "Refunds to settle" count, for example in Queue stats or on the Dashboard: paid and cancelled tokens with no decision yet.
- **Open:** do we notify the desk (bell or toast) when a paid token is cancelled from the app?

### S8. Done (consulted) but never marked paid
Not a cancellation, but related. The patient saw the doctor and left without paying, or the desk forgot.

- **Today:** shows Unpaid with **Mark paid**. Counted in Unpaid.
- **Proposal:** fine as it is. Consider an end-of-session "N consulted but unpaid" warning when ending the session.

### S9. Cancelled, then reopened or restored
Can a cancelled token come back? If it can, its payment should come back exactly as it was.

- **Open:** does the backend support un-cancelling at all? If not, this scenario doesn't apply.

---

## Screen behaviour (proposal)

| Token state | Payment cell in tables | Detail panel |
|---|---|---|
| Active, unpaid | **₹ Mark paid** button | Mark paid |
| Active, paid | `Paid · ₹200 · Cash ✎` | Edit / Mark unpaid |
| Cancelled, unpaid | "—" (muted) | Small **Record payment** link (correction) |
| Cancelled, paid, no decision | `Paid · ₹200 · Cash` + amber **Cancelled · refund?** | Refund / Keep (reason) / Move |
| Cancelled, paid, decided | `Refunded ₹200` or `Paid · kept (reason)` | History |
| Done, unpaid | **₹ Mark paid** button | Mark paid |

**At the moment of cancelling a paid token**, the cancel confirmation adds: *"This token is paid ₹200 (Cash). Refund the patient and mark it unpaid, or keep the payment."* Cancelling is never blocked.

---

## Backend options

### Option A: no backend change (Phase 1)
- Refund = **Mark unpaid**. Keeping the money = stay Paid + note.
- Pros: works today.
- Cons: no history of refunds, and Collected and the drawer only agree if the desk always follows the steps.

### Option B: Refunded status (recommended next step)
- `paymentStatus: 'unpaid' | 'paid' | 'refunded'`
- New fields: `refundedAt`, `refundedBy`, `refundNote`. The original `paidBy`, `paidAt`, amount and method are kept.
- `PATCH /appointments/:id/payment { paymentStatus: 'refunded', refundNote? }`, allowed only when the token is currently paid.
- `paymentSummary`: `cashCollected` is paid only (refunded excluded); add `refundedAmount` and `refundsPendingCount` (paid + cancelled with no decision).
- Appointments list filter: `?paymentStatus=refunded`.

### Option C: payment transfer on reschedule (later)
- Moving a token carries its payment to the new token and links the two (`movedFrom` / `movedTo`).
- Needs a decision on fee differences (S4).

### Option D: payment history (later)
- An append-only log per appointment: paid, edited, unpaid, refunded, moved, each with who and when.
- This would replace the single `paymentEditedBy` / `paymentEditedAt`.

---

## Questions to answer

1. Do any clinics keep the money on cancellation (cancellation fee), or is it always refund or move?
2. Should "cancelled by clinic" (doctor leave, closed session) force refund or move?
3. Who is allowed to record a refund: everyone in `paymentRoles`, or managers only?
4. Do we need Option B (Refunded) before clinics start using payments in earnest, or is Option A good enough for the first clinics?
5. Reschedule: transfer the payment automatically (Option C), or manually with notes for now?
6. When a patient cancels from the app after paying at the desk, how should the desk be told?
7. Should an end-of-session summary warn about consulted-but-unpaid and paid-but-cancelled tokens?
8. Can a cancelled token ever be restored (S9)?

## Suggested order

1. **Frontend only, now:** a "—" for cancelled + unpaid; the amber "Cancelled · refund?" tag; the line in the cancel confirmation. (S1, S2, S3, S7 become visible.)
2. **Backend:** Option B, the Refunded status, plus `refundsPendingCount`.
3. **Later:** Option C (payment transfer on reschedule) and Option D (history).

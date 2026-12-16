import type { MoveInfo, MoveLink, RescheduleErrorCode, RescheduleResult } from '../services/types'
import { formatRupees } from './payment'

const pad = (n: number | string) => String(n).padStart(2, '0')
const shortDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })

/** "Token 05, 15 Dec" */
export const moveLinkLabel = (l: Pick<MoveLink, 'tokenNumber' | 'appointmentDate'>) =>
  `Token ${pad(l.tokenNumber)}, ${shortDay(l.appointmentDate)}`

/** "Token 05, 15 Dec · Dr. Anu" */
export const moveLinkFull = (l: MoveLink) => `${moveLinkLabel(l)} · ${l.doctor.name}`

/**
 * Whether the Move action shows. The server must know about moves (movedTo is sent, even as null),
 * so the action stays hidden until the backend is deployed. Only waiting or skipped tokens, once.
 */
export const canMoveToken = (a: MoveInfo, tokenStatus: string | undefined) =>
  a.movedTo === null && (tokenStatus === 'pending' || tokenStatus === 'skipped')

export const isMovedOut = (a: MoveInfo | null | undefined) => !!a?.movedTo

/** Toast after a move: "Moved to Token 05 · 15 Dec · ₹200 carried" */
export const movedToast = (r: RescheduleResult) => {
  const a = r.appointment
  const head = `Moved to Token ${pad(a.tokenNumber)} · ${shortDay(a.appointmentDate)}`
  const p = r.payment
  if (!p.moved) return head
  // Fee went up: the credit isn't applied; the desk uses it from Mark paid and collects the rest
  if (p.amountDue > 0) return `${head} · ${formatRupees(p.amountDue)} more due, credit open`
  if (p.creditLeft > 0) return `${head} · paid by carried credit, ${formatRupees(p.creditLeft)} left open`
  return `${head} · payment carried`
}

type ApiErr = { response?: { status?: number; data?: { message?: string; code?: string; errors?: { message: string }[]; movedTo?: MoveLink; tokenNumber?: number } } }

export interface MoveError { code: RescheduleErrorCode | 'FEATURE_DISABLED' | null; message: string; movedTo?: MoveLink }

/** The server's message as it is, plus the code for logic */
export const parseMoveError = (err: unknown): MoveError => {
  const r = (err as ApiErr)?.response
  const d = r?.data
  if (!r) return { code: null, message: "Couldn't reach the server. Check your connection. Nothing was changed." }
  return {
    code: (d?.code as MoveError['code']) ?? null,
    message: d?.message ?? d?.errors?.map(e => e.message).join('. ') ?? "Couldn't move the token. Nothing was changed.",
    movedTo: d?.movedTo,
  }
}

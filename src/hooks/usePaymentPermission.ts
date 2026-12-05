import { useCallback, useEffect, useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { getPaymentSettings } from '../services/api'
import type { StaffRole } from '../services/types'

const ALL_ROLES: StaffRole[] = ['medical-center-manager', 'staff-member', 'doctor']

/**
 * Whether the signed-in role can mark tokens Paid / Unpaid. The clinic's list is fetched when
 * the screen opens; until it arrives (or if it fails) the backend default of all roles applies,
 * and the backend still rejects a role that isn't allowed with a 403.
 * Call it once per page and pass `canMark` down to the rows.
 */
export const usePaymentPermission = () => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  const role = activeContext?.role as StaffRole | undefined
  const [roles, setRoles] = useState<StaffRole[]>(ALL_ROLES)

  const refresh = useCallback(() => {
    if (!clinicId) return
    getPaymentSettings()
      .then(r => { if (r.success && Array.isArray(r.data?.paymentRoles)) setRoles(r.data.paymentRoles) })
      .catch(() => { /* keep the last known list */ })
  }, [clinicId])

  useEffect(() => { refresh() }, [refresh])

  return { canMark: !!role && roles.includes(role), refresh }
}

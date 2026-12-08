import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { useUnitStore } from '@/store/unitStore'
import { useCategoryStore } from '@/store/categoryStore'
import { useExpenseCategoryStore } from '@/store/expenseCategoryStore'
import { useUserStore } from '@/store/userStore'
import { useSettingsStore } from '@/store/settingsStore'
import { SHIFT_PERMISSIONS, useShiftStore } from '@/store/shiftStore'
import { useAuthStore } from '@/store/authStore'

/**
 * Fetches the small reference lists the app reads synchronously everywhere (units, categories,
 * users/roles, settings, the open shift), once per login.
 *
 * The large, ever-growing data (products, sales, inventory batches, purchases, expenses) is
 * deliberately NOT loaded here: every page that needs it fetches it on mount. Preloading it
 * downloaded the whole history at login and then again when the landing page opened, which on a
 * store with thousands of sales made sign-in take many seconds.
 */
export function AppBootstrap() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    // Some of these 403 for lower-privilege roles (e.g. a counter user can't list expenses) —
    // that's expected, the corresponding route is permission-gated anyway, so swallow per-call.
    Promise.all([
      useUnitStore.getState().fetchAll(),
      useCategoryStore.getState().fetchAll(),
      useExpenseCategoryStore.getState().fetchAll(),
      useUserStore.getState().fetchAll(),
      useSettingsStore.getState().fetch(),
      // Whether this user has a drawer open decides what the POS shows first.
      useAuthStore.getState().hasAnyPermission(SHIFT_PERMISSIONS) ? useShiftStore.getState().fetchCurrent() : Promise.resolve(),
    ].map((p) => p.catch(() => {}))).finally(() => {
      if (!cancelled) setReady(true)
      const storeName = useSettingsStore.getState().settings?.storeName
      if (storeName) document.title = `${storeName} — POS`
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!ready) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-app-bg text-sm text-ink-faint">
        Loading…
      </div>
    )
  }

  return <Outlet />
}

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Clock, LogOut, Monitor, UserCircle } from 'lucide-react'
import { NAV_ITEMS } from '@/components/layout/navConfig'
import { useAuthStore, useCurrentUser } from '@/store/authStore'
import { ProfileModal } from '@/components/layout/ProfileModal'
import { formatDate, formatTime } from '@/lib/format'
import { SHIFT_PERMISSIONS, useShiftStore } from '@/store/shiftStore'
import { Modal } from '@/components/common/Modal'
import { Button } from '@/components/common/Button'
import { shiftDuration } from '@/components/shifts/shiftFormat'

function currentTitle(pathname: string): string {
  const match = NAV_ITEMS.find((item) => (item.to === '/' ? pathname === '/' : pathname.startsWith(item.to)))
  return match?.label ?? 'Bakery POS'
}

export function TopBar() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, role } = useCurrentUser()
  const logout = useAuthStore((s) => s.logout)
  const [now, setNow] = useState(new Date())
  const [profileOpen, setProfileOpen] = useState(false)
  const [logoutPrompt, setLogoutPrompt] = useState(false)
  const shift = useShiftStore((s) => s.current)
  const shiftLoaded = useShiftStore((s) => s.loaded)
  const resetShift = useShiftStore((s) => s.reset)
  const canSell = useAuthStore((s) => s.hasAnyPermission(SHIFT_PERMISSIONS))

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  function handleLogout() {
    // Walking away from an open drawer is allowed (a break, or the next cashier closes it
    // with a manager), but it should never happen by accident.
    if (shift && !logoutPrompt) {
      setLogoutPrompt(true)
      return
    }
    setLogoutPrompt(false)
    logout()
    resetShift()
    navigate('/login')
  }

  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-panel px-4">
      <div className="text-[14px] font-semibold text-ink">{currentTitle(location.pathname)}</div>

      <div className="flex items-center gap-4 text-[12px] text-ink-soft">
        {canSell && shiftLoaded && (
          <button
            onClick={() => navigate('/my-shift')}
            title={shift ? 'View your shift report, cash in/out, close shift' : 'Start your shift'}
            className={
              shift
                ? 'flex items-center gap-1.5 rounded border border-success/30 bg-success-bg px-2 py-1 font-medium text-success hover:opacity-90'
                : 'flex items-center gap-1.5 rounded border border-warning/30 bg-warning-bg px-2 py-1 font-medium text-warning hover:opacity-90'
            }
          >
            <Clock size={13} />
            {shift ? `${shift.shift_no} · ${shift.counter} · ${shiftDuration(shift.opened_at)}` : 'No shift open'}
          </button>
        )}
        {!shift && user?.counter && (
          <span className="flex items-center gap-1.5 rounded border border-border bg-panel-alt px-2 py-1">
            <Monitor size={13} />
            {user.counter}
          </span>
        )}
        <button
          onClick={() => setProfileOpen(true)}
          className="flex items-center gap-1.5 rounded px-1.5 py-1 text-right leading-tight hover:bg-panel-alt"
          title="My Profile"
        >
          <UserCircle size={18} className="text-ink-faint" />
          <span>
            <div className="font-medium text-ink">{user?.name ?? 'Guest'}</div>
            <div className="text-[10.5px] text-ink-faint">{role?.name}</div>
          </span>
        </button>
        <div className="text-right leading-tight border-l border-border pl-4">
          <div className="font-medium text-ink tabular-nums">{formatTime(now)}</div>
          <div className="text-[10.5px] text-ink-faint">{formatDate(now.toISOString())}</div>
        </div>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 rounded border border-border-strong px-2.5 py-1.5 font-medium text-ink-soft hover:bg-panel-alt hover:text-danger"
        >
          <LogOut size={14} />
          Logout
        </button>
      </div>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
      <Modal
        open={logoutPrompt}
        title="Your shift is still open"
        subtitle={shift ? `${shift.shift_no} · ${shift.counter}` : undefined}
        onClose={() => setLogoutPrompt(false)}
        width="sm"
        footer={
          <>
            <Button variant="ghost" onClick={handleLogout}>
              Log out, keep shift open
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setLogoutPrompt(false)
                navigate('/my-shift')
              }}
            >
              Close shift &amp; hand over
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-soft">
          If you are finishing for the day, close your shift first: count the drawer and leave the handover for the next cashier.
          Log out without closing only for a short break — nobody else can use this counter until your shift is closed.
        </p>
      </Modal>
    </header>
  )
}

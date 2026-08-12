import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

import { BrandMark } from './Visuals.jsx';
import { Avatar, Badge, Button } from './UI.jsx';
import {
  IconBank, IconCalendar, IconChart, IconClock, IconGrid, IconLogout,
  IconMenu, IconSearch, IconSettings, IconUsers, IconWallet, IconX,
} from './Icons.jsx';
import { useAuth } from '../lib/auth.jsx';
import { useAsync } from '../lib/useAsync.js';
import { Banking, IS_DEMO, Reports } from '../lib/api.js';
import { titleCase } from '../lib/format.js';

const NAV = [
  {
    heading: 'Overview',
    items: [{ to: '/', label: 'Dashboard', icon: IconGrid, end: true }],
  },
  {
    heading: 'People',
    items: [
      { to: '/employees', label: 'Employees', icon: IconUsers },
      { to: '/timesheets', label: 'Time tracking', icon: IconClock },
      { to: '/schedule', label: 'Schedule', icon: IconCalendar, badge: 'timeOff' },
    ],
  },
  {
    heading: 'Money',
    items: [
      { to: '/payroll', label: 'Payroll', icon: IconWallet, badge: 'openRuns' },
      { to: '/banking', label: 'Banking', icon: IconBank },
      { to: '/reports', label: 'Reports', icon: IconChart },
    ],
  },
  {
    heading: 'Configure',
    items: [{ to: '/settings', label: 'Settings', icon: IconSettings }],
  },
];

const TITLES = {
  '/': 'Dashboard',
  '/employees': 'Employees',
  '/timesheets': 'Time tracking',
  '/schedule': 'Schedule',
  '/payroll': 'Payroll',
  '/banking': 'Banking',
  '/reports': 'Reports',
  '/settings': 'Settings',
  '/paystubs': 'Pay stub',
};

export default function Shell({ children }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const { data: dash } = useAsync(() => Reports.dashboard().catch(() => null), [location.pathname === '/']);
  const { data: provider } = useAsync(() => Banking.provider().catch(() => null), []);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  const counts = {
    timeOff: dash?.pendingTimeOff?.length ?? 0,
    openRuns: dash?.upcoming?.filter((r) => r.status !== 'paid').length ?? 0,
  };

  const title = TITLES[location.pathname]
    ?? TITLES[`/${location.pathname.split('/')[1]}`]
    ?? 'Aurum Payroll';

  return (
    <div className="shell">
      {menuOpen && <div className="sidebar-scrim" onClick={() => setMenuOpen(false)} />}

      <aside className="sidebar" data-open={menuOpen}>
        <div className="brand">
          <div className="brand__mark"><BrandMark /></div>
          <div className="col" style={{ lineHeight: 1.2 }}>
            <span className="brand__name">Aurum</span>
            <span className="brand__tag">Payroll</span>
          </div>
          <button
            className="btn btn--ghost btn--icon menu-btn"
            style={{ marginLeft: 'auto' }}
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            <IconX size={17} />
          </button>
        </div>

        <nav className="nav">
          {NAV.map((group) => (
            <div className="nav__group" key={group.heading}>
              <div className="nav__heading">{group.heading}</div>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav__item${isActive ? ' is-active' : ''}`}
                  style={{ marginBottom: 2 }}
                >
                  <item.icon size={17} />
                  {item.label}
                  {item.badge && counts[item.badge] > 0 && (
                    <span className="nav__count">{counts[item.badge]}</span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar__foot">
          {provider && !provider.live && (
            <div
              className="banner banner--warn"
              style={{ marginBottom: 10, padding: '9px 11px', fontSize: '0.73rem' }}
            >
              <div>
                <strong>Sandbox mode</strong>
                <div style={{ marginTop: 1, opacity: 0.85 }}>Payments are simulated.</div>
              </div>
            </div>
          )}

          <button className="user-chip" onClick={() => navigate('/settings')}>
            <Avatar name={user?.full_name} seed={user?.avatar_seed} size="sm" />
            <div className="col grow" style={{ minWidth: 0, alignItems: 'flex-start' }}>
              <span className="small truncate" style={{ fontWeight: 580 }}>{user?.full_name}</span>
              <span className="tiny dim truncate">{titleCase(user?.role)}</span>
            </div>
          </button>

          <Button
            variant="ghost" size="sm" icon={IconLogout}
            className="btn--block"
            style={{ marginTop: 6, justifyContent: 'flex-start' }}
            onClick={logout}
          >
            Sign out
          </Button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            className="btn btn--ghost btn--icon menu-btn"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
          >
            <IconMenu size={19} />
          </button>

          <div className="col">
            <span className="topbar__title">{title}</span>
          </div>

          <div className="grow" />

          <div className="search" style={{ maxWidth: 260 }}>
            <span className="search__icon"><IconSearch size={15} /></span>
            <input
              className="input"
              placeholder="Search employees…"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.currentTarget.value.trim()) {
                  navigate(`/employees?q=${encodeURIComponent(e.currentTarget.value.trim())}`);
                  e.currentTarget.value = '';
                }
              }}
            />
          </div>

          {IS_DEMO && <Badge variant="info" dot>Read-only preview</Badge>}

          {provider && (
            <Badge variant={provider.live ? 'ok' : 'warn'} dot live={provider.live}>
              {provider.live ? 'Live ACH' : 'Sandbox'}
            </Badge>
          )}
        </header>

        {children}
      </div>
    </div>
  );
}

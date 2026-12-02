import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { FiChevronDown, FiSliders } from 'react-icons/fi';
import './dashboard-tabs.css';

export type DashboardTab = readonly [id: string, label: string];
type TabPreferences = { hidden: string[]; compact: boolean };

export function useDashboardTab(tabs: readonly DashboardTab[], parameter = 'tab') {
  const [search, setSearch] = useSearchParams();
  return {
    tab: tabs.find(([id]) => id === search.get(parameter))?.[0] ?? tabs[0][0],
    show: (id: string) =>
      setSearch((current) => {
        const next = new URLSearchParams(current);
        next.set(parameter, id);
        return next;
      }),
  };
}

const defaults: TabPreferences = { hidden: [], compact: false };

function readPreferences(key: string): TabPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (value && Array.isArray(value.hidden)) {
      return {
        hidden: value.hidden.filter((id: unknown) => typeof id === 'string'),
        compact: value.compact === true,
      };
    }
  } catch {
    // Preferences are optional when storage is unavailable.
  }
  return defaults;
}

export default function DashboardTabs({
  tabs,
  selected,
  label,
  parameter = 'tab',
}: {
  tabs: readonly DashboardTab[];
  selected: string;
  label: string;
  parameter?: string;
}) {
  const { pathname, search, hash } = useLocation();
  const storageKey = `hardware-tester.tabs:${pathname}:${parameter}`;
  const [saved, setSaved] = useState(() => ({
    key: storageKey,
    value: readPreferences(storageKey),
  }));
  const prefs = saved.key === storageKey ? saved.value : readPreferences(storageKey);
  const [fit, setFit] = useState<string[]>();
  const row = useRef<HTMLDivElement>(null);
  const sizing = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const pinned = tabs.filter(([id]) => !prefs.hidden.includes(id));
  const layoutKey = JSON.stringify([tabs, prefs]);

  useLayoutEffect(() => {
    const strip = row.current;
    const sample = sizing.current;
    if (!strip || !sample) return;
    const measure = () => {
      const shown = Array.from(sample.querySelectorAll<HTMLElement>('[data-pinned="true"]'));
      const gap = parseFloat(getComputedStyle(strip).columnGap) || 0;
      const measured = shown.map((item) => ({
        id: item.dataset.tab!,
        width: Math.ceil(item.getBoundingClientRect().width),
      }));
      const moreWidth = Math.ceil(sample.lastElementChild?.getBoundingClientRect().width ?? 0);
      const total = measured.reduce((sum, item) => sum + item.width + gap, -gap);
      const available = strip.clientWidth;
      const needsMore = shown.length !== sample.childElementCount - 1 || total > available;
      let budget = available - (needsMore ? moreWidth + gap : 0);
      const visible: string[] = [];
      for (const { id, width } of measured) {
        if (width > budget) continue;
        visible.push(id);
        budget -= width + gap;
      }
      setFit((previous) => (previous?.join(',') === visible.join(',') ? previous : visible));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    Array.from(sample.children).forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [layoutKey]);

  const top = pinned.filter(([id]) => !fit || fit.includes(id));
  const overflow = tabs.filter(([id]) => !top.some(([shown]) => shown === id));

  function save(value: TabPreferences) {
    setSaved({ key: storageKey, value });
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // Keep the edits for this visit when storage is unavailable.
    }
  }

  function tabLink([id, title]: DashboardTab) {
    const query = new URLSearchParams(search);
    query.set(parameter, id);
    return (
      <Link
        key={id}
        className="dashboard-tab"
        to={{ pathname, search: `?${query}`, hash }}
        aria-current={id === selected ? 'page' : undefined}
        onClick={() => {
          if (more.current) more.current.open = false;
        }}
      >
        {title}
      </Link>
    );
  }

  return (
    <nav className={`dashboard-tabs${prefs.compact ? ' compact' : ''}`} aria-label={label}>
      <div className="dashboard-tab-row" ref={row}>
        {top.map(tabLink)}
        {overflow.length > 0 && (
          <details className="dashboard-tab-menu" ref={more}>
            <summary
              className="dashboard-tab"
              data-selected={overflow.some(([id]) => id === selected)}
            >
              More <FiChevronDown aria-hidden="true" />
            </summary>
            <div className="dashboard-tab-popover">{overflow.map(tabLink)}</div>
          </details>
        )}
      </div>
      <details className="dashboard-tab-menu">
        <summary className="dashboard-tab">
          <FiSliders aria-hidden="true" /> Edit tabs
        </summary>
        <div className="dashboard-tab-popover dashboard-tab-preferences">
          <strong>Show in top row</strong>
          <small>Unchecked tabs and tabs that run out of room appear under More.</small>
          {tabs.map(([id, title]) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={!prefs.hidden.includes(id)}
                onChange={(event) =>
                  save({
                    ...prefs,
                    hidden: event.target.checked
                      ? prefs.hidden.filter((hidden) => hidden !== id)
                      : [...prefs.hidden, id],
                  })
                }
              />
              {title}
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              checked={prefs.compact}
              onChange={(event) => save({ ...prefs, compact: event.target.checked })}
            />
            Compact spacing
          </label>
          <button type="button" className="text-button" onClick={() => save(defaults)}>
            Restore default tabs
          </button>
        </div>
      </details>
      <div className="dashboard-tab-sizing" ref={sizing} aria-hidden="true">
        {tabs.map(([id, title]) => (
          <span
            className="dashboard-tab"
            key={id}
            data-tab={id}
            data-pinned={!prefs.hidden.includes(id)}
          >
            {title}
          </span>
        ))}
        <span className="dashboard-tab">
          More <FiChevronDown />
        </span>
      </div>
    </nav>
  );
}

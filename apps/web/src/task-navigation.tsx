import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { navigation, navigationContext } from "./navigation";
import { useI18n } from "./i18n/provider";

const expandedStorageKey = "stocksense.navigation.expanded.v1";

function readExpandedGroups(): Record<string, boolean> {
  const groups = Object.fromEntries(navigation.filter(({ tasks }) => tasks.length > 0).map(({ path }) => [path, true]));
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(expandedStorageKey) ?? "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      for (const path of Object.keys(groups)) {
        const value = (saved as Record<string, unknown>)[path];
        if (typeof value === "boolean") groups[path] = value;
      }
    }
  } catch { /* Missing or unavailable preferences leave every group open. */ }
  return groups;
}

export function TaskNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { area: active } = navigationContext(pathname);
  const [expanded, setExpanded] = useState(readExpandedGroups);
  useEffect(() => {
    try { localStorage.setItem(expandedStorageKey, JSON.stringify(expanded)); }
    catch { /* Navigation remains usable when browser storage is blocked or full. */ }
  }, [expanded]);
  return <nav aria-label={t("Primary navigation")} className="task-navigation">{navigation.filter(({ path }) => path !== "/settings").map(({ path, label, icon: Icon, tasks }) => {
    if (!tasks.length) return <NavLink key={path} to={path} onClick={onNavigate}><Icon aria-hidden="true" size={19} />{t(label)}</NavLink>;
    const open = expanded[path] ?? true;
    const id = `navigation-${path.slice(1)}`;
    return <div className="navigation-group" key={path}>
      <button type="button" className={active?.path === path ? "navigation-toggle current" : "navigation-toggle"} aria-expanded={open} aria-controls={id} onClick={() => setExpanded((previous) => ({ ...previous, [path]: !(previous[path] ?? true) }))}>
        <Icon aria-hidden="true" size={19} /><span>{t(label)}</span><ChevronDown aria-hidden="true" size={16} className={open ? "expanded" : ""} />
      </button>
      <div id={id} className="navigation-children" hidden={!open}>{tasks.filter((entry) => !entry.hidden).map((entry) => <NavLink key={entry.path} to={entry.path} onClick={onNavigate}>{t(entry.label)}</NavLink>)}</div>
    </div>;
  })}</nav>;
}

export function RouteContext() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { area, task } = navigationContext(pathname);
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current !== pathname) {
      previous.current = pathname;
      const focusHeading = () => { const heading = document.querySelector<HTMLElement>("main h1"); if (!heading) return false; heading.focus(); heading.scrollIntoView?.({ block: "start" }); return true; };
      if (focusHeading()) return;
      const observer = new MutationObserver(() => { if (focusHeading()) observer.disconnect(); });
      observer.observe(document.getElementById("main") ?? document.body, { childList: true, subtree: true });
      return () => observer.disconnect();
    }
  }, [pathname]);
  if (!area) return null;
  return <nav className="breadcrumbs" aria-label={t("Breadcrumb")}>
    {task ? <Link to={area.path}>{t(area.label)}</Link> : <span aria-current="page">{t(area.label)}</span>}
    {task && <><ChevronRight aria-hidden="true" size={16} /><span aria-current="page">{t(task.label)}</span></>}
  </nav>;
}

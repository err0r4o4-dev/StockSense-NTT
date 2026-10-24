import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, House } from "lucide-react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { navigation, navigationContext } from "./navigation";
import { useI18n } from "./i18n/provider";

export function TaskNavigation({ onNavigate }: { onNavigate: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { area: active } = navigationContext(pathname);
  const [expanded, setExpanded] = useState<Record<string, { open: boolean; pathname: string }>>({});
  // Reopen the active group on navigation; an explicit click may still collapse it.
  return <nav aria-label={t("Primary navigation")} className="task-navigation">{navigation.map(({ path, label, icon: Icon, tasks }) => {
    if (!tasks.length) return <NavLink key={path} to={path} onClick={onNavigate}><Icon aria-hidden="true" size={19} />{t(label)}</NavLink>;
    const choice = expanded[path];
    const open = active?.path === path && choice?.pathname !== pathname ? true : choice?.open ?? active?.path === path;
    const id = `navigation-${path.slice(1)}`;
    return <div className="navigation-group" key={path}>
      <button type="button" className={active?.path === path ? "navigation-toggle current" : "navigation-toggle"} aria-expanded={open} aria-controls={id} onClick={() => setExpanded((previous) => ({ ...previous, [path]: { open: !open, pathname } }))}>
        <Icon aria-hidden="true" size={19} /><span>{t(label)}</span><ChevronDown aria-hidden="true" size={16} className={open ? "expanded" : ""} />
      </button>
      <div id={id} className="navigation-children" hidden={!open}>{tasks.map((entry) => <NavLink key={entry.path} to={entry.path} onClick={onNavigate}>{t(entry.label)}</NavLink>)}</div>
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
    <Link to="/dashboard" aria-label={t("Go to dashboard")}><House aria-hidden="true" size={21} /></Link>
    <ChevronRight aria-hidden="true" size={16} />
    <span aria-current={task ? undefined : "page"}>{t(area.label)}</span>
    {task && <><ChevronRight aria-hidden="true" size={16} /><span aria-current="page">{t(task.label)}</span></>}
  </nav>;
}

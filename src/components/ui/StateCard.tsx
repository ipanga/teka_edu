import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Full-page state (confirmation, expired link, logged out...), as in the prototype. */
export function StateCard({
  kind = "",
  icon,
  title,
  children,
  actions,
}: {
  kind?: "" | "warn" | "bad";
  icon: IconName;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="auth-wrap">
      <div className={`card state-card ${kind}`.trim()}>
        <span className="icon-wrap">
          <Icon name={icon} />
        </span>
        <h1 tabIndex={-1}>{title}</h1>
        {children}
        {actions ? <div className="row">{actions}</div> : null}
      </div>
    </div>
  );
}

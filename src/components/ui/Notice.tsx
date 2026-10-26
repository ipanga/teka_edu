import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function Notice({
  tone = "sage",
  icon = "info",
  role,
  children,
}: {
  tone?: "sage" | "ochre" | "danger";
  icon?: IconName;
  role?: "status" | "alert" | "note";
  children: ReactNode;
}) {
  const cls = tone === "sage" ? "notice" : `notice notice-${tone}`;
  return (
    <div className={cls} role={role}>
      <Icon name={icon} />
      <div className="notice-body">{children}</div>
    </div>
  );
}

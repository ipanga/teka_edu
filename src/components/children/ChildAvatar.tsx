/** Initial + level mark (Phase 2B avatar). Decorative: the name is always next to it. */
export function ChildAvatar({ name, level, archived, size }: { name: string; level: "PS" | "GS" | null; archived?: boolean; size?: "lg" | "xs" }) {
  const initial = (Array.from(name)[0] ?? "?").toLocaleUpperCase("fr-FR");
  const cls = ["avatar", size ? `avatar-${size}` : "", archived ? "archived" : level === "GS" ? "gs" : ""].filter(Boolean).join(" ");
  return (
    <span className={cls} aria-hidden="true">
      {initial}
      {level && size !== "xs" ? <span className={`lvl-mark ${level === "GS" ? "lvl-gs" : "lvl-ps"}`} /> : null}
    </span>
  );
}

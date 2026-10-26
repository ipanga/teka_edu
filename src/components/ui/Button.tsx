import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "quiet" | "danger";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: "md" | "lg";
  /** Loading: the button is disabled, announces itself busy and shows `loadingLabel`. */
  loading?: boolean;
  loadingLabel?: string;
  children: ReactNode;
};

export function buttonClass(variant: Variant = "primary", size: "md" | "lg" = "md", extra?: string): string {
  return ["btn", `btn-${variant}`, size === "lg" ? "btn-lg" : "", extra ?? ""].filter(Boolean).join(" ");
}

export function Button({ variant = "primary", size = "md", loading = false, loadingLabel, className, children, type = "button", disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? (
        <>
          <span className="spinner" aria-hidden="true" />
          <span>{loadingLabel ?? children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

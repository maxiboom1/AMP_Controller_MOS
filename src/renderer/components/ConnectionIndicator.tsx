import type { ReactElement } from "react";
import { classNames } from "../utils.js";

export function ConnectionIndicator({
  label,
  state,
  title
}: {
  label: string;
  state: "ok" | "error" | "pending" | "disabled";
  title: string;
}): ReactElement {
  return (
    <span className={classNames("footer-indicator", state)} title={title}>
      <span className="indicator-dot" aria-hidden="true" />
      {label}
    </span>
  );
}

import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { components, describe, track } from "../journey/journey";

/** A view that throws while rendering shows a line instead of blanking the whole window, sidebar included; the crash
 * and the components it went through reach the log (RF-67). Each window's root has one too. */
export class ViewBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(error);
    track(`view crashed: ${describe(error)} in ${components(info.componentStack)}`, "error");
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? <Failed />) : this.props.children;
  }
}

function Failed() {
  const { t } = useTranslation();
  return (
    <p className="view view-message" role="alert">
      {t("window.viewCrashed")}
    </p>
  );
}

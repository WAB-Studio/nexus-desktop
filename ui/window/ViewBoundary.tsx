import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** A view that throws while rendering shows a line instead of blanking the whole window, sidebar included. */
export class ViewBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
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

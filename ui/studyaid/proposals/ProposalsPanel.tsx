import sparkleIcon from "@fluentui/svg-icons/icons/sparkle_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Icon } from "../../common/Icon";
import { Steps } from "../chat/Steps";
import { useDesigner } from "../designer/useDesigner";
import { designerLink } from "../lib/roadmap";
import "./proposals.css";

/** What the course designer prepares, step by step, or the change of the syllabus it left, which is read and applied
 * beside the roadmap. */
export function ProposalsPanel() {
  const { t } = useTranslation("settings");
  const { state, turn, busy } = useDesigner();
  // For a turn on another computer whose conversation has no time yet.
  const [shownAt] = useState(() => Date.now());
  if (busy)
    return (
      <section aria-label={t("proposals.designer")} className="panel home-proposal pop">
        <h2>{t("proposals.preparing")}</h2>
        <Steps
          steps={turn?.steps ?? []}
          startedAt={turn?.startedAt ?? (Date.parse(state.data?.transcript.at(-1)?.ts ?? "") || shownAt)}
          replying={false}
        />
      </section>
    );
  const proposal = state.data?.proposal;
  if (!proposal || proposal.stale) return null;
  return (
    <section aria-label={t("notifications.label.syllabus_proposal")} className="panel home-proposal home-proposal-ready pop">
      <Icon svg={sparkleIcon} />
      <div className="item-text">
        <h2>{proposal.summary}</h2>
        <p className="item-meta">{t("proposals.changes", { count: proposal.diff.changes.length })}</p>
      </div>
      <Link className="button button-small" to={designerLink()}>
        {t("proposals.review")}
      </Link>
    </section>
  );
}

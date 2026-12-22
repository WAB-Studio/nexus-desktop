import chatIcon from "@fluentui/svg-icons/icons/chat_20_regular.svg?raw";
import reviewIcon from "@fluentui/svg-icons/icons/search_info_20_regular.svg?raw";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { Button, Spinner } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { SplitPanes } from "../../common/SplitPanes";
import { TabPanel, Tabs } from "../../common/Tabs";
import { CurriculumView } from "../curriculum/CurriculumView";
import { DesignerPanel } from "../designer/DesignerPanel";
import { ProgramsView } from "./ProgramsView";
import "./roadmap.css";
import { useDesignerPanel } from "./useDesignerPanel";

const VIEWS = "roadmap-views";
const DESIGNER = "roadmap-designer";

/** The roadmap: the programs as maps or the syllabus as a list, and the course designer beside either. The address keeps
 * the view (`?view=curriculum`) and the designer. */
export default function RoadmapPage() {
  const { t } = useTranslation(["home", "settings"]);
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "curriculum" ? "curriculum" : "map";
  const choose = (next: string) =>
    setParams(
      (now) => {
        if (next === "map") now.delete("view");
        else now.set("view", next);
        return now;
      },
      { replace: true },
    );
  const designer = useDesignerPanel();
  const toggle = useRef<HTMLButtonElement>(null);
  const hint = t("roadmap.weakSpotsHint");
  const closeDesigner = () => {
    designer.close();
    toggle.current?.focus();
  };

  return (
    <div className="roadmap">
      <div className="roadmap-header">
        <h1>{t("roadmap.title")}</h1>
        <Tabs
          id={VIEWS}
          label={t("roadmap.views")}
          look="segmented"
          tabs={[
            { value: "map", label: t("roadmap.map") },
            { value: "curriculum", label: t("roadmap.curriculum") },
          ]}
          value={view}
          onChange={choose}
        />
        <div className="roadmap-actions">
          {/* On what is around it: a button that is off has no tooltip. */}
          <span title={designer.busy ? `${hint} ${t("roadmap.weakSpotsBusy")}` : hint}>
            <Button className="button button-small" aria-label={t("roadmap.weakSpots")} aria-description={hint} disabled={designer.busy} onClick={designer.reviewWeakSpots}>
              <Icon svg={reviewIcon} />
              <span className="roadmap-action-name">{t("roadmap.weakSpots")}</span>
            </Button>
          </span>
          <Button
            ref={toggle}
            className="button button-small"
            aria-label={t("roadmap.askChanges")}
            aria-expanded={designer.open}
            aria-controls={designer.open ? DESIGNER : undefined}
            title={designer.busy || designer.waiting ? t("roadmap.designerActive") : undefined}
            onClick={designer.open ? closeDesigner : designer.show}
          >
            <Icon svg={chatIcon} />
            <span className="roadmap-action-name">{t("roadmap.askChanges")}</span>
            {!designer.open && (designer.busy ? <Spinner /> : designer.waiting && <span className="roadmap-waiting" aria-hidden />)}
          </Button>
        </div>
      </div>
      <div className="roadmap-body">
        <SplitPanes
          id="roadmap"
          panes={[
            {
              id: "view",
              least: 35,
              children: (
                <>
                  <TabPanel tabs={VIEWS} value="map" shown={view === "map"} focusable={false} className="roadmap-map">
                    <ProgramsView />
                  </TabPanel>
                  <TabPanel tabs={VIEWS} value="curriculum" shown={view === "curriculum"} className="roadmap-curriculum">
                    <CurriculumView onAsk={designer.ask} />
                  </TabPanel>
                </>
              ),
            },
            designer.open && {
              id: "designer",
              size: 38,
              least: 28,
              children: (
                <aside id={DESIGNER} aria-label={t("curriculumAgent.title", { ns: "settings" })} className="roadmap-designer slide-from-end">
                  <DesignerPanel request={designer.request} onClose={closeDesigner} />
                </aside>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}

// The centre of the screen: the tabs the server says, in its order, where the editor is one per open file. The problem
// is one column beside all those where the student works, so moving between them never draws it again.
import lockIcon from "@fluentui/svg-icons/icons/lock_closed_16_regular.svg?raw";
import { Suspense, use, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { tabLabelKey, type Tab, type View } from "studyaid-client/views";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { OpeningContext } from "../../../common/Opening";
import { Skeleton } from "../../../common/Skeleton";
import { usePhone } from "../../../common/usePhone";
import { TabPanel, Tabs, type Tab as TabItem } from "../../../common/Tabs";
import { ViewBoundary } from "../../../window/ViewBoundary";
import { activeFile, fileKey, shownTabs, type OpenFile } from "../../lib/centerTabs";
import { platform } from "../../platform";
import { useExercise, type TabContent } from "../contracts";
import { TAB_CONTENT } from "../registry";
import { useProblem } from "./useProblem";

const TABS_ID = "exercise-center";

/** A tab this version doesn't have: a newer server's. */
const UNKNOWN: TabContent = { Content: UpdateNexus };
const contentOf = (tab: Tab) => (TAB_CONTENT as Partial<Record<Tab, TabContent>>)[tab] ?? UNKNOWN;

/** `tools`: what goes in the row of the tabs, on a phone. There «Start here» is one touch away, and the work has the screen. */
export function Center({ view, unsaved, tools }: { view: View; unsaved: ReadonlySet<string>; tools: ReactNode }) {
  const { t } = useTranslation(["exercise", "catalog"]);
  const { center } = useExercise();
  const { tabs, solution } = center;
  const shown = shownTabs(view, solution !== null);
  const file = activeFile(tabs);
  const current = file ? "editor" : (tabs.active as Tab);
  const phone = usePhone();
  const problem = useProblem(!!contentOf(current).problem && !phone);
  const opening = use(OpeningContext);

  const fileTab = (open: OpenFile): TabItem => {
    const ofSolution = open.source === "solution";
    return {
      value: fileKey(open),
      label: (
        <>
          {ofSolution && <Icon svg={lockIcon} small />}
          <span className="exercise-file">{ofSolution ? `solution/${open.path}` : open.path.split("/").pop()}</span>
        </>
      ),
      title: ofSolution ? t("centerTabs.solutionFile", { path: open.path }) : open.path,
      closable: true,
      dirty: !ofSolution && unsaved.has(open.path),
      tone: ofSolution ? "warning" : undefined,
    };
  };
  const items = shown.flatMap((tab): TabItem[] => {
    if (tab === "editor") return tabs.files.map(fileTab);
    const { Badge } = contentOf(tab);
    const name = t(`uiLabels.${tabLabelKey(tab)}`, { ns: "catalog", defaultValue: tab });
    return [{ value: tab, label: Badge ? <>{name} <Suspense><Badge /></Suspense></> : name }];
  });

  return (
    <div className="exercise-center">
      <div className="exercise-tabs">
        <Tabs
          id={TABS_ID}
          label={t("centerTabs.ariaLabel")}
          tabs={items}
          value={tabs.active}
          onChange={center.show}
          onClose={center.close}
          onMove={center.move}
        />
        {problem.button}
        {tools}
      </div>
      {problem.beside(
        shown.map((tab) => {
          const { Content, always } = contentOf(tab);
          return (
            <TabPanel
              key={tab}
              tabs={TABS_ID}
              // The editor is the panel of whichever file is open.
              value={tab === "editor" && file ? tabs.active : tab}
              shown={tab === current}
              keep={always ? "always" : "visited"}
              className="exercise-tab"
            >
              <ViewBoundary>
                {/* Nobody waits for a tab that is not on screen. */}
                <OpeningContext value={tab === current ? opening : null}>
                  <Suspense fallback={<Skeleton shape="lines" />}>
                    <Content active={tab === current} />
                  </Suspense>
                </OpeningContext>
              </ViewBoundary>
            </TabPanel>
          );
        }),
      )}
    </div>
  );
}

function UpdateNexus() {
  const { t } = useTranslation();
  return (
    <div className="web-state">
      <h2 className="web-title">{t("studyaid.view.link.update_required.title")}</h2>
      <p className="web-hint">{t("studyaid.view.link.update_required.hint")}</p>
      {platform.openSettings && (
        <Button className="button" onClick={() => platform.openSettings!("system")}>
          {t("studyaid.view.settings")}
        </Button>
      )}
    </div>
  );
}

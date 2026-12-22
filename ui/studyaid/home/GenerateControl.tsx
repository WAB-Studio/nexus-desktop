import sparkleIcon from "@fluentui/svg-icons/icons/sparkle_20_regular.svg?raw";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { TrackSelect } from "../curriculum/TrackSelect";
import { GenerateError } from "../generation/GenerateError";
import { useGenerate } from "../generation/useGeneration";

/** Asks for the next exercise, of a track or of any. It goes once there is one on its way (`onAsked`). */
export function GenerateControl({ onAsked }: { onAsked: () => void }) {
  const { t } = useTranslation("home");
  const [track, setTrack] = useState("any");
  const generate = useGenerate();
  return (
    <div className="home-generate">
      <div className="view-actions">
        <TrackSelect value={track} onChange={setTrack} allowAny />
        <Button className="button button-primary" pending={generate.isPending} onClick={() => generate.mutate(track, { onSuccess: onAsked })}>
          {!generate.isPending && <Icon svg={sparkleIcon} />}
          {t("generate.next")}
        </Button>
      </div>
      <GenerateError error={generate.error} />
    </div>
  );
}

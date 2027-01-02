import speakerIcon from "@fluentui/svg-icons/icons/speaker_2_20_regular.svg?raw";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Button } from "../../common/Button";
import { Icon } from "../../common/Icon";
import { SKELETON_DELAY_MS } from "../../common/Skeleton";

/** Ends the wait of the last one pressed: one thing sounds at a time. */
let done = () => {};

/** Plays something short. A recording may take some seconds to come: past a moment, a spinner says so. */
export function Listen(props: {
  className: string;
  /** Settles once it sounds, or when nothing could say it. */
  play: () => Promise<unknown>;
  /** It plays by itself as it appears. */
  auto?: boolean;
  /** Its name, when it is only an icon. */
  label?: string;
  children?: ReactNode;
}) {
  const { play, auto, label } = props;
  const [waiting, setWaiting] = useState(false);
  const press = useCallback(async () => {
    done();
    const timer = setTimeout(() => setWaiting(true), SKELETON_DELAY_MS);
    const mine = (done = () => {
      clearTimeout(timer);
      setWaiting(false);
    });
    await play().catch(() => {});
    if (done === mine) mine();
  }, [play]);
  useEffect(() => {
    if (auto) void press();
  }, [auto, press]);
  return (
    <Button className={props.className} aria-label={label} title={label} pending={waiting} onClick={() => void press()}>
      {!waiting && <Icon svg={speakerIcon} />}
      {props.children}
    </Button>
  );
}

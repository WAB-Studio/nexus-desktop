import puzzleIcon from "@fluentui/svg-icons/icons/puzzle_piece_20_regular.svg?raw";
import { Icon } from "../../../common/Icon";
import "./start.css";

export const ProblemTitle = ({ id, children }: { id?: string; children: string }) => (
  <h2 id={id} className="problem-title">
    <Icon svg={puzzleIcon} />
    {children}
  </h2>
);

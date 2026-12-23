import conversationIcon from "@fluentui/svg-icons/icons/chat_multiple_20_regular.svg?raw";
import codeIcon from "@fluentui/svg-icons/icons/code_20_regular.svg?raw";
import reviewIcon from "@fluentui/svg-icons/icons/eye_20_regular.svg?raw";
import layoutIcon from "@fluentui/svg-icons/icons/layout_column_two_20_regular.svg?raw";
import problemIcon from "@fluentui/svg-icons/icons/lightbulb_20_regular.svg?raw";
import systemIcon from "@fluentui/svg-icons/icons/organization_20_regular.svg?raw";
import diagnosticIcon from "@fluentui/svg-icons/icons/pulse_20_regular.svg?raw";
import otherIcon from "@fluentui/svg-icons/icons/shapes_20_regular.svg?raw";
import critiqueIcon from "@fluentui/svg-icons/icons/text_bullet_list_square_search_20_regular.svg?raw";
import type { KindIcon as Name } from "studyaid-client/kinds";
import { Icon } from "../../common/Icon";

const ICONS: Record<Name, string> = {
  problem: problemIcon,
  code: codeIcon,
  review: reviewIcon,
  conversation: conversationIcon,
  system: systemIcon,
  layout: layoutIcon,
  critique: critiqueIcon,
  diagnostic: diagnosticIcon,
  other: otherIcon,
};

/** The icon an exercise's kind declares, beside its name. */
export const KindIcon = ({ icon, small }: { icon: Name; small?: boolean }) => <Icon svg={ICONS[icon]} small={small} />;

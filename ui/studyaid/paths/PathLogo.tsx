import { artErrors } from "studyaid-client/art";
import type { PathCard } from "studyaid-client/community";
import { Logo } from "../curriculum/CourseLogo";

const checked = (svg: string | null | undefined) => (svg && !artErrors("avatar", svg).length ? svg : undefined);

/** Another student's logo, checked here too before it is drawn; the path's initial without one. */
export const PathLogo = ({ path: { name, logo }, size }: { path: Pick<PathCard, "name" | "logo">; size: "md" | "lg" | "xl" }) => (
  <Logo name={name} logo={checked(logo?.light)} logoDark={checked(logo?.dark)} size={size} />
);

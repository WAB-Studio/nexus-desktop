import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { PathCard } from "studyaid-client/community";
import { useConfirm } from "../../common/useConfirm";
import { api, keys } from "../data/client";
import { designerLink } from "../lib/roadmap";

/** Has the course designer adapt another student's path, once they know what that does. `dialog` goes where it is drawn. */
export function useCopyPath() {
  const { t } = useTranslation("paths");
  const queries = useQueryClient();
  const navigate = useNavigate();
  const { ask, dialog } = useConfirm();
  const adapting = useQuery({ queryKey: keys.curriculumAgent, queryFn: api.curriculumAgent }).data?.adapting;
  const adapt = useMutation({
    mutationFn: api.adaptPath,
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: keys.curriculumAgent });
      void navigate(designerLink());
    },
  });
  const copy = ({ id, name }: Pick<PathCard, "id" | "name">) =>
    ask({
      title: t("path.adaptTitle", { name }),
      description: [t("path.adaptDescription"), ...(adapting ? [t("path.adaptReplaces", { name: adapting })] : [])].join("\n"),
      confirm: t("path.adaptConfirm"),
      onConfirm: () => adapt.mutate(id),
    });
  return { copy, copying: adapt.isPending ? adapt.variables : undefined, dialog };
}

// The exercise's files, as a tree; the solution's under them once it is open. What the app keeps for itself is not there,
// and what the student can't write has a lock.
import lockIcon from "@fluentui/svg-icons/icons/lock_closed_16_regular.svg?raw";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TreeEntry } from "studyaid-client/api";
import { INTERNAL_FILES, isManaged } from "studyaid-client/test-files";
import { Disclosure } from "../../../common/Disclosure";
import { Icon } from "../../../common/Icon";
import { LoadError } from "../../../common/LoadError";
import { Skeleton } from "../../../common/Skeleton";
import { api, keys } from "../../data/client";
import { fileKey, type OpenFile } from "../../lib/centerTabs";
import { useExercise } from "../contracts";
import { useUnsavedFiles } from "../files";
import "./editor.css";

export default function Files() {
  const { t } = useTranslation("exercise");
  const { detail, center } = useExercise();
  const { id } = detail.exercise;
  const { data, error, refetch } = useQuery({ queryKey: keys.tree(id), queryFn: () => api.tree(id) });
  const unsaved = new Set(useUnsavedFiles(id).map(({ path }) => path));
  return (
    <nav aria-label={t("files.ariaLabel")} className="files">
      <h2>{t("files.title")}</h2>
      {data ? (
        <Folder path="" entries={data.filter(({ path }) => !INTERNAL_FILES.has(path))} unsaved={unsaved} />
      ) : error ? (
        <LoadError message={error.message} onRetry={refetch} />
      ) : (
        <Skeleton shape="lines" />
      )}
      {center.solution && (
        <>
          <h2 className="rise">{t("files.solution")}</h2>
          <ul className="files-list rise-list">
            {center.solution.map(({ path }) => (
              <li key={path}>
                <FileButton file={{ source: "solution", path }} name={path} />
              </li>
            ))}
          </ul>
        </>
      )}
    </nav>
  );
}

const splitPath = (path: string) => [path.slice(0, Math.max(0, path.lastIndexOf("/"))), path.slice(path.lastIndexOf("/") + 1)];

function Folder({ path, entries, unsaved }: { path: string; entries: TreeEntry[]; unsaved: ReadonlySet<string> }) {
  return (
    <ul className="files-list">
      {entries.map((entry) => {
        const [folder, name] = splitPath(entry.path);
        if (folder !== path) return null;
        return (
          <li key={entry.path}>
            {entry.type === "dir" ? (
              <Disclosure open summary={`${name}/`}>
                <Folder path={entry.path} entries={entries} unsaved={unsaved} />
              </Disclosure>
            ) : (
              <OwnFile path={entry.path} name={name} unsaved={unsaved.has(entry.path)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function OwnFile({ path, name, unsaved }: { path: string; name: string; unsaved: boolean }) {
  const { t } = useTranslation(["exercise", "translation"]);
  const { closed } = useExercise();
  return (
    <FileButton file={{ source: "exercise", path }} name={name}>
      {unsaved && <span className="tab-dirty" role="img" aria-label={t("common.unsaved", { ns: "translation" })} />}
      {!closed && isManaged(path) && (
        <span role="img" aria-label={t("files.readOnly")} title={t("files.readOnly")}>
          <Icon svg={lockIcon} small />
        </span>
      )}
    </FileButton>
  );
}

function FileButton({ file, name, children }: { file: OpenFile; name: string; children?: ReactNode }) {
  const { tabs, open } = useExercise().center;
  return (
    <button type="button" className="files-file" title={file.path} aria-current={tabs.active === fileKey(file) || undefined} onClick={() => open(file)}>
      <span className="files-name">{name}</span>
      {children}
    </button>
  );
}

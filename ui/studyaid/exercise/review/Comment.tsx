import deleteIcon from "@fluentui/svg-icons/icons/delete_16_regular.svg?raw";
import editIcon from "@fluentui/svg-icons/icons/edit_16_regular.svg?raw";
import personIcon from "@fluentui/svg-icons/icons/person_16_regular.svg?raw";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../common/Button";
import { Icon } from "../../../common/Icon";
import { MarkdownField } from "../../common/MarkdownField";
import { StudyMarkdown } from "../../common/StudyMarkdown";
import { SuggestionBase } from "../../common/Suggestion";
import type { Comment } from "../../lib/review";
import { useExercise } from "../contracts";
import { SeverityChip, SeverityPicker } from "./Severity";
import { BLANK, placeName, type Place, type Remark, type Review } from "./useReview";

/** A comment as a thread's: who, how serious, where, and what can be done with it. */
function Card({ head, actions, children }: { head: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const { t } = useTranslation("exercise");
  return (
    <div className="comment">
      <div className="comment-head">
        <Icon svg={personIcon} small />
        <strong>{t("review.you")}</strong>
        {head}
        {actions && <span className="comment-actions">{actions}</span>}
      </div>
      {children}
    </div>
  );
}

function CommentForm(props: {
  /** Its draft's. */
  name: string;
  remark: Remark;
  onChange: (remark: Remark) => void;
  /** The code of its line, for «Suggest a change». */
  code?: string;
  save: string;
  onSave: (remark: Remark) => void;
  onCancel: () => void;
}) {
  const { remark, onChange } = props;
  const { t } = useTranslation(["exercise", "common"]);
  const { id } = useExercise().detail.exercise;
  const body = remark.body.trim();
  // The focus brings only its box into view: its buttons too.
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A block body: WebView2's answers a promise, no cleanup.
    form.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div ref={form} className="comment-form">
      <MarkdownField
        place={`comment/${id}/${props.name}`}
        autoFocus
        rows={3}
        value={remark.body}
        label={t("review.comment")}
        placeholder={t("review.commentPlaceholder")}
        suggestion={props.code}
        onChange={(body) => onChange({ ...remark, body })}
      />
      <div className="comment-foot">
        <SeverityPicker value={remark.severity} onChange={(severity) => onChange({ ...remark, severity })} />
        <span className="comment-actions">
          <Button className="button button-small button-ghost" onClick={props.onCancel}>
            {t("cancel", { ns: "common" })}
          </Button>
          <Button className="button button-small button-primary" disabled={!body} onClick={() => props.onSave({ ...remark, body })}>
            {props.save}
          </Button>
        </span>
      </div>
    </div>
  );
}

/** One being written. It stays, also with the screen closed, until it is sent or cancelled. */
export function NewComment({ review, place, code, onDone }: { review: Review; place: Place; code?: string; onDone?: () => void }) {
  const { t } = useTranslation("exercise");
  const key = placeName(place);
  const done = () => {
    review.setDraft(key, null);
    onDone?.();
  };
  return (
    <Card head={<span className="comment-place">{t("review.newComment")}</span>}>
      <CommentForm
        name={key}
        remark={review.drafts[key] ?? BLANK}
        onChange={(remark) => review.setDraft(key, remark)}
        code={code}
        save={t("review.commentButton")}
        onSave={(remark) => {
          review.add(place, remark);
          done();
        }}
        onCancel={done}
      />
    </Card>
  );
}

/** One of the review's, which can be changed until it is submitted. */
export function SavedComment({ review, comment, code }: { review: Review; comment: Comment; code?: string }) {
  const { t } = useTranslation("exercise");
  const key = `${placeName(comment)} ${comment.body}`;
  const changed = review.readOnly ? undefined : review.drafts[key];
  const edit = useRef<HTMLButtonElement>(null);
  const editing = !!changed;
  const before = useRef(editing);
  useEffect(() => {
    // The form had the focus.
    if (before.current && !editing) edit.current?.focus();
    before.current = editing;
  }, [editing]);
  return (
    <Card
      head={
        <>
          <SeverityChip severity={comment.severity} />
          <span className="comment-place">{"file" in comment ? t("review.line", { line: comment.line }) : comment.element}</span>
        </>
      }
      actions={
        !review.readOnly &&
        !changed && (
          <>
            <Button
              ref={edit}
              className="button button-small button-icon button-ghost"
              aria-label={t("review.edit")}
              title={t("review.edit")}
              onClick={() => review.setDraft(key, { severity: comment.severity, body: comment.body })}
            >
              <Icon svg={editIcon} small />
            </Button>
            <Button
              className="button button-small button-icon button-ghost"
              aria-label={t("review.delete")}
              title={t("review.delete")}
              onClick={() => review.remove(comment)}
            >
              <Icon svg={deleteIcon} small />
            </Button>
          </>
        )
      }
    >
      {changed ? (
        <CommentForm
          name={key}
          remark={changed}
          onChange={(remark) => review.setDraft(key, remark)}
          code={code}
          save={t("review.update")}
          onSave={(remark) => {
            review.edit(comment, remark);
            review.setDraft(key, null);
          }}
          onCancel={() => review.setDraft(key, null)}
        />
      ) : (
        <SuggestionBase value={code ?? null}>
          <StudyMarkdown text={comment.body} className="comment-body" />
        </SuggestionBase>
      )}
    </Card>
  );
}

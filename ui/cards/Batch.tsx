import dismissIcon from "@fluentui/svg-icons/icons/dismiss_16_regular.svg?raw";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Disclosure } from "../common/Disclosure";
import { Icon } from "../common/Icon";
import type { Edit } from "./edit";

type Item = Record<string, unknown>;

interface Props {
  id: string;
  title: string;
  path: string;
  items: Item[];
  onEdit: Edit;
  children: (item: Item, index: number) => ReactNode;
}

// RF-70: a batch (several Nodex notes), each folded under its number and first text (its title), with ✕ to leave it
// out before saving. The last one stays: an empty batch saves nothing.
export function Batch({ id, title, path, items, onEdit, children }: Props) {
  const { t } = useTranslation();
  // The fields keep what is typed in them: an item's key follows it when one above it goes.
  const [keys, setKeys] = useState(() => items.map((_, index) => index));
  const remove = (index: number) => {
    setKeys((kept) => kept.filter((_, i) => i !== index));
    onEdit(path, items.filter((_, i) => i !== index));
  };
  return (
    <div className="card-row card-wide" role="group" aria-labelledby={id}>
      <span id={id} className="card-label">
        {title}
      </span>
      {items.map((item, index) => {
        const name = `${index + 1}. ${heading(item)}`;
        return (
          <div key={keys[index] ?? `new-${index}`} className="card-item card-batch-item">
            <Disclosure summary={<span className="card-batch-name">{name}</span>}>{children(item, index)}</Disclosure>
            {items.length > 1 && (
              <button
                type="button"
                className="card-icon-button card-batch-remove"
                title={t("bar.remove", { item: name })}
                aria-label={t("bar.remove", { item: name })}
                onClick={() => remove(index)}
              >
                <Icon svg={dismissIcon} small />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

const heading = (item: Item) => Object.values(item).find((value) => typeof value === "string") ?? "";

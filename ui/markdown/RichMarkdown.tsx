import { createContext, memo, Suspense, use, useMemo, type ComponentProps, type ComponentType, type MouseEvent } from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { openLink } from "../api/links";
import "../common/common.css";
import { fenceOf } from "./hast";
import "./markdown.css";
import { Mermaid } from "./Mermaid";
import "./rich.css";
import { rehypeSvg } from "./svg";
import { Wide } from "./Wide";

/** What draws a fenced block, by its language: ```mermaid. */
export type Fences = Record<string, ComponentType<{ code: string }>>;

interface Props {
  text: string;
  /** Whether `$…$` is maths. Elsewhere `$` is a shell prompt or a price. */
  math?: boolean;
  className?: string;
  /** The caller's own fenced blocks, over Mermaid's. */
  fences?: Fences;
  /** The caller's own elements (a table that is filled in). */
  components?: Components;
  /** Follows a link to one of the app's own addresses (`/…`); without it, such a link only shows. */
  onLink?: (href: string) => void;
}

const LinkContext = createContext<Props["onLink"]>(undefined);
const FencesContext = createContext<Fences>({});

/** A web or mail link opens in the default browser, `#…` stays in the page, and an address of the app is `onLink`'s: a
 * page never loads inside Nexus's own window. */
function Link({ node: _node, href, children, ...rest }: ComponentProps<"a"> & ExtraProps) {
  const onLink = use(LinkContext);
  if (href?.startsWith("#"))
    return (
      <a {...rest} href={href}>
        {children}
      </a>
    );
  const follow = !href
    ? undefined
    : /^(https?:|mailto:)/i.test(href)
      ? () => void openLink(href).catch(() => {})
      : href.startsWith("/") && onLink && (() => onLink(href));
  if (!follow) return <span className="markdown-link">{children}</span>;
  // The middle button too; the right one opens the menu.
  const open = (event: MouseEvent) => {
    if (event.button === 2) return;
    event.preventDefault();
    follow();
  };
  return (
    <a {...rest} href={href} onClick={open} onAuxClick={open}>
      {children}
    </a>
  );
}

const ELEMENTS: Components = {
  pre({ node, ...rest }) {
    const fences = use(FencesContext);
    const fence = fenceOf(node);
    const Fence = fence && Object.hasOwn(fences, fence.language) ? fences[fence.language] : null;
    return Fence ? <Fence code={fence!.code} /> : <Wide as="pre" {...rest} />;
  },
  // One wider than its column scrolls sideways.
  table: ({ node: _node, ...rest }) => (
    <Wide as="div" className="markdown-scroll">
      <table {...rest} />
    </Wide>
  ),
  a: Link,
  // Its address may be anywhere on the web, which these pages never load.
  img: ({ alt }) => <>{alt}</>,
  // A task list's.
  input: ({ node: _node, ...rest }) => <input {...rest} className="check" />,
};

const HAS_MATHS = /\$|(`{3}|~{3})\s*math/;
const HAS_CODE = /`{3}|~{3}|^( {4}|\t)/m;

// Each loads once, with the first text that needs it: one promise, so React sees it settled from then on.
let maths: Promise<typeof import("./maths")> | undefined;
const loadMaths = () => (maths ??= import("./maths"));
let highlighting: Promise<typeof import("./highlight")> | undefined;
const loadHighlighting = () => (highlighting ??= import("./highlight"));

function Drawn({ text, math, code, components }: { text: string; math: boolean; code: boolean; components: Components }) {
  const waiting = [math && loadMaths(), code && loadHighlighting()] as const;
  const withMaths = waiting[0] && use(waiting[0]);
  const withColours = waiting[1] && use(waiting[1]);
  const fences = Object.keys(use(FencesContext));
  return (
    <ReactMarkdown
      remarkPlugins={withMaths ? [remarkGfm, withMaths.remarkMath] : [remarkGfm]}
      // Drawings first: to the others they are not there yet.
      rehypePlugins={[
        rehypeSvg,
        ...(withMaths ? [withMaths.katex] : []),
        ...(withColours ? [withColours.highlight(fences)] : []),
      ]}
      components={components}
    >
      {text}
    </ReactMarkdown>
  );
}

/**
 * Markdown to read at length: tables, maths, code in colours, diagrams and the drawings (`<svg>`) of the text itself.
 * Other raw HTML shows as it is written, and `[[…]]` too. `fences`, `components` and `onLink` keep their identity
 * between renders, so a text that didn't change isn't drawn again while the next one is still being written.
 */
export const RichMarkdown = memo(function RichMarkdown({ text, math = false, className, fences, components, onLink }: Props) {
  const allFences = useMemo(() => ({ mermaid: Mermaid, ...fences }), [fences]);
  const elements = useMemo(() => ({ ...ELEMENTS, ...components }), [components]);
  const plain = <Drawn text={text} math={false} code={false} components={elements} />;
  return (
    <div className={["markdown rich-markdown", className].filter(Boolean).join(" ")}>
      <LinkContext value={onLink}>
        <FencesContext value={allFences}>
          {/* Until what it needs arrives, the same text without colours or formulas. */}
          <Suspense fallback={plain}>
            <Drawn text={text} math={math && HAS_MATHS.test(text)} code={HAS_CODE.test(text)} components={elements} />
          </Suspense>
        </FencesContext>
      </LinkContext>
    </div>
  );
});

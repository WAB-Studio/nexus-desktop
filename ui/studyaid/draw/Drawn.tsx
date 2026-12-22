import type { Block, Drawing, Logo } from "../../api/studyaidDraw";
import "../common/book.css";
import { StudyMarkdown } from "../common/StudyMarkdown";
import { dataUri } from "../curriculum/CourseLogo";
import { useTextSize } from "../textSize";
import "./draw.css";

/** What an agent wrote, as the student will see it: of a section, its blocks as the manual has them; of the logos, a
 * sheet with each at its sizes over both themes. */
export function Drawn(props: Drawing) {
  const [textSize] = useTextSize();
  return (
    <div className="study theme-studyaid drawn" data-text-size={textSize}>
      {props.kind === "blocks" ? <Blocks {...props.input} /> : <Logos {...props.input} />}
    </div>
  );
}

const Blocks = ({ blocks }: { blocks: Block[] }) => (
  <article className="book drawn-blocks">
    {blocks.map(({ id, heading, body }) => (
      <section key={id}>
        <h4>{heading}</h4>
        <StudyMarkdown math text={body} />
      </section>
    ))}
  </article>
);

/** Those its agent is told of (`save_logos`). */
const SIZES = [96, 40, 20];

/** Only as images: whatever an SVG holds, it never is part of the page. */
const Logos = ({ logos }: { logos: Logo[] }) => (
  <table className="drawn-logos">
    <tbody>
      {logos.map(({ course, logo, logoDark }) => (
        <tr key={course}>
          <th scope="row">{course}</th>
          {[logo, logoDark].map((svg, dark) => (
            <td key={dark} style={{ colorScheme: dark ? "dark" : "light" }}>
              {SIZES.map((size) => (
                <img key={size} src={dataUri(svg)} width={size} height={size} alt="" />
              ))}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

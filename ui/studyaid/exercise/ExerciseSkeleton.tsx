import "../../common/Tabs.css";
import "./exercise.css";
import "./start/start.css";

const Line = ({ width }: { width: string }) => <span className="skeleton skeleton-line" style={{ width }} />;

/** An exercise's screen before anything of it is known: its header, its tabs and a text in its column, in the boxes they
 * will have. */
export const ExerciseSkeleton = () => (
  <div className="exercise exercise-skeleton" aria-hidden>
    <div className="exercise-header">
      <Line width="28%" />
      <span className="skeleton exercise-actions" />
    </div>
    <div className="exercise-body">
      <div className="exercise-center">
        <div className="exercise-tabs">
          <div className="tabs tabs-underline">
            {["9ch", "7ch"].map((width) => (
              <span key={width} className="tab">
                <Line width={width} />
              </span>
            ))}
          </div>
        </div>
        <div className="exercise-tab">
          <div className="statement">
            <Line width="25%" />
            <Line width="100%" />
            <Line width="100%" />
            <Line width="60%" />
            <span className="skeleton" />
          </div>
        </div>
      </div>
      <div className="exercise-edge">
        <span className="skeleton exercise-doubt" />
      </div>
    </div>
  </div>
);

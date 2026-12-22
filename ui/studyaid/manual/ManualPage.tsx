import { useLocation, useNavigate, useParams } from "react-router";
import Manual from "./Manual";

/** `/manual/<track>/<level>#<topic>/<block>`. */
export default function ManualPage() {
  const { track = "", level = "" } = useParams();
  const { hash, key } = useLocation();
  const navigate = useNavigate();
  const at = decodeURIComponent(hash.slice(1));
  return (
    <Manual
      track={track}
      level={Number(level)}
      at={at}
      opening={key}
      // As a browser does: where it is already is not one more step back.
      onGo={(id) => void navigate(`#${id}`, { replace: id === at })}
    />
  );
}

import { lazy, Suspense, useState } from "react";
import { Consent } from "../window/Consent";
import { POLICY_VERSION } from "../window/terms";
import { ViewBoundary } from "../window/ViewBoundary";
import { useSignedIn } from "./session";
import { SignIn } from "./SignIn";

const StudyAid = lazy(() => import("./StudyAidPage"));

/** The version of the Terms accepted in this browser. */
const ACCEPTED = "nexus.terms";

/** Nexus web: the Terms first, once in each browser (RF-64), then the sign-in (RNF-05), then its apps. */
export function Shell() {
  const [accepted, setAccepted] = useState(() => Number(localStorage.getItem(ACCEPTED)));
  const signedIn = useSignedIn();
  if (accepted < POLICY_VERSION)
    return (
      <Consent
        onAccept={async () => {
          localStorage.setItem(ACCEPTED, String(POLICY_VERSION));
          setAccepted(POLICY_VERSION);
        }}
      />
    );
  if (!signedIn) return <SignIn />;
  return (
    <ViewBoundary>
      <Suspense>
        <StudyAid />
      </Suspense>
    </ViewBoundary>
  );
}

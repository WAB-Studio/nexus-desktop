// One scene moves at a time, whatever part of the screen it is in: the one of the highest priority and, among equals,
// the one that came first.
interface Claim {
  priority: number;
  /** Told whether it has the turn as it asks, and each time that changes. */
  onTurn: (mine: boolean) => void;
}

let claims: Claim[] = [];
let holder: Claim | undefined;

function settle() {
  const next = claims.reduce<Claim | undefined>((best, claim) => (best && best.priority >= claim.priority ? best : claim), undefined);
  if (next === holder) return;
  const last = holder;
  holder = next;
  last?.onTurn(false);
  next?.onTurn(true);
}

/** Asks for the turn, until what it answers is called. */
export function claimTurn(priority: number, onTurn: Claim["onTurn"]) {
  const claim = { priority, onTurn };
  claims.push(claim);
  settle();
  if (holder !== claim) onTurn(false);
  return () => {
    claims = claims.filter((other) => other !== claim);
    if (holder === claim) holder = undefined;
    settle();
  };
}

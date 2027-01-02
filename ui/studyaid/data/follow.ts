/** What the platform knows and announces: listened to, then read once; an answer that an event overtook is dropped. */
export function follow<T>(read: () => Promise<T>, listen: (take: (value: T) => void) => Promise<() => void>, take: (value: T) => void) {
  let current = true;
  let heard = false;
  const listening = listen((value) => {
    heard = true;
    if (current) take(value);
  });
  listening.then(read).then(
    (value) => current && !heard && take(value),
    () => {},
  );
  return () => {
    current = false;
    listening.then((stop) => stop());
  };
}

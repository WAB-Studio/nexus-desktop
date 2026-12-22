//! Which website the main window wants (RF-08). The slow part of showing one (a sign-in) runs
//! outside the placing lock, so a switch to another app is placed at once; a result that came after a newer
//! request is dropped instead of placed.

use std::sync::atomic::{AtomicU64, Ordering};

use tokio::sync::{Mutex, MutexGuard};

#[derive(Default)]
pub struct Placement {
    /// The latest request's number.
    latest: AtomicU64,
    /// Keeps two calls from creating the same webview; held only for quick work.
    lock: Mutex<()>,
}

impl Placement {
    /// A request to show a view: `first` runs at once under the lock, `prepare` without it, then `place` under it
    /// with what `prepare` gave. `Ok(None)` when a newer request came first: nothing more runs, and an error from
    /// `prepare` is not reported.
    pub async fn run<P, T, E>(
        &self,
        first: impl FnOnce(),
        prepare: impl Future<Output = Result<P, E>>,
        place: impl AsyncFnOnce(P) -> Result<T, E>,
    ) -> Result<Option<T>, E> {
        let ticket = self.latest.fetch_add(1, Ordering::SeqCst) + 1;
        {
            let _lock = self.lock.lock().await;
            if !self.is_latest(ticket) {
                return Ok(None);
            }
            first();
        }
        let prepared = prepare.await;
        let _lock = self.lock.lock().await;
        if !self.is_latest(ticket) {
            return Ok(None);
        }
        place(prepared?).await.map(Some)
    }

    /// For quick work on the webviews that isn't a request, such as closing them all.
    pub async fn hold(&self) -> MutexGuard<'_, ()> {
        self.lock.lock().await
    }

    fn is_latest(&self, ticket: u64) -> bool {
        self.latest.load(Ordering::SeqCst) == ticket
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::Mutex as Log;
    use std::time::Duration;

    use tauri::async_runtime::{block_on, spawn};
    use tokio::sync::oneshot;

    use super::*;

    #[test]
    fn another_app_is_placed_while_one_signs_in_and_the_late_one_is_dropped() {
        block_on(async {
            let placement = Arc::new(Placement::default());
            let placed = Arc::new(Log::new(Vec::<&str>::new()));
            let (signed_in, slow_sign_in) = oneshot::channel::<()>();

            let (slow_placement, slow_placed) = (placement.clone(), placed.clone());
            let homefund = spawn(async move {
                let sign_in = async { slow_sign_in.await.map_err(|_| ()) };
                let place = async |()| {
                    slow_placed.lock().unwrap().push("homefund");
                    Ok::<_, ()>(())
                };
                slow_placement.run(|| {}, sign_in, place).await
            });
            while !placement.is_latest(1) {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }

            let place = async |()| {
                placed.lock().unwrap().push("nodex");
                Ok::<_, ()>(())
            };
            let nodex = placement.run(|| {}, async { Ok(()) }, place);
            let nodex = tokio::time::timeout(Duration::from_secs(1), nodex).await;
            assert_eq!(
                nodex,
                Ok(Ok(Some(()))),
                "Nodex waited for HomeFund's sign-in"
            );

            signed_in.send(()).unwrap();
            assert_eq!(homefund.await.unwrap(), Ok(None));
            assert_eq!(*placed.lock().unwrap(), ["nodex"]);
        });
    }
}

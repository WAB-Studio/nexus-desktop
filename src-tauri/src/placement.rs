//! Which website the main window wants (RF-08). The slow part of showing one (studyAid's start, a sign-in) runs
//! outside the placing lock, so a switch to another app is placed at once; a result that came after a newer
//! request is dropped instead of placed.

use tokio::sync::{Mutex, MutexGuard};

#[derive(Default)]
pub struct Placement {
    /// The latest request's number and its module (`None`: a native view).
    latest: std::sync::Mutex<(u64, Option<String>)>,
    /// Keeps two calls from creating the same webview; held only for quick work.
    lock: Mutex<()>,
}

impl Placement {
    /// Whether the latest request is for `module`.
    pub fn wants(&self, module: &str) -> bool {
        self.latest.lock().unwrap().1.as_deref() == Some(module)
    }

    /// A request for `module`: `first` runs at once under the lock, `prepare` without it, then `place` under it
    /// with what `prepare` gave. `Ok(None)` when a newer request came first: nothing more runs, and an error from
    /// `prepare` is not reported.
    pub async fn run<P, T, E>(
        &self,
        module: Option<&str>,
        first: impl FnOnce(),
        prepare: impl Future<Output = Result<P, E>>,
        place: impl AsyncFnOnce(P) -> Result<T, E>,
    ) -> Result<Option<T>, E> {
        let ticket = {
            let mut latest = self.latest.lock().unwrap();
            latest.0 += 1;
            latest.1 = module.map(str::to_string);
            latest.0
        };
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
        self.latest.lock().unwrap().0 == ticket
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
    fn another_app_is_placed_while_studyaid_starts_and_the_late_studyaid_is_dropped() {
        block_on(async {
            let placement = Arc::new(Placement::default());
            let placed = Arc::new(Log::new(Vec::<&str>::new()));
            let (started, slow_start) = oneshot::channel::<()>();

            let (study_placement, study_placed) = (placement.clone(), placed.clone());
            let studyaid = spawn(async move {
                let start = async { slow_start.await.map_err(|_| ()) };
                let place = async |()| {
                    study_placed.lock().unwrap().push("studyaid");
                    Ok::<_, ()>(())
                };
                study_placement
                    .run(Some("studyaid"), || {}, start, place)
                    .await
            });
            while !placement.wants("studyaid") {
                tokio::time::sleep(Duration::from_millis(1)).await;
            }

            let place = async |()| {
                placed.lock().unwrap().push("nodex");
                Ok::<_, ()>(())
            };
            let nodex = placement.run(Some("nodex"), || {}, async { Ok(()) }, place);
            let nodex = tokio::time::timeout(Duration::from_secs(1), nodex).await;
            assert_eq!(nodex, Ok(Ok(Some(()))), "Nodex waited for studyAid's start");

            started.send(()).unwrap();
            assert_eq!(studyaid.await.unwrap(), Ok(None));
            assert_eq!(*placed.lock().unwrap(), ["nodex"]);
        });
    }
}

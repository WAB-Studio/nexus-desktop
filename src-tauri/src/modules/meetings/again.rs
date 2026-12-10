//! Meeting Transcriber's "Summarise again": Claude reads the transcript as it stands now and its answer is a
//! new extraction run, shown over the earlier ones, which stay to be chosen again.

use uuid::Uuid;

use super::summary;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::meeting_store::MeetingStore;

/// `false`: Claude's answer was refused and kept as such; the summary shown stays.
pub async fn summarise(
    id: Uuid,
    store: &dyn MeetingStore,
    extractor: &dyn Extractor,
) -> Result<bool, PortError> {
    let turns = store.turns(id)?;
    if turns.is_empty() {
        return Err(PortError::Failed(format!("meeting {id} has no transcript")));
    }
    let labels = store.label_paths()?;
    match summary::extract_checked(&turns, &labels, extractor).await? {
        (run, Ok(extraction)) => store.save_extraction(id, &run, &extraction).map(|()| true),
        (run, Err(e)) => {
            log::warn!("meeting {id}: its new summary was refused: {e}");
            store.refuse_extraction(id, &run, summary::NOT_THE_SCHEMA)?;
            Ok(false)
        }
    }
}

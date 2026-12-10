//! Meeting Transcriber's "Summarise again": Claude reads the transcript as it stands now and its answer is a
//! new extraction run, shown over the earlier ones, which stay to be chosen again.

use uuid::Uuid;

use super::summary;
use crate::ports::PortError;
use crate::ports::extractor::Extractor;
use crate::ports::meeting_store::MeetingStore;

pub async fn summarise(
    id: Uuid,
    store: &dyn MeetingStore,
    extractor: &dyn Extractor,
) -> Result<(), PortError> {
    let turns = store.turns(id)?;
    if turns.is_empty() {
        return Err(PortError::Failed(format!("meeting {id} has no transcript")));
    }
    let labels = store.label_paths()?;
    let (run, extraction) = summary::extract(&turns, &labels, extractor).await?;
    store.save_extraction(id, &run, &extraction)
}

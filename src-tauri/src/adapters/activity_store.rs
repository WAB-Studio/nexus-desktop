//! TimeLog's events and upload ledger in the encrypted store (RF-20, RF-23, RNF-06).

use std::collections::BTreeMap;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use chrono::NaiveDate;
use rusqlite::{OptionalExtension, Row, params};

use super::store::{SqlCipherStore, failed};
use crate::modules::studyaid::goals::StudyGoals;
use crate::modules::timelog::event::{Activity, ActivityEvent, StudySession};
use crate::ports::PortError;
use crate::ports::activity::ActivityStore;

const DAY_FORMAT: &str = "%Y-%m-%d";

impl ActivityStore for SqlCipherStore {
    fn save(&self, event: &ActivityEvent) -> Result<(), PortError> {
        let (app, title, url) = match &event.activity {
            Activity::Afk => (None, "", None),
            Activity::Window { app, title, url } => (Some(app), title.as_str(), url.as_ref()),
        };
        self.conn().execute(
            "INSERT OR REPLACE INTO activity (id, start_ms, end_ms, app, title, url)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                event.id,
                millis(event.start),
                millis(event.end),
                app,
                title,
                url
            ],
        )?;
        Ok(())
    }

    fn between(&self, from: SystemTime, to: SystemTime) -> Result<Vec<ActivityEvent>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, start_ms, end_ms, app, title, url FROM activity
             WHERE end_ms > ?1 AND start_ms < ?2 ORDER BY start_ms",
        )?;
        let rows = stmt.query_map([millis(from), millis(to)], event)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn uploads_since(
        &self,
        first: NaiveDate,
    ) -> Result<BTreeMap<NaiveDate, SystemTime>, PortError> {
        let conn = self.conn();
        let mut stmt =
            conn.prepare("SELECT day, uploaded_ms FROM timelog_uploads WHERE day >= ?1")?;
        let rows = stmt.query_map([first.format(DAY_FORMAT).to_string()], |row| {
            Ok((row.get::<_, String>(0)?, time(row.get(1)?)))
        })?;
        rows.map(|row| {
            let (day, at) = row?;
            Ok((
                NaiveDate::parse_from_str(&day, DAY_FORMAT).map_err(failed)?,
                at,
            ))
        })
        .collect()
    }

    fn mark_uploaded(&self, days: &[NaiveDate], at: SystemTime) -> Result<(), PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        for day in days {
            tx.execute(
                "INSERT OR REPLACE INTO timelog_uploads (day, uploaded_ms) VALUES (?1, ?2)",
                params![day.format(DAY_FORMAT).to_string(), millis(at)],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    fn last_upload(&self) -> Result<Option<SystemTime>, PortError> {
        let last: Option<i64> =
            self.conn()
                .query_row("SELECT MAX(uploaded_ms) FROM timelog_uploads", [], |row| {
                    row.get(0)
                })?;
        Ok(last.map(time))
    }

    fn save_study(&self, sessions: &[StudySession]) -> Result<usize, PortError> {
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let mut changed = 0;
        for session in sessions {
            changed += tx.execute(
                "INSERT INTO study_sessions (id, course, start_ms, end_ms, seconds, finished)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (id) DO UPDATE SET course = excluded.course, start_ms = excluded.start_ms,
                 end_ms = excluded.end_ms, seconds = excluded.seconds, finished = excluded.finished
                 WHERE sent = 0 AND (course, start_ms, end_ms, seconds, finished)
                    IS NOT (excluded.course, excluded.start_ms, excluded.end_ms, excluded.seconds, excluded.finished)",
                params![
                    session.id,
                    session.course,
                    millis(session.start),
                    millis(session.end),
                    session.seconds as i64,
                    session.finished
                ],
            )?;
        }
        tx.commit()?;
        Ok(changed)
    }

    fn unsent_study(&self) -> Result<Vec<StudySession>, PortError> {
        let conn = self.conn();
        let mut stmt = conn.prepare(
            "SELECT id, course, start_ms, end_ms, seconds, finished FROM study_sessions
             WHERE finished = 1 AND sent = 0 ORDER BY start_ms",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(StudySession {
                id: row.get(0)?,
                course: row.get(1)?,
                start: time(row.get(2)?),
                end: time(row.get(3)?),
                seconds: row.get::<_, i64>(4)?.max(0) as u64,
                finished: row.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    fn mark_study_sent(&self, id: &str) -> Result<(), PortError> {
        self.conn()
            .execute("UPDATE study_sessions SET sent = 1 WHERE id = ?1", [id])?;
        Ok(())
    }

    fn last_study(&self) -> Result<Option<SystemTime>, PortError> {
        let last: Option<i64> =
            self.conn()
                .query_row("SELECT MAX(end_ms) FROM study_sessions", [], |row| {
                    row.get(0)
                })?;
        Ok(last.map(time))
    }

    fn study_seconds_since(&self, from: SystemTime) -> Result<u64, PortError> {
        let seconds: i64 = self.conn().query_row(
            "SELECT COALESCE(SUM(seconds), 0) FROM study_sessions WHERE start_ms >= ?1",
            [millis(from)],
            |row| row.get(0),
        )?;
        Ok(seconds.max(0) as u64)
    }

    fn save_study_goals(&self, goals: &StudyGoals) -> Result<(), PortError> {
        let json = serde_json::to_string(goals).map_err(failed)?;
        self.conn().execute(
            "INSERT OR REPLACE INTO study_goals (id, goals) VALUES (1, ?1)",
            [json],
        )?;
        Ok(())
    }

    fn study_goals(&self) -> Result<Option<StudyGoals>, PortError> {
        let json: Option<String> = self
            .conn()
            .query_row("SELECT goals FROM study_goals WHERE id = 1", [], |row| {
                row.get(0)
            })
            .optional()?;
        json.map(|json| serde_json::from_str(&json).map_err(failed))
            .transpose()
    }

    fn forget_study_goals(&self) -> Result<(), PortError> {
        self.conn().execute("DELETE FROM study_goals", [])?;
        Ok(())
    }
}

fn event(row: &Row) -> rusqlite::Result<ActivityEvent> {
    let activity = match row.get::<_, Option<String>>(3)? {
        None => Activity::Afk,
        Some(app) => Activity::Window {
            app,
            title: row.get(4)?,
            url: row.get(5)?,
        },
    };
    Ok(ActivityEvent {
        id: row.get(0)?,
        start: time(row.get(1)?),
        end: time(row.get(2)?),
        activity,
    })
}

fn millis(at: SystemTime) -> i64 {
    at.duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as i64)
}

fn time(millis: i64) -> SystemTime {
    UNIX_EPOCH + Duration::from_millis(millis.max(0) as u64)
}

//! Where Qwen runs on the processor, too slow to wait for, it says only what is new and plays, once, as soon as it is
//! written (RF-35): an exercise, a manual's section, a card. What it could not say then is Piper's for good.

use std::sync::Arc;

use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use super::voice::{Voice, asked, with_qwen};
use crate::adapters::speaking::Recipe;
use crate::adapters::studyaid::events::Event;
use crate::adapters::studyaid::{ApiRequest, Backend, Verb};

/// The server tells of something new.
pub fn heard(app: &AppHandle, news: &Event) {
    let Some(voice) = app.try_state::<Voice>().filter(|voice| voice.qwen.ahead()) else {
        return;
    };
    let (app, news, cut) = (app.clone(), news.clone(), voice.qwen.cuts());
    tauri::async_runtime::spawn(async move {
        let backend = app.state::<Arc<Backend>>().inner().clone();
        let Some(new) = to_say(&backend, &news).await else {
            return;
        };
        let voice = app.state::<Voice>();
        let _making = voice.making.lock().await;
        for together in new {
            if let Err(e) = voice.say_ahead(&backend, together, cut.clone()).await {
                log::info!("studyAid's voice: Qwen did not say what is new: {e}");
            }
        }
        // Nobody waits for the next: its memory is for others.
        with_qwen(&app, |qwen| qwen.rest());
    });
}

/// What there is to say in what `news` tells of, each with what is heard together with it. `None`: nothing, or not all of
/// it could be had.
pub async fn to_say(backend: &Backend, news: &Event) -> Option<Vec<Vec<Recipe>>> {
    let Event { event, data } = news;
    let listed = |name: &str| {
        data[name]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
    };
    let new = match event.as_str() {
        "exercise_generated" => vec![of_exercise(backend, data["exerciseId"].as_str()?).await?],
        "cards_added" => (listed("cards"))
            .map(|id| vec![ApiRequest::get(format!("/api/cards/{id}/audio"))])
            .collect(),
        "manual_written" => {
            let (track, level) = (data["track"].as_str()?, data["level"].as_u64()?);
            let sections: Vec<_> = listed("sections").collect();
            of_manual(backend, track, level, &sections).await?
        }
        _ => return None,
    };
    let mut all = Vec::new();
    for together in new {
        let mut recipes = Vec::new();
        for request in together {
            let reply = asked(backend, &request).await.ok()?;
            match reply.status {
                200 => recipes.push(reply.json::<Recipe>().ok()?),
                // Nothing plays there; or only once the student has said it, and then Piper says it.
                404 | 409 => {}
                _ => return None,
            }
        }
        // A person says those.
        recipes.retain(|recipe| recipe.recording.is_none());
        all.push(recipes);
    }
    all.retain(|recipes| !recipes.is_empty());
    (!all.is_empty()).then_some(all)
}

/// Every part and every case of its lesson: the server says which ones play.
async fn of_exercise(backend: &Backend, id: &str) -> Option<Vec<ApiRequest>> {
    let at = format!("/api/exercises/{id}");
    let work = ApiRequest::get(format!("{at}/files/work.json"));
    let work = backend.send(&work).await.ok()?;
    let work: Value = match work.status {
        // Nothing to fill in.
        404 => Value::Null,
        _ => serde_json::from_str(work.accepted().ok()?.json::<Value>().ok()?["content"].as_str()?)
            .ok()?,
    };
    let learn: Value = backend.read(&format!("{at}/learn")).await.ok()?;
    let parts = ids(&work["parts"]).map(|part| format!("{at}/parts/{part}/audio"));
    let blocks = learn["lesson"]["blocks"].as_array().into_iter().flatten();
    let cases = blocks
        .flat_map(|block| ids(&block["items"]))
        .flat_map(|item| {
            ["first", "follow-up"].map(|case| format!("{at}/lesson/{item}/{case}/audio"))
        });
    Some(parts.chain(cases).map(ApiRequest::get).collect())
}

fn ids(list: &Value) -> impl Iterator<Item = &str> {
    (list.as_array().into_iter().flatten()).filter_map(|one| one["id"].as_str())
}

/// The words of `sections` that have a button to hear them, each by itself.
async fn of_manual(
    backend: &Backend,
    track: &str,
    level: u64,
    sections: &[&str],
) -> Option<Vec<Vec<ApiRequest>>> {
    if sections.is_empty() {
        return None;
    }
    let curriculum: Value = backend.read("/api/curriculum").await.ok()?;
    let mut tracks = curriculum["tracks"].as_array()?.iter();
    let language = tracks.find(|its| its["id"] == track)?["targetLanguage"].as_str()?;
    let manual: Value = backend
        .read(&format!("/api/manual/{track}/{level}"))
        .await
        .ok()?;
    let chapters = manual["chapters"].as_array()?.iter();
    let written = chapters
        .flat_map(|chapter| chapter["sections"].as_array().into_iter().flatten())
        .filter(|section| {
            section["id"]
                .as_str()
                .is_some_and(|id| sections.contains(&id))
        })
        .flat_map(|section| section["blocks"].as_array().into_iter().flatten())
        .filter_map(|block| block["body"].as_str());
    Some(
        written
            .flat_map(|body| words(body, language))
            .map(|word| vec![word])
            .collect(),
    )
}

/// Those of its `say` and `mouth` blocks (`app/shared/sounds.ts`) that no recording says.
fn words(body: &str, language: &str) -> Vec<ApiRequest> {
    let (mut words, mut fence) = (Vec::new(), None);
    for line in body.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix("```") {
            fence = fence.is_none().then_some(name);
            continue;
        }
        let of: Vec<_> = line.split('|').map(str::trim).collect();
        let (word, language) = match (fence, &of[..]) {
            (_, [""]) => continue,
            (Some("say"), _) => (line, language),
            (Some("mouth"), [sound, word]) => (
                *word,
                sound.split_once('@').map_or(language, |(_, its)| its),
            ),
            _ => continue,
        };
        words.push(ApiRequest {
            method: Verb::Post,
            path: "/api/tts".into(),
            body: Some(json!({ "text": word, "language": language })),
        });
    }
    words
}

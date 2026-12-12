//! The fast check before Claude (RF-44): which of the others' finished lines may be asking me something. It lets
//! through more than it should, as Claude confirms each one; what it must stop is the call on every "¿no?".

use std::time::{Duration, Instant};

/// Never more than one chime per meeting in this long.
pub const CHIME_GAP: Duration = Duration::from_secs(10);

/// Tags that end a sentence without asking anything ("…, ¿no?", "right?").
const TAGS: &[&str] = &[
    "no", "verdad", "cierto", "sí", "si", "ok", "okay", "vale", "claro", "eh", "right", "yeah",
    "yes", "correct", "isn't", "it", "is", "ya", "listo", "bueno",
];
/// Asking for something without a question mark, in Spanish and English.
const REQUESTS: &[&str] = &[
    "puedes",
    "podrías",
    "podrias",
    "podés",
    "pueden",
    "podrían",
    "necesito que",
    "me mandas",
    "me envías",
    "me envias",
    "me pasas",
    "me confirmas",
    "nos cuentas",
    "cuéntanos",
    "dime",
    "can you",
    "could you",
    "would you",
    "will you",
    "please send",
    "let me know",
    "tell us",
    "send me",
];

/// Whether a line someone else said may ask me (`my_name`, from Meetings settings › General › Your name) something: by my
/// name, with an explicit request, or with a real question (not a tag like "¿no?") of three words or more.
pub fn may_ask_me(text: &str, my_name: Option<&str>) -> bool {
    let lower = text.to_lowercase();
    let words: Vec<&str> = lower
        .split(|c: char| !c.is_alphanumeric() && c != '\'')
        .filter(|w| !w.is_empty())
        .collect();
    if words.len() < 2 && !lower.contains('?') {
        return false;
    }
    let named = my_name
        .and_then(|name| name.split_whitespace().next())
        .map(str::to_lowercase)
        .is_some_and(|first| first.chars().count() >= 3 && words.contains(&first.as_str()));
    let padded = format!(" {} ", words.join(" "));
    let request = REQUESTS.iter().any(|r| padded.contains(&format!(" {r} ")));
    named || request || (words.len() >= 3 && asks(&lower))
}

/// A question mark that closes a real question: what it closes, from its last comma, isn't only tags.
fn asks(lower: &str) -> bool {
    let mut parts: Vec<&str> = lower.split('?').collect();
    parts.pop(); // after the last '?'
    parts.iter().any(|part| {
        let clause = part.rsplit([',', '.', ';', ':']).next().unwrap_or(part);
        let words: Vec<&str> = clause
            .split(|c: char| !c.is_alphanumeric() && c != '\'')
            .filter(|w| !w.is_empty())
            .collect();
        !words.is_empty() && !words.iter().all(|w| TAGS.contains(w))
    })
}

/// When a meeting last chimed.
#[derive(Default)]
pub struct Cooldown(Option<Instant>);

impl Cooldown {
    /// Whether it may chime `now`; if so, `now` is its last chime.
    pub fn ring(&mut self, now: Instant) -> bool {
        if self
            .0
            .is_some_and(|last| now.duration_since(last) < CHIME_GAP)
        {
            return false;
        }
        self.0 = Some(now);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The gate before Claude, with lines a meeting really has (RF-44).
    #[test]
    fn lets_through_only_what_may_ask_me() {
        let me = Some("Wilson Pérez");
        for asked in [
            "Wilson, ¿qué opinas de la fecha?",
            "Wilson tú te encargas del informe",
            "¿Puedes enviarlo antes del viernes?",
            "Puedes mandarnos la cotización hoy",
            "Can you share your screen?",
            "So what do you think about the budget?",
            "¿Y el despliegue cuándo lo tienes listo?",
        ] {
            assert!(may_ask_me(asked, me), "should ask: {asked}");
        }
        for not_asked in [
            "¿no?",
            "Lo cerramos el viernes, ¿no?",
            "Queda para el 18, ¿verdad?",
            "That's the plan, right?",
            "Sí, claro.",
            "Entonces el 18 queda como fecha de entrega.",
            "¿Sí?",
            "Okay",
        ] {
            assert!(!may_ask_me(not_asked, me), "should not ask: {not_asked}");
        }
    }

    #[test]
    fn chimes_at_most_once_per_gap() {
        let start = Instant::now();
        let mut cooldown = Cooldown::default();
        assert!(cooldown.ring(start));
        assert!(!cooldown.ring(start + Duration::from_secs(4)));
        assert!(cooldown.ring(start + CHIME_GAP));
    }
}

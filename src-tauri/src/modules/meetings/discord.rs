//! RF-31: which Discord server a call is in, guessed from the window title. Discord titles its
//! window `#channel | Server - Discord` (newer builds: `Discord | #channel | Server`); a direct
//! message has no server part. Only a guess: the user confirms or corrects it when the call ends.

pub fn guess_server(title: &str) -> Option<String> {
    let title = title.trim();
    let title = title
        .strip_suffix(" - Discord")
        .or_else(|| title.strip_prefix("Discord | "))
        .unwrap_or(title);
    let parts: Vec<&str> = title.split(" | ").map(str::trim).collect();
    let [_, .., server] = parts.as_slice() else {
        return None;
    };
    (!server.is_empty() && !server.starts_with('@') && *server != "Discord")
        .then(|| server.to_string())
}

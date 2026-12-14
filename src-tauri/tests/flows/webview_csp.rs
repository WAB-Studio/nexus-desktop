//! RNF-08: the app pages' CSP pins `base-uri` and `form-action`, which don't fall back to `default-src`.

use serde_json::Value;

#[test]
fn the_app_pages_csp_pins_base_and_form_targets() {
    let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
    let csp = conf["app"]["security"]["csp"].as_str().unwrap();
    let directives: Vec<&str> = csp.split(';').map(str::trim).collect();
    assert!(directives.contains(&"base-uri 'self'"), "{csp}");
    // Every native form handles its submit in script; none posts anywhere.
    assert!(directives.contains(&"form-action 'none'"), "{csp}");
}

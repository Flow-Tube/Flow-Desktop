use std::sync::Mutex;
use std::time::Duration;

use serde_json::{Value, json};
use tracing::{info, warn};

use super::{Solved, Solver};
use crate::api::innertube::core::{hidden_webview, player_js};

/// yt-dlp's solver and the parser it uses, as released.
pub const CORE_JS: &str = include_str!("yt.solver.core.min.js");
pub const LIB_JS: &str = include_str!("yt.solver.lib.min.js");

/// Parsing a 3 MB player takes a second or two. The remote decoder is asked after this.
const SOLVE_TIMEOUT: Duration = Duration::from_secs(12);

/// The player version the solver failed on. It would fail the same way until `YouTube` ships
/// another, so it is left alone until then.
static FAILED_PLAYER: Mutex<Option<String>> = Mutex::new(None);

fn failed_player() -> Option<String> {
    FAILED_PLAYER
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
}

pub(super) async fn open() -> Option<Solver> {
    hidden_webview::app_handle()?;
    let (player_id, signature_timestamp) = player_js::current().await?;
    (failed_player().as_ref() != Some(&player_id)).then_some(Solver::OnDevice {
        player_id,
        signature_timestamp,
    })
}

pub(super) async fn solve(player_id: &str, signatures: &[String], n: &[String]) -> Option<Solved> {
    if signatures.is_empty() && n.is_empty() {
        return Some(Solved::default());
    }
    let started = std::time::Instant::now();
    let requests = json!([
        { "type": "sig", "challenges": signatures },
        { "type": "n", "challenges": n },
    ])
    .to_string();
    let solved = hidden_webview::run(
        "flow-signature-solver",
        "/sigsolve",
        &[("player", player_id), ("requests", &requests)],
        SOLVE_TIMEOUT,
    )
    .await
    .and_then(|result| parse_responses(result.get("responses")?));
    let Some(solved) = solved.filter(|solved| is_whole(solved, signatures, n)) else {
        warn!(player = %player_id, "Signatures not solved on this device");
        *FAILED_PLAYER
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(player_id.to_owned());
        return None;
    };
    info!(player = %player_id, elapsed_ms = started.elapsed().as_millis(), "Signatures solved on this device");
    Some(solved)
}

fn is_whole(solved: &Solved, signatures: &[String], n: &[String]) -> bool {
    signatures
        .iter()
        .all(|signature| solved.signatures.contains_key(signature))
        && n.iter().all(|n| solved.n.contains_key(n))
}

/// The solver's answers, in the order of the requests: `{"type":"result","data":{"<challenge>":
/// "<solved>"}}`, or `{"type":"error"}`. A value given back as it came wasn't solved.
fn parse_responses(responses: &str) -> Option<Solved> {
    let responses: Value = serde_json::from_str(responses).ok()?;
    let solved = |at: usize| {
        responses[at]["data"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(challenge, value)| Some((challenge.clone(), value.as_str()?.to_owned())))
            .filter(|(challenge, value)| !value.is_empty() && value != challenge)
            .collect()
    };
    Some(Solved {
        signatures: solved(0),
        n: solved(1),
    })
}

/// The page the proxy serves at `/sigsolve`. The solver points `location` at `YouTube` before it
/// runs the player, which would navigate a page away, so it runs in a worker, where `location`
/// can't be set. The CSP lets it reach nothing except the local proxy.
pub const PAGE_HTML: &str = r"<!doctype html>
<html><head><meta charset='utf-8'>
<meta http-equiv='Content-Security-Policy' content='default-src &#39;none&#39;; script-src &#39;unsafe-inline&#39; &#39;unsafe-eval&#39; blob:; worker-src blob:; connect-src http://127.0.0.1:*;'>
</head><body><script>
(function () {
  'use strict';
  var params = new URLSearchParams(location.search);
  var id = params.get('id');
  function report(query) { try { fetch('/webviewresult?id=' + encodeURIComponent(id) + '&' + query); } catch (e) {} }
  function fail(message) { report('error=' + encodeURIComponent(String(message).slice(0, 300))); }
  function text(path) {
    return fetch(path).then(function (response) {
      if (!response.ok) throw new Error(path.split('?')[0] + ' ' + response.status);
      return response.text();
    });
  }
  Promise.all([
    text('/sigsolve/lib.js'),
    text('/sigsolve/core.js'),
    text('/nsolve/player.js?player=' + encodeURIComponent(params.get('player')))
  ]).then(function (sources) {
    var code = sources[0] + '\nself.require = function (name) { return lib.lib[name]; };\n' + sources[1] + '\n' +
      'onmessage = function (event) {\n' +
      '  try { postMessage({ responses: (jsc.default || jsc)(event.data).responses }); }\n' +
      '  catch (error) { postMessage({ error: String((error && error.message) || error) }); }\n' +
      '};';
    var worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    worker.onmessage = function (event) {
      if (event.data.error) fail(event.data.error);
      else report('responses=' + encodeURIComponent(JSON.stringify(event.data.responses)));
    };
    worker.onerror = function (event) { fail('worker: ' + event.message); };
    worker.postMessage({ type: 'player', player: sources[2], requests: JSON.parse(params.get('requests')), output_preprocessed: false });
  }).catch(fail);
})();
</script></body></html>";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_read_in_the_order_they_were_asked() {
        let solved = parse_responses(
            r#"[{"type":"result","data":{"abc":"cba"}},{"type":"result","data":{"n1":"solved"}}]"#,
        )
        .unwrap();
        assert_eq!(solved.signatures["abc"], "cba");
        assert_eq!(solved.n["n1"], "solved");
        assert!(is_whole(&solved, &["abc".into()], &["n1".into()]));
        assert!(!is_whole(&solved, &["abc".into(), "def".into()], &[]));
    }

    #[test]
    fn an_error_or_an_echo_is_no_answer() {
        let solved = parse_responses(
            r#"[{"type":"error","error":"no"},{"type":"result","data":{"n1":"n1"}}]"#,
        )
        .unwrap();
        assert!(solved.signatures.is_empty() && solved.n.is_empty());
        assert!(parse_responses("not json").is_none());
    }

    #[test]
    fn the_bundled_solver_is_the_released_one() {
        assert!(CORE_JS.contains("https://github.com/yt-dlp/ejs"));
        assert!(LIB_JS.contains("License: MIT") && LIB_JS.contains("License: ISC"));
    }
}

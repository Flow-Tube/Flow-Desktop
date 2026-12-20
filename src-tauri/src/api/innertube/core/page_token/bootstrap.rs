//! What a `YouTube` home page hands its own player for attestation: the `BotGuard`
//! challenge it embeds (`window.ytAtN`), the visitor it was served for, its
//! `EVENT_ID`, and which value its experiment flags bind the PO token to.
//!
//! Ported from Flow for Android's `PageBootstrap`.

use serde_json::{Map, Value};

const CONFIG_CALL: &str = "ytcfg.set";
const CHALLENGE_CALL: &str = "window.ytAtN";

/// What the PO token must be minted for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Binding {
    /// The video id.
    Content,
    /// The visitor the page was served for.
    Session,
}

/// Where the page keeps the `BotGuard` interpreter.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Interpreter {
    Inline(String),
    Url(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageBootstrap {
    pub visitor_data: String,
    pub event_id: String,
    pub binding: Binding,
    pub program: String,
    pub global_name: String,
    pub interpreter: Interpreter,
}

struct Challenge {
    program: String,
    global_name: String,
    interpreter: Interpreter,
}

impl PageBootstrap {
    /// Reads `html`, served to `client_name`, whose player settings are under
    /// `watch_config`. The error names the missing piece and quotes nothing.
    pub fn parse(html: &str, client_name: &str, watch_config: &str) -> Result<Self, &'static str> {
        let (challenge_at, challenge) = object_calls(html, CHALLENGE_CALL)
            .into_iter()
            .find_map(|(at, argument)| Some((at, parse_challenge(argument)?)))
            .ok_or("no attestation challenge")?;
        let configs: Vec<Map<String, Value>> = object_calls(html, CONFIG_CALL)
            .into_iter()
            .filter(|(at, _)| *at < challenge_at)
            .filter_map(|(_, argument)| serde_json::from_str(argument).ok())
            .collect();
        let config = configs
            .iter()
            .rev()
            .find(|config| config.contains_key("INNERTUBE_CONTEXT"))
            .ok_or("no client context")?;
        if config["INNERTUBE_CONTEXT"]["client"]["clientName"].as_str() != Some(client_name) {
            return Err("served for another client");
        }
        let event_id = configs
            .iter()
            .rev()
            .find_map(|config| text(config.get("EVENT_ID")))
            .ok_or("no event id")?;
        let visitor_data = text(config.get("EOM_VISITOR_DATA"))
            .or_else(|| text(config.get("VISITOR_DATA")))
            .ok_or("no visitor data")?
            .replace("%3D", "=")
            .replace("%3d", "=");
        let watch = config
            .get("WEB_PLAYER_CONTEXT_CONFIGS")
            .and_then(|configs| configs.get(watch_config));
        Ok(Self {
            visitor_data,
            event_id,
            binding: binding(watch).ok_or("no token binding")?,
            program: challenge.program,
            global_name: challenge.global_name,
            interpreter: challenge.interpreter,
        })
    }
}

/// The page without player settings still binds its tokens to the video.
fn binding(watch: Option<&Value>) -> Option<Binding> {
    let Some(watch) = watch else {
        return Some(Binding::Content);
    };
    let flags = watch["serializedExperimentFlags"]
        .as_str()
        .unwrap_or_default();
    let enabled = |name: &str| {
        flags.split('&').any(|flag| {
            flag == name
                || flag
                    .strip_prefix(name)
                    .is_some_and(|value| value == "=true")
        })
    };
    if enabled("html5_generate_content_po_token") {
        Some(Binding::Content)
    } else if enabled("html5_generate_session_po_token") {
        Some(Binding::Session)
    } else {
        None
    }
}

fn text(value: Option<&Value>) -> Option<String> {
    value?
        .as_str()
        .filter(|value| !value.is_empty())
        .map(ToOwned::to_owned)
}

/// The challenge inside `window.ytAtN({…, 'R': '<escaped JSON>'})`.
fn parse_challenge(argument: &str) -> Option<Challenge> {
    let raw = escaped_property(argument, 'R')?;
    let parsed: Value = serde_json::from_str(&raw).ok()?;
    let challenge = &parsed["bgChallenge"];
    let inline = text(
        challenge["interpreterJavascript"].get("privateDoNotAccessOrElseSafeScriptWrappedValue"),
    );
    let url = text(
        challenge["interpreterUrl"].get("privateDoNotAccessOrElseTrustedResourceUrlWrappedValue"),
    )
    .map(|url| {
        if url.starts_with("//") {
            format!("https:{url}")
        } else {
            url
        }
    });
    Some(Challenge {
        program: text(challenge.get("program"))?,
        global_name: text(challenge.get("globalName"))?,
        interpreter: inline
            .map(Interpreter::Inline)
            .or_else(|| url.map(Interpreter::Url))?,
    })
}

/// The decoded string value of the quoted property `name` in a JS object literal.
fn escaped_property(source: &str, name: char) -> Option<String> {
    for quote in ['\'', '"'] {
        let key = format!("{quote}{name}{quote}");
        for (at, _) in source.match_indices(&key) {
            let value = source[at + key.len()..]
                .trim_start()
                .strip_prefix(':')
                .map(str::trim_start);
            let Some(value) = value else { continue };
            let Some(open) = value.chars().next().filter(|c| matches!(c, '\'' | '"')) else {
                continue;
            };
            return decode_js_string(&value[1..], open);
        }
    }
    None
}

/// Reads a JS string literal up to its closing `quote`.
fn decode_js_string(source: &str, quote: char) -> Option<String> {
    // Escapes are UTF-16 code units, so an astral character is two of them.
    let mut units: Vec<u16> = Vec::with_capacity(source.len());
    let push = |units: &mut Vec<u16>, c: char| {
        units.extend_from_slice(c.encode_utf16(&mut [0; 2]));
    };
    let mut chars = source.chars();
    while let Some(c) = chars.next() {
        if c == quote {
            return String::from_utf16(&units).ok();
        }
        if c != '\\' {
            push(&mut units, c);
            continue;
        }
        match chars.next()? {
            'b' => push(&mut units, '\u{8}'),
            'f' => push(&mut units, '\u{c}'),
            'n' => push(&mut units, '\n'),
            'r' => push(&mut units, '\r'),
            't' => push(&mut units, '\t'),
            'v' => push(&mut units, '\u{b}'),
            'x' => units.push(hex(&mut chars, 2)?),
            'u' => units.push(hex(&mut chars, 4)?),
            '\n' => {}
            other => push(&mut units, other),
        }
    }
    None
}

fn hex(chars: &mut std::str::Chars<'_>, digits: usize) -> Option<u16> {
    let code: String = chars.take(digits).collect();
    (code.len() == digits)
        .then(|| u16::from_str_radix(&code, 16).ok())
        .flatten()
}

/// Every `callee({…})` in `source`, as its position and the object literal.
fn object_calls<'a>(source: &'a str, callee: &str) -> Vec<(usize, &'a str)> {
    let mut calls = Vec::new();
    let mut from = 0;
    while let Some(found) = source[from..].find(callee) {
        let start = from + found;
        from = start + callee.len();
        let argument = source[from..]
            .trim_start()
            .strip_prefix('(')
            .map(str::trim_start)
            .filter(|argument| argument.starts_with('{'));
        let Some(argument) = argument else { continue };
        let Some(length) = object_length(argument) else {
            continue;
        };
        calls.push((start, &argument[..length]));
        from = source.len() - argument.len() + length;
    }
    calls
}

/// Length of the object literal `source` starts with, braces in strings aside.
fn object_length(source: &str) -> Option<usize> {
    let mut depth = 0usize;
    let mut quote = None;
    let mut escaped = false;
    for (at, byte) in source.bytes().enumerate() {
        if let Some(open) = quote {
            match byte {
                _ if escaped => escaped = false,
                b'\\' => escaped = true,
                _ if byte == open => quote = None,
                _ => {}
            }
            continue;
        }
        match byte {
            b'\'' | b'"' => quote = Some(byte),
            b'{' => depth += 1,
            b'}' => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    return Some(at + 1);
                }
            }
            _ => {}
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const WATCH: &str = "WATCH_CONFIG";

    /// A made-up home page in the shape YouTube serves.
    fn page(flags: &str, interpreter: &str) -> String {
        let challenge =
            r#"{"bgChallenge":{"program":"pro}gram","globalName":"vmName",INTERPRETER}}"#
                .replace("INTERPRETER", interpreter)
                .replace('"', r"\x22")
                .replace('}', r"\x7d");
        format!(
            r#"<script>ytcfg.set({{"EVENT_ID":"event-1","note":"a }} brace"}});
            ytcfg.set({{"VISITOR_DATA":"plain","EOM_VISITOR_DATA":"visitor%3D%3D",
              "INNERTUBE_CONTEXT":{{"client":{{"clientName":"WEB","clientVersion":"2.1"}}}},
              "WEB_PLAYER_CONTEXT_CONFIGS":{{"WATCH_CONFIG":{{"serializedExperimentFlags":"{flags}"}}}}}});
            window.ytAtN = function(){{}}; window.ytAtN({{'Q': 1, 'R': '{challenge}'}});</script>"#
        )
    }

    const BY_URL: &str = r#""interpreterUrl":{"privateDoNotAccessOrElseTrustedResourceUrlWrappedValue":"//www.google.com/js/th/vm.js"}"#;

    #[test]
    fn reads_the_challenge_and_the_identity_it_was_served_with() {
        let boot = PageBootstrap::parse(
            &page("a=b&html5_generate_content_po_token=true", BY_URL),
            "WEB",
            WATCH,
        )
        .unwrap();
        assert_eq!(boot.visitor_data, "visitor==");
        assert_eq!(boot.event_id, "event-1");
        assert_eq!(boot.binding, Binding::Content);
        assert_eq!(boot.program, "pro}gram");
        assert_eq!(boot.global_name, "vmName");
        assert_eq!(
            boot.interpreter,
            Interpreter::Url("https://www.google.com/js/th/vm.js".into())
        );
    }

    #[test]
    fn an_inline_interpreter_wins_over_its_url() {
        let both = format!(
            r#""interpreterJavascript":{{"privateDoNotAccessOrElseSafeScriptWrappedValue":"run()"}},{BY_URL}"#
        );
        let boot = PageBootstrap::parse(
            &page("html5_generate_content_po_token=true", &both),
            "WEB",
            WATCH,
        )
        .unwrap();
        assert_eq!(boot.interpreter, Interpreter::Inline("run()".into()));
    }

    #[test]
    fn the_flags_decide_what_the_token_is_bound_to() {
        let binding = |flags: &str, config: &str| {
            PageBootstrap::parse(&page(flags, BY_URL), "WEB", config).map(|boot| boot.binding)
        };
        assert_eq!(
            binding(
                "html5_generate_session_po_token=true&html5_generate_content_po_token=true",
                WATCH
            ),
            Ok(Binding::Content)
        );
        assert_eq!(
            binding(
                "html5_generate_content_po_token=false&html5_generate_session_po_token=true",
                WATCH
            ),
            Ok(Binding::Session)
        );
        assert_eq!(binding("other=true", WATCH), Err("no token binding"));
        assert_eq!(binding("other=true", "ABSENT"), Ok(Binding::Content));
    }

    #[test]
    fn a_page_for_another_client_or_without_a_challenge_is_refused() {
        let html = page("html5_generate_content_po_token=true", BY_URL);
        assert_eq!(
            PageBootstrap::parse(&html, "MWEB", WATCH),
            Err("served for another client")
        );
        assert_eq!(
            PageBootstrap::parse("<html></html>", "WEB", WATCH),
            Err("no attestation challenge")
        );
        // A truncated download must not panic on an unclosed literal.
        for end in (0..html.len()).step_by(7) {
            let _ = PageBootstrap::parse(&html[..end], "WEB", WATCH);
        }
    }

    #[test]
    fn js_escapes_are_decoded() {
        assert_eq!(
            decode_js_string(r#"a\x22\u00e9\ud83d\ude00\/\n' rest"#, '\''),
            Some("a\"é😀/\n".into())
        );
        assert_eq!(decode_js_string("never closed", '\''), None);
        assert_eq!(decode_js_string(r"bad \x2", '\''), None);
    }
}

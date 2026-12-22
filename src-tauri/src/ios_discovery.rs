//! User-chosen recommendation exploration breadth ("Discovery appetite") for FlowNeuro.
//!
//! Keeps a lock-free atomic preference loaded at startup from `BACKEND_SETTINGS` and updated
//! whenever `discovery_appetite` is saved. `Balanced` leaves upstream FlowNeuro weights untouched
//! so all golden ranking tests remain bit-for-bit identical.

use std::sync::atomic::{AtomicU8, Ordering};

use crate::flow_neuro::scoring::FlowPersona;

pub const SETTING_KEY: &str = "discovery_appetite";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum DiscoveryAppetite {
    Focused = 0,
    Balanced = 1,
    Exploratory = 2,
}

static APPETITE: AtomicU8 = AtomicU8::new(DiscoveryAppetite::Balanced as u8);

#[must_use]
pub fn parse(value: Option<&str>) -> DiscoveryAppetite {
    match value.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("focused") => DiscoveryAppetite::Focused,
        Some("exploratory") => DiscoveryAppetite::Exploratory,
        _ => DiscoveryAppetite::Balanced,
    }
}

#[must_use]
pub fn current() -> DiscoveryAppetite {
    match APPETITE.load(Ordering::Relaxed) {
        0 => DiscoveryAppetite::Focused,
        2 => DiscoveryAppetite::Exploratory,
        _ => DiscoveryAppetite::Balanced,
    }
}

pub fn set(appetite: DiscoveryAppetite) {
    APPETITE.store(appetite as u8, Ordering::Relaxed);
}

pub fn apply_setting(key: &str, value: Option<&str>) -> bool {
    if key != SETTING_KEY {
        return false;
    }
    set(parse(value));
    true
}

/// Scales the ranker's Beta-posterior exploration weight.
#[must_use]
pub fn adjust_explore_weight(base: f64) -> f64 {
    match current() {
        DiscoveryAppetite::Balanced => base,
        DiscoveryAppetite::Focused => (base * 0.35).clamp(0.0, 1.0),
        DiscoveryAppetite::Exploratory => {
            if base <= 0.0 {
                0.0
            } else {
                (base * 1.5).clamp(0.85, 1.4)
            }
        }
    }
}

/// Scales the novelty term weight in `ScoringParams`.
#[must_use]
pub fn adjust_novelty_weight(base: f64) -> f64 {
    match current() {
        DiscoveryAppetite::Balanced => base,
        DiscoveryAppetite::Focused => base * 0.5,
        DiscoveryAppetite::Exploratory => base * 1.45,
    }
}

/// Scales feed shuffle jitter so Focused stays steady and Exploratory varies more.
#[must_use]
pub fn adjust_jitter(base: f64) -> f64 {
    match current() {
        DiscoveryAppetite::Balanced => base,
        DiscoveryAppetite::Focused => base * 0.6,
        DiscoveryAppetite::Exploratory => base * 1.35,
    }
}

/// Extra unrelated exploration slots passed to smart diversity reranking.
#[must_use]
pub fn adjust_extra_exploration(base: usize) -> usize {
    match current() {
        DiscoveryAppetite::Balanced => base,
        DiscoveryAppetite::Focused => 0,
        DiscoveryAppetite::Exploratory => base.max(1),
    }
}

/// Tunes the persona passed to discovery query generation without disrupting cold-start (`Initiate`).
#[must_use]
pub fn adjust_discovery_persona(persona: FlowPersona) -> FlowPersona {
    if matches!(persona, FlowPersona::Initiate) {
        return persona;
    }
    match current() {
        DiscoveryAppetite::Balanced => persona,
        DiscoveryAppetite::Focused => FlowPersona::Specialist,
        DiscoveryAppetite::Exploratory => FlowPersona::Explorer,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_and_unknown_values() {
        assert_eq!(parse(Some("focused")), DiscoveryAppetite::Focused);
        assert_eq!(parse(Some("FOCUSED")), DiscoveryAppetite::Focused);
        assert_eq!(parse(Some("exploratory")), DiscoveryAppetite::Exploratory);
        assert_eq!(parse(Some("balanced")), DiscoveryAppetite::Balanced);
        assert_eq!(parse(Some("something_else")), DiscoveryAppetite::Balanced);
        assert_eq!(parse(None), DiscoveryAppetite::Balanced);
    }

    #[test]
    fn balanced_is_identity_and_extremes_shift_weights() {
        set(DiscoveryAppetite::Balanced);
        assert!((adjust_explore_weight(0.6) - 0.6).abs() < f64::EPSILON);
        assert!((adjust_novelty_weight(0.2) - 0.2).abs() < f64::EPSILON);
        assert!((adjust_jitter(0.1) - 0.1).abs() < f64::EPSILON);
        assert_eq!(adjust_extra_exploration(0), 0);
        assert_eq!(adjust_discovery_persona(FlowPersona::Specialist), FlowPersona::Specialist);

        set(DiscoveryAppetite::Focused);
        assert!(adjust_explore_weight(0.6) < 0.3);
        assert!(adjust_novelty_weight(0.2) < 0.15);
        assert!(adjust_jitter(0.1) < 0.08);
        assert_eq!(adjust_extra_exploration(1), 0);
        assert_eq!(adjust_discovery_persona(FlowPersona::Explorer), FlowPersona::Specialist);
        assert_eq!(adjust_discovery_persona(FlowPersona::Initiate), FlowPersona::Initiate);

        set(DiscoveryAppetite::Exploratory);
        assert!(adjust_explore_weight(0.6) >= 0.85);
        assert!(adjust_novelty_weight(0.2) > 0.25);
        assert!(adjust_jitter(0.1) > 0.12);
        assert_eq!(adjust_extra_exploration(0), 1);
        assert_eq!(adjust_discovery_persona(FlowPersona::Specialist), FlowPersona::Explorer);
        assert_eq!(adjust_discovery_persona(FlowPersona::Initiate), FlowPersona::Initiate);

        // Leave default state clean for other tests in the same process.
        set(DiscoveryAppetite::Balanced);
    }

    #[test]
    fn apply_setting_handles_only_discovery_key() {
        assert!(!apply_setting("other_key", Some("focused")));
        assert!(apply_setting(SETTING_KEY, Some("exploratory")));
        assert_eq!(current(), DiscoveryAppetite::Exploratory);
        assert!(apply_setting(SETTING_KEY, Some("balanced")));
        assert_eq!(current(), DiscoveryAppetite::Balanced);
    }
}

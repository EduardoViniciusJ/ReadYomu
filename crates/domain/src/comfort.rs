//! Comfort while reading: the ruler, the warm light and the reminder to rest.
//! All of them are off until the user turns one on.

use serde::{Deserialize, Serialize};

use crate::DomainError;

/// Height of the band of the ruler, in CSS pixels.
pub const MIN_RULER_HEIGHT: u16 = 24;
pub const MAX_RULER_HEIGHT: u16 = 96;
/// Strength of the warm layer, in percent.
pub const MIN_WARM_INTENSITY: u8 = 10;
pub const MAX_WARM_INTENSITY: u8 = 60;
/// Minutes of reading between two reminders.
pub const MIN_REST_MINUTES: u16 = 5;
pub const MAX_REST_MINUTES: u16 = 120;
/// A time of day is in minutes since midnight.
pub const MINUTES_PER_DAY: u16 = 24 * 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WarmMode {
    Off,
    On,
    Schedule,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RulerSettings {
    enabled: bool,
    height: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WarmSettings {
    mode: WarmMode,
    /// Start and end of the schedule, in minutes since midnight.
    from: u16,
    to: u16,
    intensity: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct RestSettings {
    enabled: bool,
    minutes: u16,
}

/// What arrives from outside, before the limits are checked.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ComfortSettingsInput {
    pub ruler: RulerInput,
    pub warm: WarmInput,
    pub rest: RestInput,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RulerInput {
    pub enabled: bool,
    pub height: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WarmInput {
    pub mode: String,
    pub from: i64,
    pub to: i64,
    pub intensity: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RestInput {
    pub enabled: bool,
    pub minutes: i64,
}

/// Always within the limits: the only ways in are `default` and `try_from`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "ComfortSettingsInput")]
pub struct ComfortSettings {
    ruler: RulerSettings,
    warm: WarmSettings,
    rest: RestSettings,
}

impl Default for ComfortSettings {
    fn default() -> Self {
        Self {
            ruler: RulerSettings {
                enabled: false,
                height: 40,
            },
            warm: WarmSettings {
                mode: WarmMode::Off,
                from: 20 * 60,
                to: 7 * 60,
                intensity: 30,
            },
            rest: RestSettings {
                enabled: false,
                minutes: 25,
            },
        }
    }
}

impl TryFrom<ComfortSettingsInput> for ComfortSettings {
    type Error = DomainError;

    fn try_from(input: ComfortSettingsInput) -> Result<Self, DomainError> {
        Ok(Self {
            ruler: ruler(&input.ruler)?,
            warm: warm(&input.warm)?,
            rest: rest(&input.rest)?,
        })
    }
}

fn ruler(input: &RulerInput) -> Result<RulerSettings, DomainError> {
    Ok(RulerSettings {
        enabled: input.enabled,
        height: within(input.height, MIN_RULER_HEIGHT, MAX_RULER_HEIGHT)?,
    })
}

fn warm(input: &WarmInput) -> Result<WarmSettings, DomainError> {
    let mode = match input.mode.as_str() {
        "off" => WarmMode::Off,
        "on" => WarmMode::On,
        "schedule" => WarmMode::Schedule,
        _ => return Err(DomainError::InvalidComfortSettings),
    };
    let last = MINUTES_PER_DAY - 1;
    Ok(WarmSettings {
        mode,
        from: within(input.from, 0, last)?,
        to: within(input.to, 0, last)?,
        intensity: within(input.intensity, MIN_WARM_INTENSITY, MAX_WARM_INTENSITY)?,
    })
}

fn rest(input: &RestInput) -> Result<RestSettings, DomainError> {
    Ok(RestSettings {
        enabled: input.enabled,
        minutes: within(input.minutes, MIN_REST_MINUTES, MAX_REST_MINUTES)?,
    })
}

/// `value` as the smaller type, if it is between `least` and `most`.
fn within<T>(value: i64, least: T, most: T) -> Result<T, DomainError>
where
    T: TryFrom<i64> + PartialOrd,
{
    T::try_from(value)
        .ok()
        .filter(|value| *value >= least && *value <= most)
        .ok_or(DomainError::InvalidComfortSettings)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn valid() -> Value {
        json!({
            "ruler": { "enabled": true, "height": 40 },
            "warm": { "mode": "schedule", "from": 1320, "to": 360, "intensity": 30 },
            "rest": { "enabled": true, "minutes": 25 }
        })
    }

    fn check(section: &str, field: &str, value: Value) -> Result<ComfortSettings, DomainError> {
        let mut settings = valid();
        settings[section][field] = value;
        let input: ComfortSettingsInput = serde_json::from_value(settings).unwrap();
        ComfortSettings::try_from(input)
    }

    fn assert_limits(section: &str, field: &str, accepted: &[i64], refused: &[i64]) {
        for value in accepted {
            let result = check(section, field, json!(value));
            assert!(result.is_ok(), "{section}.{field} = {value}");
        }
        for value in refused {
            assert_eq!(
                check(section, field, json!(value)),
                Err(DomainError::InvalidComfortSettings),
                "{section}.{field} = {value}"
            );
        }
    }

    #[test]
    fn everything_is_off_at_first() {
        let settings = serde_json::to_value(ComfortSettings::default()).unwrap();
        assert_eq!(
            settings,
            json!({
                "ruler": { "enabled": false, "height": 40 },
                "warm": { "mode": "off", "from": 1200, "to": 420, "intensity": 30 },
                "rest": { "enabled": false, "minutes": 25 }
            })
        );
    }

    #[test]
    fn what_is_accepted_is_kept_as_it_came() {
        let settings: ComfortSettings = serde_json::from_value(valid()).unwrap();
        assert_eq!(serde_json::to_value(settings).unwrap(), valid());
    }

    #[test]
    fn the_ruler_has_a_height_within_limits() {
        assert_limits(
            "ruler",
            "height",
            &[24, 96],
            &[-1, 0, 23, 97, 65_576, i64::MAX],
        );
    }

    #[test]
    fn the_times_of_the_schedule_are_times_of_the_day() {
        for field in ["from", "to"] {
            assert_limits("warm", field, &[0, 1439], &[-1, 1440, 65_536]);
        }
    }

    #[test]
    fn the_warm_light_has_a_strength_within_limits() {
        assert_limits("warm", "intensity", &[10, 60], &[0, 9, 61, 266]);
    }

    #[test]
    fn the_reminder_to_rest_has_minutes_within_limits() {
        assert_limits("rest", "minutes", &[5, 120], &[-1, 0, 4, 121, 65_561]);
    }

    #[test]
    fn the_warm_light_is_off_on_or_on_schedule() {
        for mode in ["off", "on", "schedule"] {
            assert!(check("warm", "mode", json!(mode)).is_ok(), "{mode}");
        }
        for mode in ["", "On", "auto", " on"] {
            assert_eq!(
                check("warm", "mode", json!(mode)),
                Err(DomainError::InvalidComfortSettings),
                "{mode:?}"
            );
        }
    }

    #[test]
    fn an_unknown_field_is_refused() {
        let mut settings = valid();
        settings["ruler"]["color"] = json!("red");
        assert!(serde_json::from_value::<ComfortSettings>(settings).is_err());
    }
}

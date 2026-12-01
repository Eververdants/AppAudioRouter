//! Routing rules: a path pattern -> an ordered device list, applied to every
//! executable whose full image path matches.
//!
//! Route memory (`route_memory`) keys on the executable name and learns one
//! entry per program; a rule keys on where the executable lives and covers a
//! whole family at once ("everything under steamapps goes to the TV"). The
//! rule layer fills the gap memory leaves: an exe that carries a remembered
//! route is never touched by rules — the memory is the more specific answer.
//! Matching runs on the full image path inside Rust (`exe_path` never reaches
//! the frontend), and the result rides the session payload as a rule id the
//! frontend resolves against its own rule list.
//!
//! A pattern matches case-insensitively. The literal form (the default) is a
//! substring match — the pattern is escaped before compiling, so a user typing
//! `Program Files (x86)` means those characters, not a group; the regex form
//! compiles the pattern as written. Both are validated at save time: a regex
//! that cannot compile is refused, so the matcher never meets one.

use std::path::PathBuf;
use std::sync::Mutex;

use log::warn;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use super::file_io::{persist_json, read_or_default};

/// One routing rule: which paths, which devices, in which order.
///
/// `device_ids` is ordered like every other route list — the first id is the
/// primary output, the rest receive copies. An empty list or a list of devices
/// that are not present simply never produces a route.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RouteRule {
    /// Stable identity, minted by the frontend so edits upsert in place.
    pub id: String,
    /// What to match against the full image path (literal, or a regex when
    /// `is_regex`). Empty matches nothing.
    #[serde(default)]
    pub pattern: String,
    /// `true` to read `pattern` as a case-insensitive regex; `false` (the
    /// default) treats it as a literal substring.
    #[serde(default)]
    pub is_regex: bool,
    /// A disabled rule stays stored but matches nothing.
    #[serde(default = "default_enabled")]
    pub enabled: bool,
    /// Ordered targets, primary first. May be empty while the rule is being
    /// written.
    #[serde(default)]
    pub device_ids: Vec<String>,
}

fn default_enabled() -> bool {
    true
}

/// The persisted rule list, in the order the user created them. The first rule
/// whose pattern matches wins.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct RouteRuleMap {
    #[serde(default)]
    pub(super) rules: Vec<RouteRule>,
}

/// The compiled form of the rule list, rebuilt when the rules change.
#[derive(Default)]
struct RuleCache {
    generation: u64,
    compiled: Vec<CompiledRule>,
}

/// One rule with its pattern ready to run; `None` matcher = never matches.
#[derive(Clone)]
struct CompiledRule {
    id: String,
    matcher: Option<Regex>,
}

impl RouteRuleMap {
    /// Upsert by id: an existing id is replaced in place, keeping its position
    /// (rule order is the user's creation order, an edit must not reshuffle it);
    /// a new id joins at the end.
    pub(super) fn upsert(&mut self, rule: RouteRule) {
        match self
            .rules
            .iter_mut()
            .find(|existing| existing.id == rule.id)
        {
            Some(existing) => *existing = rule,
            None => self.rules.push(rule),
        }
    }

    /// Drop the rule with this id, if it is there.
    pub(super) fn remove(&mut self, id: &str) {
        self.rules.retain(|rule| rule.id != id);
    }

    /// Compile every enabled rule with a non-empty pattern.
    ///
    /// Literal patterns are escaped before compiling, so their characters mean
    /// themselves and matching is a case-insensitive substring test; regex
    /// patterns get the same case-insensitivity flag and nothing else. A pattern
    /// that fails to compile (it should have been refused at save time — this is
    /// a belt for hand-edited files) is skipped with one warning, not a panic.
    fn compile(rules: &[RouteRule]) -> Vec<CompiledRule> {
        rules
            .iter()
            .map(|rule| {
                let matcher = if rule.enabled && !rule.pattern.is_empty() {
                    let source = if rule.is_regex {
                        format!("(?i){}", rule.pattern)
                    } else {
                        format!("(?i){}", regex::escape(&rule.pattern))
                    };
                    match Regex::new(&source) {
                        Ok(re) => Some(re),
                        Err(e) => {
                            warn!(
                                "route rule {} does not compile ({e}); it matches nothing",
                                rule.id
                            );
                            None
                        }
                    }
                } else {
                    None
                };
                CompiledRule {
                    id: rule.id.clone(),
                    matcher,
                }
            })
            .collect()
    }
}

/// Manages the route rules config file (interior mutability for Tauri State).
pub struct RouteRulesConfig {
    inner: Mutex<RouteRulesInner>,
}

struct RouteRulesInner {
    path: PathBuf,
    rules: RouteRuleMap,
    /// Bumped on every mutation; the compiled cache belongs to one generation.
    generation: u64,
    cache: RuleCache,
}

impl RouteRulesConfig {
    /// Load config from the app data directory.
    pub fn load(app_handle: &AppHandle) -> Result<Self, String> {
        let path = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| format!("app_data_dir failed: {e}"))?
            .join("route-rules.json");

        let rules = read_or_default(&path);

        Ok(Self {
            inner: Mutex::new(RouteRulesInner {
                path,
                rules,
                generation: 0,
                cache: RuleCache::default(),
            }),
        })
    }

    /// The stored rules, in creation order.
    pub fn get(&self) -> Vec<RouteRule> {
        self.inner
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .rules
            .rules
            .clone()
    }

    /// Validate, store and persist one rule. A regex rule whose pattern does
    /// not compile is refused, and an id-less rule has nothing to upsert by.
    pub fn save(&self, rule: RouteRule) -> Result<(), String> {
        validate(&rule)?;
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        let previous = inner.rules.clone();
        inner.rules.upsert(rule);
        inner.commit(previous)
    }

    /// Remove a rule and persist. Removing an unknown id is fine — the desired
    /// end state (no such rule) already holds.
    pub fn delete(&self, id: &str) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        let previous = inner.rules.clone();
        inner.rules.remove(id);
        inner.commit(previous)
    }

    /// Drop every rule and persist — the "start clean" walk.
    pub fn clear(&self) -> Result<(), String> {
        let mut inner = self.inner.lock().map_err(|e| e.to_string())?;
        let previous = inner.rules.clone();
        inner.rules.rules.clear();
        inner.commit(previous)
    }

    /// A compiled snapshot of the current rules, for an enumeration pass that
    /// runs outside the config's lock.
    pub fn matcher(&self) -> RuleMatcher {
        let mut inner = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        RuleMatcher {
            compiled: inner.compiled().to_vec(),
        }
    }
}

impl RouteRulesInner {
    /// The compiled rule list, rebuilt when the generation says the list moved
    /// on. Compilation runs per rules change, not per session enumerated.
    ///
    /// The empty-cache arm is not redundant: `load` starts both the store and
    /// the cache at generation 0, so a rule file that was already on disk would
    /// otherwise keep the cache empty until the user's first save bumped the
    /// generation — every restart would silently disable every rule.
    fn compiled(&mut self) -> &[CompiledRule] {
        if self.cache.generation != self.generation
            || (self.cache.compiled.is_empty() && !self.rules.rules.is_empty())
        {
            self.cache.compiled = RouteRuleMap::compile(&self.rules.rules);
            self.cache.generation = self.generation;
        }
        &self.cache.compiled
    }

    /// Bump the cache generation and publish the new list.
    fn commit(&mut self, previous: RouteRuleMap) -> Result<(), String> {
        // The mutation already happened in `save`/`delete`/`clear`. Publish it
        // only when the file accepts it: otherwise put the list that was there
        // before the mutation back and leave the generation — and therefore the
        // compiled cache — on the rules the next launch will actually read.
        if let Err(e) = persist_json(&self.path, &self.rules) {
            self.rules = previous;
            return Err(e);
        }
        self.generation += 1;
        Ok(())
    }
}

/// A standalone snapshot of the compiled rules, for callers that cannot hold
/// the config's lock while they work — session enumeration runs on a blocking
/// thread and never touches the store after the snapshot.
#[derive(Default)]
pub struct RuleMatcher {
    compiled: Vec<CompiledRule>,
}

impl RuleMatcher {
    /// The id of the first enabled rule whose pattern matches `exe_path`, or
    /// `None`. First match wins, in creation order — the same walk the live
    /// config would run.
    pub fn matched_rule_for(&self, exe_path: &str) -> Option<String> {
        self.compiled
            .iter()
            .find(|rule| {
                rule.matcher
                    .as_ref()
                    .is_some_and(|re| re.is_match(exe_path))
            })
            .map(|rule| rule.id.clone())
    }
}

/// A rule is storable when its identity is real and its pattern compiles.
fn validate(rule: &RouteRule) -> Result<(), String> {
    if rule.id.trim().is_empty() {
        return Err("route rule has no id".to_string());
    }
    if rule.is_regex && !rule.pattern.is_empty() {
        Regex::new(&format!("(?i){}", rule.pattern))
            .map_err(|e| format!("route rule pattern does not compile: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(id: &str, pattern: &str, is_regex: bool) -> RouteRule {
        RouteRule {
            id: id.to_string(),
            pattern: pattern.to_string(),
            is_regex,
            enabled: true,
            device_ids: vec!["tv".to_string()],
        }
    }

    /// A literal pattern is a substring test on the whole path: the metacharacters
    /// a path is full of (spaces, parentheses) mean themselves, and the case of
    /// the file on disk is not the case the user typed.
    #[test]
    fn a_literal_pattern_matches_as_a_case_insensitive_substring() {
        let map = RouteRuleMap {
            rules: vec![rule("r1", "Program Files (x86)", false)],
        };
        let compiled = RouteRuleMap::compile(&map.rules);
        let matcher = compiled[0].matcher.as_ref().unwrap();

        assert!(matcher.is_match(r"C:\Program Files (x86)\Steam\steam.exe"));
        assert!(matcher.is_match(r"c:\program files (x86)\game\game.exe"));
        // Without the parentheses it is a different directory, not a match.
        assert!(!matcher.is_match(r"C:\Program Files\game\game.exe"));
    }

    /// The regex form compiles as written (plus case-insensitivity), which is
    /// the door for "everything under steamapps' common directory".
    #[test]
    fn a_regex_pattern_matches_as_a_regex() {
        let map = RouteRuleMap {
            rules: vec![rule("r1", r"steamapps[\\/]common", true)],
        };
        let compiled = RouteRuleMap::compile(&map.rules);
        let matcher = compiled[0].matcher.as_ref().unwrap();

        assert!(matcher.is_match(r"D:\Steam\steamapps\common\Game\game.exe"));
        assert!(!matcher.is_match(r"D:\Steam\steamapps\workshop\content\app.exe"));
    }

    /// A disabled rule, an empty pattern and a rule the store refused to compile
    /// all match nothing — the layer never routes on a rule the user turned off.
    #[test]
    fn a_rule_that_is_disabled_or_empty_or_uncompilable_matches_nothing() {
        let mut disabled = rule("r1", "steamapps", false);
        disabled.enabled = false;
        let empty = rule("r2", "", false);
        let broken = rule("r3", "([unclosed", true);

        let compiled = RouteRuleMap::compile(&[disabled, empty, broken]);
        assert!(compiled[0].matcher.is_none());
        assert!(compiled[1].matcher.is_none());
        assert!(compiled[2].matcher.is_none());
    }

    /// A rule file that was already on disk must match on the first
    /// enumeration after startup. `load` starts the store and the empty cache
    /// at the same generation, so a cache keyed on generation alone would wait
    /// for the user's first save and silently disable every rule on restart.
    #[test]
    fn a_reloaded_rule_list_compiles_before_the_first_enumeration() {
        let mut inner = RouteRulesInner {
            path: PathBuf::from("route-rules.json"),
            rules: RouteRuleMap {
                rules: vec![rule("r1", "steamapps", false)],
            },
            generation: 0,
            cache: RuleCache::default(),
        };

        let compiled = inner.compiled();
        assert_eq!(compiled.len(), 1);
        assert!(compiled[0]
            .matcher
            .as_ref()
            .is_some_and(|re| re.is_match(r"D:\Steam\steamapps\common\Game\game.exe")));
    }

    /// The first match wins, in list order — the order the user created rules in.
    #[test]
    fn the_first_matching_rule_takes_the_route() {
        let mut second = rule("r2", r"games", false);
        second.device_ids = vec!["headphones".to_string()];
        let map = RouteRuleMap {
            rules: vec![rule("r1", r"steamapps", false), second],
        };
        let compiled = RouteRuleMap::compile(&map.rules);

        let hit = compiled
            .iter()
            .find(|rule| {
                rule.matcher
                    .as_ref()
                    .is_some_and(|re| re.is_match(r"D:\steamapps\common\game.exe"))
            })
            .map(|rule| rule.id.clone());
        assert_eq!(hit.as_deref(), Some("r1"));
    }

    /// Saving validates the shape: no id, no upsert; a regex that cannot compile
    /// is refused before it can ever reach the matcher.
    #[test]
    fn validation_refuses_an_idless_rule_and_a_broken_regex() {
        assert!(validate(&rule("", "steamapps", false)).is_err());
        assert!(validate(&rule("r1", "steamapps", false)).is_ok());
        assert!(validate(&rule("r2", "([unclosed", true))
            .unwrap_err()
            .contains("does not compile"));
        // A literal pattern needs no compilation, so anything goes.
        assert!(validate(&rule("r3", "([unclosed", false)).is_ok());
    }

    /// Upsert is by id, in place: editing a rule keeps its creation-order
    /// position, adding one joins at the end.
    #[test]
    fn an_upsert_replaces_in_place_and_a_new_rule_joins_at_the_end() {
        let mut map = RouteRuleMap {
            rules: vec![rule("r1", "one", false), rule("r2", "two", false)],
        };
        map.upsert(rule("r2", "two-edited", false));
        map.upsert(rule("r3", "three", false));

        assert_eq!(
            map.rules.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(),
            ["r1", "r2", "r3"]
        );
        assert_eq!(map.rules[1].pattern, "two-edited");
    }

    /// Removal by id, tolerating an id that is already gone.
    #[test]
    fn a_remove_drops_its_rule_and_tolerates_an_unknown_id() {
        let mut map = RouteRuleMap {
            rules: vec![rule("r1", "one", false), rule("r2", "two", false)],
        };
        map.remove("r1");
        map.remove("no-such-rule");
        assert_eq!(map.rules.len(), 1);
        assert_eq!(map.rules[0].id, "r2");
    }

    /// A refused disk write leaves both halves untouched: the rule list the
    /// app keeps using and the generation whose compiled cache belongs to it.
    #[test]
    fn a_failed_write_leaves_the_rules_and_cache_alone() {
        let dir = std::env::temp_dir().join(format!("aar-rules-write-{}", std::process::id()));
        let path = dir.join("route-rules.json");
        let _ = std::fs::remove_dir_all(&dir);
        // A directory where the config file should be makes persist_json fail
        // after it has created the parent, without touching any other test.
        std::fs::create_dir_all(&path).unwrap();
        let config = RouteRulesConfig {
            inner: Mutex::new(RouteRulesInner {
                path,
                rules: RouteRuleMap::default(),
                generation: 0,
                cache: RuleCache::default(),
            }),
        };

        assert!(config.save(rule("r1", "steamapps", false)).is_err());
        assert!(config.get().is_empty());
        assert_eq!(config.inner.lock().unwrap().generation, 0);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

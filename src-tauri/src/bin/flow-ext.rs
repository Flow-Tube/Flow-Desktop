//! `flow-ext`: run and test extensions on the real host runtime.
//!
//!   flow-ext test <dist> [--fixtures <dir>] [--timeout <secs>] [name…]
//!   flow-ext run <dist>/<name> --input '<json>' [--timeout <secs>] [--profile]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Arc;
use std::time::{Duration, Instant};

use flow_desktop_lib::media_ext::cache::MemoryCache;
use flow_desktop_lib::media_ext::fixture::{Case, run_case};
use flow_desktop_lib::media_ext::io::HostIo;
use flow_desktop_lib::media_ext::live::LiveIo;
use flow_desktop_lib::media_ext::manifest::{API_VERSION, Kind, Manifest};
use flow_desktop_lib::media_ext::profile::{ProfilingIo, Recorder, report};
use flow_desktop_lib::media_ext::sandbox::{CallEnv, Entry, Sandbox, Script};
use sha2::{Digest, Sha256};

const USAGE: &str = "usage:\n  flow-ext test <dist> [--fixtures <dir>] [--timeout <secs>] [name…]\n  flow-ext run <dist>/<name> --input '<json>' [--timeout <secs>] [--profile]";

struct Built {
    name: String,
    manifest: Manifest,
    source: String,
}

fn load(dir: &Path) -> Result<Built, String> {
    let name = dir
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default()
        .to_string();
    let text = std::fs::read_to_string(dir.join("manifest.json"))
        .map_err(|e| format!("{name}: manifest.json: {e}"))?;
    let manifest: Manifest =
        serde_json::from_str(&text).map_err(|e| format!("{name}: manifest.json: {e}"))?;
    if manifest.api != API_VERSION {
        return Err(format!("{name}: api {} is not {API_VERSION}", manifest.api));
    }
    let main = manifest
        .main
        .clone()
        .unwrap_or_else(|| format!("{name}.js"));
    let source =
        std::fs::read_to_string(dir.join(&main)).map_err(|e| format!("{name}: {main}: {e}"))?;
    if let Some(expected) = &manifest.sha256 {
        let actual = hex::encode(Sha256::digest(source.as_bytes()));
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(format!(
                "{name}: {main} does not match the manifest's sha256"
            ));
        }
    }
    Ok(Built {
        name,
        manifest,
        source,
    })
}

fn flag(args: &mut Vec<String>, name: &str) -> Option<String> {
    let at = args.iter().position(|a| a == name)?;
    args.remove(at);
    (at < args.len()).then(|| args.remove(at))
}

fn timeout(args: &mut Vec<String>) -> Result<Option<Duration>, String> {
    flag(args, "--timeout")
        .map(|secs| {
            secs.parse::<f64>()
                .map(Duration::from_secs_f64)
                .map_err(|_| format!("bad --timeout {secs}"))
        })
        .transpose()
}

fn test(mut args: Vec<String>) -> Result<bool, String> {
    let fixtures = flag(&mut args, "--fixtures");
    let timeout = timeout(&mut args)?.unwrap_or(Duration::from_secs(30));
    let mut args = args.into_iter();
    let dist = PathBuf::from(args.next().ok_or(USAGE)?);
    let only: Vec<String> = args.collect();
    let fixtures = fixtures.map_or_else(|| dist.join("../tests/fixtures"), PathBuf::from);
    let mut dirs: Vec<PathBuf> = std::fs::read_dir(&dist)
        .map_err(|e| format!("{}: {e}", dist.display()))?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|path| path.join("manifest.json").is_file())
        .filter(|path| {
            only.is_empty()
                || path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| only.iter().any(|o| o == n))
        })
        .collect();
    dirs.sort();
    if dirs.is_empty() {
        return Err(format!("no extensions found in {}", dist.display()));
    }
    let sandbox = Sandbox::new().map_err(|e| e.to_string())?;
    let (mut passed, mut failed, mut without) = (0, 0, Vec::new());
    let started = Instant::now();
    for dir in dirs {
        let built = match load(&dir) {
            Ok(built) => built,
            Err(error) => {
                println!("FAIL {error}");
                failed += 1;
                continue;
            }
        };
        let mut cases: Vec<PathBuf> = std::fs::read_dir(fixtures.join(&built.name))
            .map(|entries| {
                entries
                    .filter_map(|e| e.ok().map(|e| e.path()))
                    .filter(|p| p.extension().is_some_and(|x| x == "json"))
                    .collect()
            })
            .unwrap_or_default();
        cases.sort();
        if cases.is_empty() {
            without.push(built.name.clone());
        }
        for path in cases {
            let case_name = path
                .file_stem()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            let outcome = std::fs::read_to_string(&path)
                .map_err(|e| e.to_string())
                .and_then(|text| {
                    serde_json::from_str::<Case>(&text).map_err(|e| format!("bad case file: {e}"))
                })
                .and_then(|case| {
                    let at = Instant::now();
                    run_case(&sandbox, &built.manifest, &built.source, &case, timeout)
                        .map(|()| at.elapsed())
                });
            match outcome {
                Ok(took) => {
                    passed += 1;
                    println!("ok   {}/{case_name} ({} ms)", built.name, took.as_millis());
                }
                Err(why) => {
                    failed += 1;
                    println!(
                        "FAIL {}/{case_name}\n  {}",
                        built.name,
                        why.replace('\n', "\n  ")
                    );
                }
            }
        }
    }
    println!(
        "\n{passed} passed, {failed} failed in {:.1} s",
        started.elapsed().as_secs_f64()
    );
    if !without.is_empty() {
        println!("no recorded fixtures: {}", without.join(", "));
    }
    Ok(failed == 0)
}

fn run(mut args: Vec<String>) -> Result<bool, String> {
    let input = flag(&mut args, "--input").ok_or(USAGE)?;
    let profiling = match args.iter().position(|a| a == "--profile") {
        Some(at) => {
            args.remove(at);
            true
        }
        None => false,
    };
    let timeout = timeout(&mut args)?;
    let dir = PathBuf::from(args.first().ok_or(USAGE)?);
    let built = load(&dir)?;
    let entry = match built.manifest.kind {
        Kind::Provider => Entry::Resolve,
        Kind::Extractor => Entry::Extract,
    };
    let timeout = timeout.unwrap_or_else(|| entry.default_timeout());
    serde_json::from_str::<serde_json::Value>(&input)
        .map_err(|e| format!("--input is not JSON: {e}"))?;
    let runtime = tokio::runtime::Runtime::new().map_err(|e| e.to_string())?;
    let script = Arc::new(Script::new(built.manifest, built.source, &BTreeMap::new()));
    let live: Arc<dyn HostIo> = Arc::new(LiveIo::new(runtime.handle().clone()));
    let recorder: Option<Recorder> = profiling.then(Recorder::default);
    let started = Instant::now();
    let io: Arc<dyn HostIo> = match &recorder {
        Some(recorder) => Arc::new(ProfilingIo {
            inner: live,
            recorder: recorder.clone(),
            origin: started,
        }),
        None => live,
    };
    let env = CallEnv {
        io,
        cache: Arc::new(MemoryCache::default()),
        fixed: None,
        timeout,
        accept_language: "en-US,en;q=0.9".into(),
        profile: recorder.clone(),
    };
    let sandbox = Sandbox::new().map_err(|e| e.to_string())?;
    let result = sandbox.call(script, entry, &input, env);
    if let Some(recorder) = &recorder {
        let profile = recorder
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        eprintln!("{}", report(&profile, started.elapsed()));
    }
    match result {
        Ok(json) => {
            let pretty = serde_json::from_str::<serde_json::Value>(&json)
                .and_then(|v| serde_json::to_string_pretty(&v))
                .unwrap_or(json);
            println!("{pretty}");
            Ok(true)
        }
        Err(error) => {
            println!("error: {error}");
            Ok(false)
        }
    }
}

fn main() -> ExitCode {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let command = if args.is_empty() {
        String::new()
    } else {
        args.remove(0)
    };
    let result = match command.as_str() {
        "test" => test(args),
        "run" => run(args),
        _ => Err(USAGE.to_string()),
    };
    match result {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::from(2)
        }
    }
}

//! A few threads that each own one `QuickJS` runtime (`QuickJS` isn't `Send`) and take calls from
//! a shared queue. I/O futures run on the app's tokio runtime, never on these threads.
//!
//! Video host and playlist calls go ahead of waiting provider calls: they finish a search that has
//! already found something, while a waiting provider has found nothing yet.

use std::collections::VecDeque;
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::JoinHandle;

use tokio::sync::oneshot;

use super::error::ExtError;
use super::sandbox::{CallEnv, Entry, Sandbox, Script};

/// Native stack for a worker: `QuickJS`'s own 1 MB limit plus the Rust frames around it.
const WORKER_STACK: usize = 8 * 1024 * 1024;

struct Job {
    script: Arc<Script>,
    entry: Entry,
    input: String,
    env: CallEnv,
    reply: oneshot::Sender<Result<String, ExtError>>,
}

struct Lanes<T> {
    fast: VecDeque<T>,
    slow: VecDeque<T>,
    closed: bool,
}

struct Queue<T> {
    lanes: Mutex<Lanes<T>>,
    ready: Condvar,
}

impl<T> Default for Queue<T> {
    fn default() -> Self {
        Self {
            lanes: Mutex::new(Lanes {
                fast: VecDeque::new(),
                slow: VecDeque::new(),
                closed: false,
            }),
            ready: Condvar::new(),
        }
    }
}

impl<T> Queue<T> {
    fn lanes(&self) -> std::sync::MutexGuard<'_, Lanes<T>> {
        self.lanes
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn push(&self, job: T, fast: bool) -> Result<(), ExtError> {
        let mut lanes = self.lanes();
        if lanes.closed {
            return Err(ExtError::Host("the extension workers are stopped".into()));
        }
        if fast {
            lanes.fast.push_back(job);
        } else {
            lanes.slow.push_back(job);
        }
        drop(lanes);
        self.ready.notify_one();
        Ok(())
    }

    /// The next call, fast lane first; `None` once closed and drained.
    fn pop(&self) -> Option<T> {
        let mut lanes = self.lanes();
        loop {
            if let Some(job) = lanes.fast.pop_front().or_else(|| lanes.slow.pop_front()) {
                return Some(job);
            }
            if lanes.closed {
                return None;
            }
            lanes = self
                .ready
                .wait(lanes)
                .unwrap_or_else(std::sync::PoisonError::into_inner);
        }
    }

    fn close(&self) {
        self.lanes().closed = true;
        self.ready.notify_all();
    }
}

pub struct Workers {
    queue: Arc<Queue<Job>>,
    threads: Vec<JoinHandle<()>>,
}

impl Workers {
    pub fn start(count: usize) -> Result<Self, ExtError> {
        let queue = Arc::new(Queue::default());
        let mut threads = Vec::new();
        for index in 0..count.max(1) {
            let jobs = queue.clone();
            let (ready_tx, ready_rx) = mpsc::channel();
            let thread = std::thread::Builder::new()
                .name(format!("media-ext-{index}"))
                .stack_size(WORKER_STACK)
                .spawn(move || work(&jobs, &ready_tx))
                .map_err(|error| ExtError::Host(format!("could not start a worker: {error}")))?;
            ready_rx
                .recv()
                .map_err(|_| ExtError::Host("a worker stopped while starting".into()))??;
            threads.push(thread);
        }
        Ok(Self { queue, threads })
    }

    pub async fn call(
        &self,
        script: Arc<Script>,
        entry: Entry,
        input: String,
        env: CallEnv,
    ) -> Result<String, ExtError> {
        let (reply, answer) = oneshot::channel();
        let fast = matches!(entry, Entry::Extract | Entry::Playlist);
        self.queue.push(
            Job {
                script,
                entry,
                input,
                env,
                reply,
            },
            fast,
        )?;
        answer
            .await
            .map_err(|_| ExtError::Host("a worker dropped the call".into()))?
    }
}

impl Drop for Workers {
    fn drop(&mut self) {
        self.queue.close();
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

fn work(jobs: &Queue<Job>, ready: &Sender<Result<(), ExtError>>) {
    let sandbox = match Sandbox::new() {
        Ok(sandbox) => {
            let _ = ready.send(Ok(()));
            sandbox
        }
        Err(error) => {
            let _ = ready.send(Err(error));
            return;
        }
    };
    while let Some(job) = jobs.pop() {
        let result = sandbox.call(job.script, job.entry, &job.input, job.env);
        let _ = job.reply.send(result);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_calls_go_ahead_of_waiting_providers() {
        let queue = Queue::default();
        for (call, fast) in [
            ("resolve a", false),
            ("resolve b", false),
            ("extract", true),
            ("playlist", true),
        ] {
            queue.push(call, fast).unwrap();
        }
        queue.close();
        let order: Vec<&str> = std::iter::from_fn(|| queue.pop()).collect();
        assert_eq!(order, ["extract", "playlist", "resolve a", "resolve b"]);
        assert!(queue.push("late", true).is_err());
    }
}

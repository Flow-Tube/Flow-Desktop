//! A few threads that each own one `QuickJS` runtime (`QuickJS` isn't `Send`) and take calls from
//! a shared queue. I/O futures run on the app's tokio runtime, never on these threads.

use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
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

pub struct Workers {
    queue: Mutex<Option<Sender<Job>>>,
    threads: Vec<JoinHandle<()>>,
}

impl Workers {
    pub fn start(count: usize) -> Result<Self, ExtError> {
        let (queue, jobs) = mpsc::channel::<Job>();
        let jobs = Arc::new(Mutex::new(jobs));
        let mut threads = Vec::new();
        for index in 0..count.max(1) {
            let jobs = jobs.clone();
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
        Ok(Self {
            queue: Mutex::new(Some(queue)),
            threads,
        })
    }

    pub async fn call(
        &self,
        script: Arc<Script>,
        entry: Entry,
        input: String,
        env: CallEnv,
    ) -> Result<String, ExtError> {
        let (reply, answer) = oneshot::channel();
        {
            let queue = self
                .queue
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            let sender = queue
                .as_ref()
                .ok_or_else(|| ExtError::Host("the extension workers are stopped".into()))?;
            sender
                .send(Job {
                    script,
                    entry,
                    input,
                    env,
                    reply,
                })
                .map_err(|_| ExtError::Host("the extension workers are stopped".into()))?;
        }
        answer
            .await
            .map_err(|_| ExtError::Host("a worker dropped the call".into()))?
    }
}

impl Drop for Workers {
    fn drop(&mut self) {
        self.queue
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .take();
        for thread in self.threads.drain(..) {
            let _ = thread.join();
        }
    }
}

fn work(jobs: &Mutex<Receiver<Job>>, ready: &Sender<Result<(), ExtError>>) {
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
    loop {
        let job = {
            let jobs = jobs
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            jobs.recv()
        };
        let Ok(job) = job else { return };
        let result = sandbox.call(job.script, job.entry, &job.input, job.env);
        let _ = job.reply.send(result);
    }
}

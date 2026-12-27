import workerPath from "hls.js/dist/hls.worker.js?url";

/**
 * Spread into every hls.js config. The bundled build of hls.js has no worker of its own, so
 * `enableWorker` alone silently repackages streams on the main thread.
 */
export const HLS_WORKER = { enableWorker: true, workerPath };

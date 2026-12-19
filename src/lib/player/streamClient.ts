/** The client asked for a video's streams first. Keys are Flow for Android's, read by the backend. */
export const STREAM_CLIENTS = [
  "automatic",
  "visionos",
  "visionos_experimental",
  "mweb",
  "web",
  "tv",
  "tv_simply",
  "android_vr",
] as const;

export type StreamClient = (typeof STREAM_CLIENTS)[number];

export const AUTOMATIC_STREAM_CLIENT: StreamClient = "automatic";

/** Web clients hand out no plain links, which Shorts and previews play. */
const WEB_CLIENTS: readonly StreamClient[] = ["mweb", "web"];

export function streamClient(value: string | undefined): StreamClient {
  return STREAM_CLIENTS.find((client) => client === value) ?? AUTOMATIC_STREAM_CLIENT;
}

/** The choice as it applies to a surface, the same rule as the backend's `StreamClient::for_use`. */
export function streamClientFor(value: string | undefined, plainLinks: boolean): StreamClient {
  const client = streamClient(value);
  return plainLinks && WEB_CLIENTS.includes(client) ? AUTOMATIC_STREAM_CLIENT : client;
}

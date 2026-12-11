import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invokeBackend } from "./errors";

// Wire types mirror `src-tauri/src/sync2/{actions,service,link_task}.rs` (camelCase).

export interface LastSync {
  atMs: number;
  /** The backend `EngineError::kind` the run ended with. */
  error?: string | null;
  /** The group's server or WebDAV folder answered the run; never for a LAN group. */
  storeAnswered?: boolean;
}

export interface RecoveryNotice {
  /** The device behind the change. */
  device: string;
  atMs: number;
}

/**
 * Why the keychain didn't answer: a read waits for access, it is locked, none is running, it failed,
 * or it no longer holds the keys of a device that is in a group.
 */
export type KeychainProblem = "waiting" | "locked" | "unavailable" | "failed" | "keysMissing";

export interface LinkedStatus {
  /** The group this device is in: on a Flow server, in a WebDAV folder, or on its devices on the network. */
  kind: "server" | "webdav" | "lan" | null;
  /** Why syncing stopped by itself: the group shut this device out (an `EngineError::kind`). */
  stopped?: "linkedRemoved" | "linkedRemovalUnconfirmed" | "linkedSignInRefused" | null;
  /** The Flow server or WebDAV folder this device syncs with. */
  storeUrl?: string | null;
  /** The WebDAV folder refused its login, so nothing syncs until a new one is entered. */
  loginRefused: boolean;
  /** A removed device can still reach the WebDAV folder until its login changes. */
  loginDue: boolean;
  /** The devices yet to read the login this device sent, while that change is under way. */
  loginWaiting?: string[] | null;
  /** Why the keychain hasn't given this device's keys, if it hasn't. */
  keychain?: KeychainProblem | null;
  /** Whether the keys go through the Secret portal, in a Flatpak. */
  keychainSandboxed?: boolean;
  recoverySaved: boolean;
  /** Words the end of a restore had to make, to show once. */
  replacedWords?: string | null;
  /** The recovery key changed from another device, until the user answers. */
  recoveryNotice: RecoveryNotice | null;
  /** The device that set the recovery key left: nothing is written until it is replaced. */
  recoveryDue: boolean;
  /** When the last run ended, which isn't always a sync. */
  lastSync?: LastSync | null;
  /** When this device last really synced: a run its store answered, or a meeting on the LAN. */
  syncedMs?: number | null;
  /** A device of the group was met on this network in the last few minutes. */
  nearby?: boolean;
  /** A run is under way. */
  syncing: boolean;
}

export interface LinkedDevice {
  id: string;
  name: string;
  platform: string;
  thisDevice: boolean;
  /** It set the current recovery key, so its leaving stops the others writing. */
  setRecoveryKey: boolean;
  /** Met on this network in the last few minutes. */
  nearby: boolean;
  /** When the device last synced, as the server saw it, or as this device last met it on the LAN. */
  lastSyncMs?: number | null;
}

/** Records one run applied from one device. */
export interface Received {
  name: string;
  count: number;
}

export type LinkPhase =
  | { phase: "idle" }
  | { phase: "asking" }
  | { phase: "waiting"; code?: string | null; port?: number | null }
  | { phase: "confirm"; sas: string }
  | { phase: "linking" }
  | { phase: "done" }
  | { phase: "failed"; kind: string; message: string };

/** A device asking to join with the server's admin token; its name is unauthenticated. */
export interface JoinRequest {
  id: string;
  name: string;
  expires: number;
}

/** A profile on this computer, and the link it syncs (`src-tauri/src/sync2/profile_actions.rs`). */
export interface LocalLinkedProfile {
  id: string;
  link?: string | null;
}

/** A profile other devices sync and no profile here does. */
export interface SyncedProfile {
  link: string;
  /** Blank until a device names it. */
  name: string;
}

export interface LinkedProfiles {
  local: LocalLinkedProfile[];
  synced: SyncedProfile[];
  /** A restored device found several synced profiles: Default joins the one the user picks. */
  chooseForDefault: boolean;
}

/** The Sync page's dashboard (`src-tauri/src/sync2/dashboard.rs`). */
export interface Dashboard {
  kind: "server" | "webdav" | "lan";
  storeUrl?: string | null;
  /** What a Flow server speaks, when it answered. */
  server?: { protocols: string[]; live: boolean } | null;
  /** A Flow server's usage in bytes and objects, when it answered. */
  storage?: { used: number; quota: number; objects: number } | null;
  /** Recent sync failures, newest first: the error kind and when. */
  errors: { kind: string; atMs: number }[];
  profiles: SyncedProfileState[];
}

/** A profile that syncs here: batches waiting for it to run, and this device's last snapshot. */
export interface SyncedProfileState {
  profile: string;
  link: string;
  kept: number;
  ownSnapshotMs?: number | null;
}

export const getLinkedStatus = () => invokeBackend<LinkedStatus>("linked_status");
export const getDashboard = () => invokeBackend<Dashboard>("linked_dashboard");
export const getLinkedProfiles = () => invokeBackend<LinkedProfiles>("linked_profiles");
/** Syncs `profile` under a link of its own, or joining `link`. */
export const syncProfile = (profile: string, link: string | null) =>
  invokeBackend<void>("linked_sync_profile", { profile, link });
/** Links `profile`, just created for `link`, another device's profile. */
export const syncAddedProfile = (profile: string, link: string) =>
  invokeBackend<void>("linked_sync_added_profile", { profile, link });
/** Resolves once the running profile has what other devices sent for it. */
export const catchUpLinkedProfile = () => invokeBackend<void>("linked_catch_up");
export const stopProfile = (profile: string) => invokeBackend<void>("linked_stop_profile", { profile });
/** Stops `link` syncing on every device; each keeps its data. */
export const deleteSyncedProfile = (link: string) => invokeBackend<void>("linked_delete_profile", { link });
/** A restored device's Default joins `link`, or starts its own with `null`. */
export const chooseProfile = (link: string | null) => invokeBackend<void>("linked_choose_profile", { link });
export const getLinkedDevices = () => invokeBackend<LinkedDevice[]>("linked_devices");
/** What a device can leave out of its links (`sync2::left_out::SyncChoice`). */
export type SyncChoice = "watchHistory" | "playlists" | "likes" | "subscriptions" | "notes" | "recommendations" | "settings";
export const getLeftOut = () => invokeBackend<SyncChoice[]>("linked_left_out");
/** Leaves `leftOut` out of this device's links; what is taken back is read again on the next sync. */
export const setLeftOut = (leftOut: SyncChoice[]) => invokeBackend<void>("linked_set_left_out", { leftOut });
export const getLinkPhase = () => invokeBackend<LinkPhase>("linked_link_phase");

/** Resolves to the recovery words, shown once. */
/** With `resetServer`, first deletes the group the server holds, for every device. */
export const createGroup = (url: string, adminToken: string, resetServer = false) =>
  invokeBackend<string>("linked_create", { url, adminToken, resetServer });

/** Starts a group on this network, with no server. Resolves to the recovery words, shown once. */
export const createLanGroup = () => invokeBackend<string>("linked_create_lan");

/** Starts a group in a WebDAV folder. Resolves to the recovery words, shown once. */
export const createWebdavGroup = (url: string, user: string, password: string) =>
  invokeBackend<string>("linked_create_webdav", { url, user, password });

/** Replaces a WebDAV login the folder refused. */
export const updateLogin = (user: string, password: string) =>
  invokeBackend<void>("linked_update_login", { user, password });

/** Sends the other devices a new login for the folder, before the user sets it there. */
export const startLoginChange = (user: string, password: string) =>
  invokeBackend<void>("linked_start_login_change", { user, password });

/** The user set the new login at the provider: checks it, and uses it from now on. */
export const finishLoginChange = () => invokeBackend<void>("linked_finish_login_change");

export const cancelLoginChange = () => invokeBackend<void>("linked_cancel_login_change");

/** A device a restore asks about. `name` is null when it can't be read. */
export interface RestoreDevice {
  did: string;
  name: string | null;
  platform: string | null;
}

/** The group's devices, for the user to choose which to keep. Writes nothing. */
export const previewRestore = (url: string, words: string, login?: WebdavLogin) =>
  invokeBackend<RestoreDevice[]>("linked_preview_restore", { url, words, login: login ?? null });

/** Resolves to the new recovery words, shown once. Devices not in `kept` are signed out next. */
export const restoreGroup = (url: string, words: string, login: WebdavLogin | undefined, kept: string[]) =>
  invokeBackend<string>("linked_restore", { url, words, login: login ?? null, kept });

export const markRecoverySaved = () => invokeBackend<void>("linked_recovery_saved");
/** Resolves to the new recovery words, shown once; the old ones stop working. */
export const replaceRecovery = () => invokeBackend<string>("linked_replace_recovery");
/** Asks the keychain again after it refused, and resolves once it answered. */
export const retryKeychain = () => invokeBackend<void>("linked_retry_keychain");
export const renameDevice = (id: string, name: string) => invokeBackend<void>("linked_rename", { id, name });
/** Resolves to the new recovery words to show once, when the removal had to replace them. */
export const removeDevice = (id: string, also: string[] = []) =>
  invokeBackend<string | null>("linked_remove", { id, also })

/** The current devices `id` added, for the user to remove with it if they don't recognise them. */
export const devicesAddedBy = (id: string) => invokeBackend<string[]>("linked_added_by", { id })

export const answerRecoveryNotice = () => invokeBackend<void>("linked_answer_recovery_notice");
/** Tells the group this device leaves, then forgets the group and this device's keys. */
export const leaveGroup = () => invokeBackend<void>("linked_leave");
/** Forgets the group and this device's keys without telling the group. */
export const forgetGroup = () => invokeBackend<void>("linked_forget");

/** One side of a roster where two devices removed each other: `device` removed `removes`. */
export interface ContestSide {
  entry: string;
  device: string;
  removes: string[];
}

export const getContest = () => invokeBackend<ContestSide[]>("linked_contest");
export const keepSide = (entry: string) => invokeBackend<void>("linked_keep_side", { entry });
/** Resolves to what the run applied, by device. */
export const syncNow = () => invokeBackend<Received[]>("linked_sync_now");
export const addDevice = () => invokeBackend<void>("linked_add_device");
/** Answers another device's code: a member's code joins its group, a new device's code adds it. */
/** The user name and password of a WebDAV folder. */
export interface WebdavLogin {
  user: string;
  password: string;
}

/** A WebDAV folder and its login, entered before scanning so pairing can use the folder's mailbox. */
export interface FolderAccess extends WebdavLogin {
  url: string;
}

export const enterCode = (code: string, folder?: FolderAccess) =>
  invokeBackend<void>("linked_enter_code", { code, folder: folder ?? null });
/** Shows a code for a member on the same network to scan. */
export const showCode = () => invokeBackend<void>("linked_show_code");
/** Asks the group on `url` to let this device join; a linked device then accepts it. */
export const askToJoin = (url: string, adminToken: string) =>
  invokeBackend<void>("linked_ask_to_join", { url, adminToken });
export const getJoinRequests = () => invokeBackend<JoinRequest[]>("linked_join_requests");
export const acceptJoin = (id: string) => invokeBackend<void>("linked_accept_join", { id });
export const declineJoin = (id: string) => invokeBackend<void>("linked_decline_join", { id });
export const answerCode = (accept: boolean) => invokeBackend<void>("linked_answer", { accept });
export const cancelLink = () => invokeBackend<void>("linked_cancel");

export function onLinkPhase(cb: (phase: LinkPhase) => void): Promise<UnlistenFn> {
  return listen<LinkPhase>("sync2://link", (event) => cb(event.payload));
}

export function onJoinRequests(cb: (requests: JoinRequest[]) => void): Promise<UnlistenFn> {
  return listen<JoinRequest[]>("sync2://join-requests", (event) => cb(event.payload));
}

export function onSyncing(cb: () => void): Promise<UnlistenFn> {
  return listen("sync2://syncing", () => cb());
}

export function onSynced(cb: (last: LastSync) => void): Promise<UnlistenFn> {
  return listen<LastSync>("sync2://synced", (event) => cb(event.payload));
}

import { invokeBackend } from "./errors";

export interface PortableInfo {
  /** The folder Flow.exe runs from. */
  folder: string;
}

/** The portable copy's folder, or null for an installed app. */
export const getPortableInfo = () => invokeBackend<PortableInfo | null>("portable_info");

export const revealPortableFolder = () => invokeBackend<void>("portable_reveal_folder");

/** Removes this copy's keychain items and notification entry, then Flow closes. */
export const removePortableTraces = () => invokeBackend<void>("portable_remove_traces");

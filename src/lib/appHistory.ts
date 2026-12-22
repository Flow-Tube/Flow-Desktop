import { activeTab, useTabsStore } from "../store/useTabsStore";

/** Whether Back has somewhere to go. The app keeps its own history, so `window.history` never grows. */
export const canGoBack = (): boolean => activeTab(useTabsStore.getState()).index > 0;

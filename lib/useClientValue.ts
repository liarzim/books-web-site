"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_UI_LOCALE, UI_LOCALE_CHANGE_EVENT, readUiLocale, type UiLocale } from "./uiLocale";

const noSubscribe = () => () => {};

/**
 * A value that only the browser knows (localStorage, window size, browser
 * features). The server render and hydration use `serverValue`; the real
 * value is read right after, without a setState-in-effect round trip.
 * `read` must return a primitive (or the same object) for unchanged data.
 */
export function useClientValue<T>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(noSubscribe, read, () => serverValue);
}

function subscribeUiLocale(onChange: () => void) {
  window.addEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onChange);
}

/** The visitor's UI language, following live switches. */
export function useUiLocale(): UiLocale {
  return useSyncExternalStore(subscribeUiLocale, readUiLocale, () => DEFAULT_UI_LOCALE);
}

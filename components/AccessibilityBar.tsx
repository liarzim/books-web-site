"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import styles from "./AccessibilityBar.module.css";
import {
  FONT_SCALE_DEFAULT,
  FONT_SCALE_STEPS,
  nextFontScale,
  previousFontScale,
  readFontScale,
  readTheme,
  writeFontScale,
  writeTheme,
  type Theme,
} from "@/lib/preferences";
import {
  DEFAULT_UI_LOCALE,
  UI_LOCALE_CHANGE_EVENT,
  readUiLocale,
  type UiLocale,
} from "@/lib/uiLocale";

const THEMES: Theme[] = ["light", "dark", "high-contrast"];

// This panel's own chrome text, per UI locale. Client-rendered, so it reads
// the current locale after mount and follows live switches via
// UI_LOCALE_CHANGE_EVENT (dispatched by applyUiLocaleToDom).
const BAR_STRINGS: Record<
  UiLocale,
  {
    themes: Record<Theme, string>;
    region: string;
    title: string;
    close: string;
    textSize: string;
    decrease: string;
    increase: string;
    resetLabel: string;
    reset: string;
    theme: string;
    toolbar: string;
    settings: string;
  }
> = {
  he: {
    themes: { light: "בהיר", dark: "כהה", "high-contrast": "ניגודיות גבוהה" },
    region: "הגדרות קריאה ונגישות",
    title: "הגדרות תצוגה",
    close: "סגירת חלון ההגדרות",
    textSize: "גודל טקסט",
    decrease: "הקטנת הטקסט",
    increase: "הגדלת הטקסט",
    resetLabel: "איפוס גודל הטקסט",
    reset: "איפוס",
    theme: "ערכת צבעים",
    toolbar: "סרגל קריאה",
    settings: "הגדרות",
  },
  en: {
    themes: { light: "Light", dark: "Dark", "high-contrast": "High contrast" },
    region: "Reading and accessibility settings",
    title: "Display settings",
    close: "Close settings panel",
    textSize: "Text size",
    decrease: "Decrease text size",
    increase: "Increase text size",
    resetLabel: "Reset text size to default",
    reset: "Reset",
    theme: "Theme",
    toolbar: "Reading toolbar",
    settings: "Settings",
  },
  ru: {
    themes: { light: "Светлая", dark: "Тёмная", "high-contrast": "Высокий контраст" },
    region: "Настройки чтения и доступности",
    title: "Настройки отображения",
    close: "Закрыть настройки",
    textSize: "Размер текста",
    decrease: "Уменьшить текст",
    increase: "Увеличить текст",
    resetLabel: "Сбросить размер текста",
    reset: "Сброс",
    theme: "Тема",
    toolbar: "Панель чтения",
    settings: "Настройки",
  },
};

const PANEL_ID = "accessibility-panel";

export default function AccessibilityBar() {
  const [open, setOpen] = useState(false);
  const [fontScale, setFontScale] = useState(FONT_SCALE_DEFAULT);
  const [theme, setTheme] = useState<Theme>("light");
  const [mounted, setMounted] = useState(false);
  const [locale, setLocale] = useState<UiLocale>(DEFAULT_UI_LOCALE);
  const t = BAR_STRINGS[locale];

  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const themeButtonRefs = useRef<Record<Theme, HTMLButtonElement | null>>({
    light: null,
    dark: null,
    "high-contrast": null,
  });

  // A blocking <head> script (see app/layout.tsx) already applied the
  // saved theme/font-scale to <html> before first paint, to avoid a
  // flash of the wrong appearance. This just brings React's own state in
  // sync with that after mount, so the panel's controls reflect reality.
  // A deliberate one-time sync from the DOM after hydration: the write-back
  // effects below wait for `mounted`, so the saved values are never
  // overwritten with the server defaults.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFontScale(readFontScale());
    setTheme(readTheme());
    setLocale(readUiLocale());
    setMounted(true);

    const onLocaleChange = () => setLocale(readUiLocale());
    window.addEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleChange);
    return () => window.removeEventListener(UI_LOCALE_CHANGE_EVENT, onLocaleChange);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    writeFontScale(fontScale);
  }, [fontScale, mounted]);

  useEffect(() => {
    if (!mounted) return;
    if (theme === "light") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    writeTheme(theme);
  }, [theme, mounted]);

  // Escape closes the panel and returns focus to the button that opened it.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        toggleButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  // Clicking outside the panel closes it.
  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        panelRef.current?.contains(target) ||
        toggleButtonRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  // Move focus into the panel when it opens, for keyboard/screen-reader users.
  useEffect(() => {
    if (open) closeButtonRef.current?.focus();
  }, [open]);

  const increaseFontScale = () => setFontScale((prev) => nextFontScale(prev));
  const decreaseFontScale = () => setFontScale((prev) => previousFontScale(prev));
  const resetFontScale = () => setFontScale(FONT_SCALE_DEFAULT);

  const selectTheme = (value: Theme) => setTheme(value);

  // Roving-tabindex radiogroup: Tab reaches the group once, arrow keys
  // move (and select) within it -- the standard WAI-ARIA radio pattern.
  const handleThemeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = THEMES.indexOf(theme);
    let nextIndex: number | null = null;

    // In RTL the visual "next" option is to the left, so the horizontal
    // arrow keys swap meaning (WAI-ARIA radio pattern follows reading order).
    const isRtl = document.documentElement.dir === "rtl";
    const forwardKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const backwardKey = isRtl ? "ArrowRight" : "ArrowLeft";

    if (event.key === forwardKey || event.key === "ArrowDown") {
      nextIndex = (currentIndex + 1) % THEMES.length;
    } else if (event.key === backwardKey || event.key === "ArrowUp") {
      nextIndex = (currentIndex - 1 + THEMES.length) % THEMES.length;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const nextTheme = THEMES[nextIndex];
      selectTheme(nextTheme);
      themeButtonRefs.current[nextTheme]?.focus();
    }
  };

  const fontPercent = Math.round(fontScale * 100);
  const isMinFontScale = fontScale <= FONT_SCALE_STEPS[0];
  const isMaxFontScale = fontScale >= FONT_SCALE_STEPS[FONT_SCALE_STEPS.length - 1];

  return (
    <div className={styles.barWrapper}>
      {open && (
        <div
          id={PANEL_ID}
          ref={panelRef}
          role="region"
          aria-label={t.region}
          className={styles.panel}
        >
          <div className={styles.panelHeader}>
            <h2 className={styles.panelTitle}>{t.title}</h2>
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeButton}
              onClick={() => setOpen(false)}
              aria-label={t.close}
            >
              <span aria-hidden="true">&times;</span>
            </button>
          </div>

          <div className={styles.group}>
            <h3 id="font-size-label" className={styles.groupLabel}>
              {t.textSize}
            </h3>
            <div className={styles.stepper}>
              <button
                type="button"
                onClick={decreaseFontScale}
                disabled={isMinFontScale}
                aria-label={t.decrease}
              >
                A&minus;
              </button>
              <span
                className={styles.stepperValue}
                aria-live="polite"
                aria-atomic="true"
              >
                {fontPercent}%
              </span>
              <button
                type="button"
                onClick={increaseFontScale}
                disabled={isMaxFontScale}
                aria-label={t.increase}
              >
                A&plus;
              </button>
              <button
                type="button"
                className={styles.resetButton}
                onClick={resetFontScale}
                aria-label={t.resetLabel}
              >
                {t.reset}
              </button>
            </div>
          </div>

          <div className={styles.group}>
            <h3 id="theme-label" className={styles.groupLabel}>
              {t.theme}
            </h3>
            <div
              role="radiogroup"
              aria-labelledby="theme-label"
              className={styles.radiogroup}
              onKeyDown={handleThemeKeyDown}
            >
              {THEMES.map((value) => {
                const option = { value, label: t.themes[value] };
                const checked = theme === option.value;
                return (
                  <button
                    key={option.value}
                    ref={(el) => {
                      themeButtonRefs.current[option.value] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    className={styles.radioOption}
                    onClick={() => selectTheme(option.value)}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className={styles.bar} role="toolbar" aria-label={t.toolbar}>
        <button
          ref={toggleButtonRef}
          type="button"
          className={styles.toggleButton}
          aria-expanded={open}
          aria-controls={PANEL_ID}
          aria-haspopup="true"
          onClick={() => setOpen((value) => !value)}
        >
          <span aria-hidden="true">&#9881;</span>
          <span>{t.settings}</span>
        </button>
      </div>
    </div>
  );
}

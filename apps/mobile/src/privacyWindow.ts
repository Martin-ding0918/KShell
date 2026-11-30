import {NativeModules} from 'react-native';

interface ZShellPrivacyWindowModule {
  getRecentsMaskEnabled(): Promise<boolean>;
  setRecentsMaskEnabled(enabled: boolean): void;
  setSensitiveContentVisible?(sensitive: boolean): void;
  copyToClipboard?(text: string, sensitive: boolean): Promise<void>;
}

/**
 * Native bridge for the recents/task-switcher mask (registered in
 * ApkInstallerPackage; the mechanism lives in MainActivity.applyWindowPrivacy).
 * The value is owned by native SharedPreferences so it applies from the very
 * first frame of a cold start, before JS loads.
 */
export const privacyWindow =
  NativeModules.ZShellPrivacyWindow as ZShellPrivacyWindowModule | undefined;

/** Copy text via native ClipboardManager (marks sensitive on Android 13+). */
export function copyText(text: string, sensitive = false): void {
  privacyWindow?.copyToClipboard?.(text, sensitive).catch(() => {});
}

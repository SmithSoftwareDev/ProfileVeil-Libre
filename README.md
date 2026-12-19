# ProfileVeil-Libre
Free, open-source, local-first privacy extension for Brave and Chromium browsers, designed to provide PIN-protected website access, tab locking, and automatic privacy controls.

> [!IMPORTANT]
> **Privacy deterrent, not a security boundary.** ProfileVeil Libre is intended to discourage casual access to your browsing session by someone using the same operating system account. It is not a secure browser-profile lock, encryption tool, or replacement for system-level authentication. Do not rely on it as your sole protection for sensitive information.

## Project status

Early development: the intended Chromium extension has not yet been implemented or validated. All capabilities listed below are planned, not claims about a working release.

## Intended use

The primary goal is to provide a quick privacy lock for the browser profile in which the extension is installed and enabled. A typical scenario is lending your computer to someone for a short time while remaining signed into the same operating system account. Other browser profiles should be unaffected unless the extension is separately configured in those profiles.

Planned capabilities:

- A local PIN or passphrase to unlock guarded browsing.
- A manual lock and configurable inactivity-based re-lock.
- Profile-scoped guarded browsing for ordinary web pages, with optional website and tab-specific controls.
- Brave-first support for compatible Chromium desktop browsers using Manifest V3.
- Local-only operation, no account requirement, subscriptions, advertising, analytics, or cloud service.

## Security and privacy limitations

- The extension cannot securely lock the browser itself, prevent profile selection, or provide an operating-system security boundary.
- Someone with access to the same operating system account can bypass the extension, including by disabling, removing, or modifying it, changing permissions, using another browser, or modifying local browser data.
- Browser-internal pages (such as settings, extensions, history, and bookmarks), browser UI, files, cached or stored data, and some special pages may remain accessible. Incognito/private windows require separate browser permission and verification. Protection against previews, startup or restoration races, and page flashes is not guaranteed.
- The extension does not encrypt browser profiles, browser history, saved passwords, cookies, session tokens, or other data. It does not secure unrelated desktop applications.
- Privacy guarding is useful only while the extension is installed, enabled, authorized, and functioning. Browser or extension failures may interrupt guarding.
- For stronger protection, use separate operating system accounts and the operating system's native session lock, access controls, and encryption as appropriate. Never treat a convenience lock as protection against a determined, malicious, or administrator-level user.

This limitation notice must also be prominent in the eventual extension's onboarding and settings. Testing must include bypass and failure scenarios so that the extension's documentation accurately reflects its actual coverage.

## License

GNU Affero General Public License v3.0 only (AGPL-3.0-only). See `LICENSE` when provided.

A Smith Software Development project.

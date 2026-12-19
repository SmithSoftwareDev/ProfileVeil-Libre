# ProfileVeil-Libre

Manually cover ordinary web pages before lending someone your computer. This local-first Manifest V3 extension applies to the regular browser profile where you configure it. Phase 1 targets desktop Brave and compatible Chromium browsers. Native integration runs in bundled Chromium. Desktop Brave validation is still pending. See [test evidence and privacy review](REVIEW.md).

> **A casual privacy deterrent only.** Anyone using your OS account can bypass the cover. It provides no security boundary, encryption or substitute for OS authentication. Lock your operating system or use separate accounts to protect sensitive information.

## Load and use

1. Obtain the source and keep the folder in place. No build or runtime packages are required.
2. Open `brave://extensions` or `chrome://extensions` in the intended profile. Enable developer mode and choose **Load unpacked**. Select the **extension** directory containing `manifest.json`. Managed browsers may prohibit this.
3. Pin ProfileVeil-Libre. Open its toolbar popup or extension options and enter the same PIN or passphrase twice. Use 6–256 characters with at least six after trimming. Spaces are significant. Prefer a long unique passphrase. Decline any browser prompt to save it.
4. Setup leaves pages unlocked. Choose **Lock pages**, then check your tabs before handing over the computer. The setting persists until you unlock, including across normal restarts when extension storage survives. A lock indication describes the saved setting. Individual tabs can still be visible.
5. To unlock, open the extension from the toolbar or options, enter your credential and choose **Unlock pages**. Never type it into a website. The cover has no entry field.

On a new supported document, a bundled stylesheet temporarily hides page content while the extension checks this profile. An unlocked or unconfigured profile releases the page. A locked profile gets a modal cover. You may briefly see a solid background even when unlocked. This can delay first interaction or affect a site's initial autofocus.

The worker saves the setting before notifying tabs. A top-level content script checks it at document start, page display and return to visibility. A modal dialog covers the document and blocks ordinary interaction. The extension does not navigate, close, reload or clear your tabs. Sites keep running, audio can continue and sessions can expire independently.

## Limits and recovery

- Browser UI, address bars, titles, previews, settings, history, bookmarks, downloads, other extensions, private windows, local files and special or restricted pages such as extension stores and some PDF viewers are outside coverage. Other profiles have independent state.
- Site access must be granted. Withheld permissions, startup, navigation, frozen tabs, session restoration or worker errors can leave gaps or brief flashes. A page can detect or remove the cover, override the stylesheet or its readiness marker, intercept input or display other UI over it. Browser snapshots or frames painted before injection can still be visible. The cover does not hide data from developer tools or block browser shortcuts.
- Disabling or removing the extension and reloading a page bypasses it. People with local access can edit storage, change permissions or guess a short PIN offline. Cookies, passwords, history and files remain accessible.
- An invalid response or a two-second status timeout produces a recovery cover. The guard retries once after 750 ms. Try switching tabs and back or choose **Retry** if the extension offers it. If the script cannot run after CSS injection, the page can stay blank. Check site permissions and revisit affected tabs. After extension reload or disablement an old cover may persist until page reload. Save work before reloading, as a reload can discard unsaved input.
- Forgotten credential or corrupt storage? There is no recovery service. Removing and reinstalling the extension resets its local configuration. Losing extension data also loses the lock. Set up again.
- No inactivity timer, per-site or per-tab rules, native helper or store distribution in Phase 1.

## Permissions and local data

| Manifest entry | Purpose |
| --- | --- |
| `storage` | Store a version, random salt, derived verifier and lock flag together in trusted extension local storage. |
| `scripting` | Inject the packaged guard into existing tabs without a responding content script. |
| HTTP and HTTPS host access | Find matching open tabs using a URL filter and permit injection across ordinary sites. Broad access can trigger a read/change website data warning. |
| HTTP and HTTPS content script matches | Apply the pending stylesheet and run the packaged guard automatically in new top-level documents. |

No separate tabs permission. No account, network service, telemetry, advertising or sync storage. The worker derives a 256-bit verifier with Web Crypto PBKDF2-HMAC-SHA-256, 600,000 iterations and a fresh 128-bit salt. Plaintext is transient in the extension form, internal message and worker memory. The extension never saves it. Browser password managers and OS backups are outside its control.

## Development

Edit files under `extension/`, reload the extension in the browser manager and refresh test pages. Use disposable browser profiles with synthetic data. The branch workflow runs the native suite on Ubuntu with Playwright 1.58.2.

```sh
node --test tests/state.mjs
npm install --no-save --package-lock=false --ignore-scripts playwright@1.58.2
npx playwright install --with-deps --no-shell chromium
node tests/native.cjs
```

The native suite requires a browser that permits unpacked extensions. The separate `tests/browser.cjs --harness` mode simulates extension APIs and cannot qualify native behavior. The tests use loopback fixtures, generated credentials and temporary profiles. See [REVIEW.md](REVIEW.md) for outstanding checks.

## License

[GNU Affero General Public License v3.0 only](LICENSE) (AGPL-3.0-only). Smith Software Development · contact@smithsoftware.org

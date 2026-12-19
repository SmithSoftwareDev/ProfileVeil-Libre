# Phase 1 review

**CONDITIONAL PASS for Phase 2 planning.** Keep native validation as a gate before expanding the feature set or claiming compatibility. The local logic and simulated integration passed. Actual MV3 loading, delivery and persistence remain unproven.

## Scope and provenance

The clean initial checkout of SmithSoftwareDev/ProfileVeil-Libre matched `578f4d361e7a9ef961f1a7ec89b969107b684d06`. Candidate branch `phase1/core` uses command-scoped author and committer overrides for Smith Software Development and contact@smithsoftware.org. The default identity differed. No previous commits or global settings were changed.

## Evidence

| Check | Result and boundary |
| --- | --- |
| Node 24.22.3, Web Crypto | Both tests passed. First setup, minimum length, independent salts and verifiers, duplicate setup rejection, lock, wrong and correct credentials, failed write, subsequent unlock and malformed state rejection. |
| Chromium 156.0.8078.79, Linux, Playwright 1.62.1, harness | Passed. Real production UI, worker logic and guard ran as web scripts. Checked mismatched confirmation, setup, existing document missing the guard, modal hit testing, clicks, Escape, typing, preserved draft, new tab, navigation, reload, wrong and correct unlock, restored interaction and rejection of a simulated page mutation request. |
| Harness lifecycle and bypass | Passed. Temporary read failure and retry, replacement of the worker page, actual browser close and relaunch with the same test profile, a new document receiving the saved lock, separate fresh profile, uncovered Chromium version page and simulated disablement followed by reload. |
| Native MV3 | Blocked. Chromium reported that administrator policy disables loading unpacked extensions. Default test timed out waiting for the service worker. No policy changes. No Brave run. |

The harness uses a loopback server, simulated sender metadata, web local storage in the background fixture, Playwright bindings and scripted injection. It omits real extension permission enforcement, isolated worlds, browser action popup behavior, runtime messaging, installation/startup events and storage access controls. The internal page falls outside the harness injection rules. Simulated disablement stops future injection. These results cannot establish native behavior.

## API verification and remaining work

Checked Chromium 156's embedded API schemas for storage access levels, scripting injection, runtime messages and lifecycle events, tab queries and messaging. The schemas identify the older tabs injection method as deprecated. Official web documentation and upstream source requests returned HTTP 403, including a retried documentation request. Live documentation verification remains open.

1. Check the [storage access model](https://developer.chrome.com/docs/extensions/reference/api/storage), [scripting targets](https://developer.chrome.com/docs/extensions/reference/api/scripting), [tab permissions](https://developer.chrome.com/docs/extensions/reference/api/tabs), [content script timing](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts), [message responses](https://developer.chrome.com/docs/extensions/develop/concepts/messaging) and [worker lifetime](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) against current official guidance. Chromium 102 is the declared API floor, untested here.
2. Run the default browser test on an unmanaged extension-capable Chromium build. Verify worker termination and revival, native disablement, storage isolation and restart. The browser manager control used by the test can vary by build.
3. Repeat in desktop Brave. Check a tab open before installation, a second profile, HTTPS, withheld site access, restricted pages, background tabs, restored sessions, fullscreen and iframe focus. Check toolbar popup sizing, keyboard and screen reader use. Observe startup flashes and document browser versions and gaps.

## Privacy audit of the candidate

| Files | Review |
| --- | --- |
| extension/manifest.json | Local assets only. HTTP(S) access is broad and necessary for profile-wide automatic coverage. Private mode excluded. No remote resources or external messaging handlers. |
| extension/state.js | One local record with version, flag, salt and verifier. Web Crypto with random salt. No plaintext persistence, logging, sync or recovery endpoint. No protection against local modification or offline guessing. |
| extension/worker.js | Restricts storage to trusted contexts before reads. Checks sender ID and settings URL for mutations. Queries matching tabs transiently, uses IDs, saves no URLs, browsing activity or tab contents. |
| extension/guard.js | Receives status only. Adds a detectable DOM cover and suppresses input events while covered. No credential prompt, keystroke recording, form scraping or network calls. |
| extension/settings.html, extension/settings.css, extension/settings.js | Packaged styles and scripts, system fonts, labelled masked inputs, persistent warning. Form values cleared on submission. Credentials sent only through internal extension messaging. |
| tests/state.mjs, tests/browser.cjs | Random synthetic credentials. Loopback fixture serves only allowlisted assets and a fixed page. No real profile, embedded secrets, test identity or machine-specific path. Harness-only script evaluation uses packaged local source. |
| README.md, REVIEW.md | Approved publisher contact, public project and API references, reproducible commands and limits. No personal Git identity, local paths, private data or raw logs. |

This source review covers the candidate diff. It does not certify browser-managed password storage, browser networking or the host OS.

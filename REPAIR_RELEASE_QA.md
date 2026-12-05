# StoreWitness reliability repair - 5 December 2026

All ten defects identified in the 3-4 December audit have code repairs and verification. This report distinguishes controlled software checks from a physical storefront trial.

| Audit issue | Resulting behavior | Evidence |
| --- | --- | --- |
| Closure warning lost on reconnect | Fresh CLOSED warnings return; unchanged readings do not repeat audio or live-region text. Alternatives recheck after restoration. | Production trip-handler regressions and independent mutation probe |
| Camera leaked after setup failed | Playback/attachment failures stop the acquired tracks and clear their video source. Old requests cannot stop a newer camera session. | Failure, cancellation, replacement and Stop regressions |
| Unsupported POST cleared override | Read-only/unrecognized POST actions return 405 before state settlement. Only the explicit clear action clears an override. | API raw-state/revision regression |
| Authentication rate counters grew without cleanup | All rate insertions prune expired counters and retain at most 5,000 records. | Creation/authentication and concurrent retention regressions |
| Store capacity could race past 1,000 | A conditional SQL insert atomically reserves a place. With 999 boards and 12 simultaneous requests, one succeeds and eleven return 429. | Concurrent API regression |
| Public status not announced accessibly | A dedicated polite live region reports meaningful status and connection changes, without repeating every poll. | Actual app-handler regression and browser DOM inspection |
| Dark error text had poor contrast | Explicit white text on #8d252f gives 8.61:1 contrast; errors have a 44px dismiss control. | Browser computed colors and independent contrast calculation |
| Demo described marker-only scanning | Stage 2 now describes ordinary OPEN/CLOSE/CLOSED text and optional coded markers. Two-feed fusion remains labelled a concept. | Browser stage inspection |
| Wordmark did not select Customer view | Home selects Customer view, preserves Store ID/query and supports normal modified link clicks. | Browser navigation and source review |
| Old error persisted after recovery | Success messages, successful writes, validated pairing, successful camera setup and frame checks clear the old error. Manual dismissal remains available. | App regressions and browser invalid-name then successful-create check |

## Automated and browser validation

The current website suite passes **130 tests**, with zero failures or skips. The final Worker builds and passes Node syntax validation. The repair tests execute actual production functions/handlers with controlled database and browser I/O; they are not simulated claims of camera accuracy.

Browser checks used temporary local storage only: invalid store-name feedback in dark mode, successful pairing clearing that error, masked token presentation, home navigation preserving the selected store, empty Replay Lab availability, polite status markup and the corrected animation stage. No production business record or owner key was changed for those checks.

## Windows CCTV installation package

The separate **StoreWitness-CCTV-Windows.zip** release packages a Windows x64 connector runtime and CPU OCR models. It is a per-user installation with Start, Stop and Uninstall controls. No system service, automatic startup or administrator installation is added. The local dashboard binds to loopback only. Private configuration is separate from installed software; saved credentials use Windows user encryption when the operator explicitly chooses to save them.

The package supports one USB camera or compatible owner-provided RTSP/RTSPS stream. It reads designated OPEN/CLOSE/CLOSED lettering, with a selected sign region and configured hours. No private settings, camera passwords, pairing values, development virtual environment or real footage should enter the public package. The public release contains integrity checks and third-party notices. Frozen-runtime, isolated installation and scanner checks are recorded with the installation package.

Download: https://github.com/aguirre546/storewitness/releases/download/v2026.12.05/StoreWitness-CCTV-Windows.zip

Setup: https://studio.victoraguirre.site/establishment

## Deployment compatibility

No database migration is required. Stored boards, keys, observations and history are preserved. The new rate-bucket format includes expiration outside its opaque hash. The next rate insertion removes legacy transient rate counters once; this resets those short-lived quota counters, not business data.

The site continues to use the existing Cloudflare Pages/D1 project and domain. Updated CSS URLs carry the 20261205-reliability version to avoid reusing cached older styles. Publishing GitHub source and publishing the Direct Upload website are separate operations; verify the final live asset hashes against this source after deployment.

## Storefront acceptance checks still needed

A controlled fixture or installer smoke test does not establish a ten-metre camera range, real CCTV compatibility, night accuracy, background phone alerts or prolonged unattended reliability. Before a business pilot:

1. Obtain the owner's permission, install on its computer and verify its actual USB/IP camera or DVR/NVR stream.
2. Save owner recovery details privately and issue only a restricted connector key to the connector.
3. Test OPEN, CLOSE, CLOSED, unreadable/conflicting text, glare, obstruction and low light at measured 1m, 3m, 5m and 10m distances. Record wrong confident results separately from unreadable results.
4. Check three spaced confirmations, a short break and its expiry, camera/internet loss, restart and recovery. Old evidence must become Unavailable rather than stay confidently Open.
5. Open the customer link on the actual phone. Test sound/vibration while safely parked. The page must stay visible; locked-screen navigation alerts are not implemented.
6. Run an overnight trial and a backup/restoration drill before claiming unattended service. Establish a private support/data-removal route before onboarding businesses; current public support is GitHub only.

Darkness, an empty room or no detected people alone does not establish closure. The two-camera/shutter animation remains a future concept. The installer and website are an unsigned community beta, not certified business-availability or emergency services.

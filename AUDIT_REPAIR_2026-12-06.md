# StoreWitness audit repairs — 6 December 2026

This release repairs the seven confirmed findings from the 5 December audit and two adjacent interface issues found during the repair. It preserves the existing database schema, boards, owner keys and history. Keys change only when an owner explicitly uses replacement or recovery.

## Repaired behavior

| Finding | Result |
| --- | --- |
| Owner replacement lost after overlapping actions | Credential replacement/recovery is single-flight, independent of camera cancellation, and locks conflicting owner actions until completion. Successful replies retain the replacement key and recovery code. |
| Committed replacement reply lost entirely | Updated browser controls generate proposed replacement credentials and initiate a PRIVATE backup download before sending. The backup contains previous and proposed access. The server validates new distinct credentials and stores hashes only. After an unconfirmed result, Check saved replacement verifies or retries the same proposal; it does not generate another set of keys. |
| Contextual OCR wording became a confident status | Browser and connector evaluate whole sign phrases, including split lines. NOT OPEN and PLEASE CLOSE THE DOOR remain UNCERTAIN. A later image enhancement cannot erase an earlier negative/contextual reading and promote the result. |
| Hidden-page late response restarted trip warnings | Hidden/pagehide status updates cannot restart sound or warnings. Returning requests fresh data; a previously unheard fresh closure alerts once. Late alternative results are discarded. |
| Pending camera acquisition survived hiding | Main camera setup cancels when hidden, including pending permission and Start observing. A late acquired stream is released without publishing. |
| Archive/Restore label contradicted the paired store | Labels derive from the current board; switching stores updates them. Pending archive actions are single-flight. |
| Establishment policy navigation missing | Establishment setup loads the shared Terms, Privacy, Contact and Manage cookies controls. |
| Incomplete README storage statement | The description includes metadata, bounded history and up to two explicitly shared JPEG snapshots with their expiry. |
| Connector showed previous store delivery acknowledgement | Reconnecting to another store resets the published flag and previous reading. |
| Destination change left an old trip note | Switching destination clears the previous watch and alternatives notes. |

## Verification

- **167/167 website tests passed**, zero failures/skips. Tests execute production handlers with controlled browser I/O and the real API in isolated SQLite storage.
- **20/20 Python connector tests passed.**
- **8/8 adversarial API scenarios** and **4/4 additional data-boundary scenarios** passed. They cover unauthorized writes, restricted connector permissions, concurrent/single-use recovery, persisted history and credentials, break expiry and snapshot removal. These scenario counts are separate from, and scoped API test counts overlap, the full website suite.
- The Worker builds and passes generated-server syntax validation.
- Independent actual-handler checks verify delayed rotation/recovery replies, repeated actions, camera Stop/hide/pagehide, attempted context switches, lost replies before/after commit, private backup recovery and same-proposal retries. No real production key was changed.
- Local browser smoke checks verify a five-minute break, its public expected-return label, clearing to Unavailable when no observation exists, two retained history events, empty-date filtering with disabled export, and saved-history reload.
- The full Windows x64 executable was rebuilt as **2026.12.05.1**. All **497 manifest files** match their sizes/hashes; ZIP CRC, packaged source and embedded Python-module comparisons pass.
- The new package passed **22/22 isolated installer checks in PowerShell 7** and **22/22 in Windows PowerShell 5.1**. Its test installations removed only their own software and data.
- Actual frozen CPU OCR passed five generated full-size fixtures: OPEN, CLOSE, CLOSED, NOT OPEN and PLEASE CLOSE THE DOOR. The last two remain UNCERTAIN. These are generated fixtures, not physical-camera accuracy measurements.

Windows ZIP SHA-256:

```text
74bec65faf38a2170eadb9c86d88faf2d3d8b4174783e021662d0aeb890f9239
```

Package: [Windows beta 2026.12.05.1](https://github.com/aguirre546/storewitness/releases/tag/v2026.12.05.1).

## Owner backup instructions

The access button explicitly downloads a PRIVATE recovery file before replacing credentials. **Check that the browser saved the file and keep it privately.** A download trigger cannot prove that a person retained the file. Do not send it to public support, upload it to GitHub, or share it with customers. The public Store ID/link contains no owner key.

If the network reply is missing, keep the tab open and use **Check saved replacement** after reconnecting. It first verifies the prepared key and, if it was not committed, retries the original proposal. Download private recovery file can save the same unresolved backup again. If reopening on another device, try the file's `privateToken`; if rejected, use `previousPrivateToken` or `previousRecoveryCode`. Retain both until access is verified. A recovery backup for another Store ID excludes the currently paired store's unrelated private key.

Legacy API clients may still request server-generated replacements without proposed credentials; they do not gain the browser's backup-before-request protection. The updated website uses the protected flow.

## Remaining validation and product limits

This is an unsigned community beta. It is ready for a monitored pilot, not a guarantee of business availability, camera accuracy or continuous unattended operation.

- Ten-metre OCR, real night lighting, glare, obstruction and lens/focus performance require measured camera tests. Software cannot recover letters that lack source-pixel detail.
- One camera per Store ID is supported. Inside/outside camera fusion, automatic shutter understanding, ONVIF discovery and universal CCTV compatibility are future work.
- Darkness, schedule or no detected people alone do not confirm closure.
- The establishment computer, connector process and internet must stay available for public updates. Local OCR models are bundled in the Windows package; no automatic-start service is installed.
- Trip watch requires a visible open website. Locked-screen/background/navigation-app alerts, driving routes and automatic rerouting are not implemented.
- Real-phone vibration, independent Windows/antivirus behavior, prolonged operation, power/network/sleep recovery and backup/restoration drills still need field tests.
- Public snapshots are explicitly owner-shared and short-lived, not independently verified proof. History retains the latest 200 events per store, not unlimited archival.
- Business ownership verification, camera attestation, operational record retirement, stronger distributed-abuse controls, private incident support and production monitoring remain future operational work.

Publishing source, publishing the Windows package, and deploying the Cloudflare Pages site are separate actions. Their final live parity is verified in the coordinating release evidence; local test success alone is not publication proof.


## Phone app and guided setup follow-up - 6 December 2026

The follow-up adds an installable Android/iPhone web app at `/mobile`, explicit public-store link validation, and an optional consent-controlled bookmark containing only one public Store ID. The service worker caches only offline help, its stylesheet and four icons. API responses, customer HTML, status, activity, camera frames and credentials remain network-only. Installation does not add locked-screen or background trip alerts.

The Windows connector version 2026.12.06 uses a guided connection/camera/test workflow. USB is the default; IP-camera addresses and demo controls appear only for their respective modes. Sign crop, mirror and Philippine opening-hour controls remain available under advanced settings. The UI requires a completed local test before Start monitoring. Polling cannot re-enable controls during pending actions, replacement setup clears prior readings, an app restart returns to connection steps, and stopping an unfinished test cannot reuse a previous capture. RTSP addresses clear before switching to a plaintext USB input; USB camera indices can be edited without exposing private addresses or keys. A failed encrypted settings write preserves the previous connected session.

The audit also reproduced and repaired Back/Forward showing a previous store under a changed URL, expired status remaining visible during stalled or delayed replies, and trip actions restoring cached closure alerts or stale branch suggestions after connection loss. The page now consumes request transit time when calculating freshness, expires the display locally, and checks fresh status on returning to the foreground. Changing the Store ID through browser history reloads the page and clears the old private owner session. Save access details privately before navigation.

Combined verification: 205/205 Node tests and 22/22 Python tests passed. These include shipped-handler navigation, delayed-response freshness, offline trip guards, connector wizard races, privacy boundaries, mobile link parsing and service-worker cache exclusions. The local setup browser smoke connected an isolated replay fixture, read OPEN with bundled local OCR without publishing, and unlocked monitoring only after the test.

Physical Android/iPhone installation, phone camera/sound/vibration, USB/RTSP camera compatibility, day/night and distance accuracy, independent Windows machines and overnight/sleep recovery still require real-device testing. No ten-metre reading guarantee or all-object detector is claimed.

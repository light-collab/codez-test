# Storage Guardian / v0.3 source
A white, local-first Windows computer maintenance companion. No voice subsystem or microphone permission.

## Run on Windows 11
1. Extract ZIP to a normal directory. Install Node.js LTS if not already present.
2. Open PowerShell in the extracted Storage-Guardian directory. Run `npm install`, then `npm start`.
3. Ctrl+Shift+Space summons/hides the companion; tray icon opens it; close hides it, Quit Storage Guardian exits it. Enable Launch at login only if desired (packaged build recommended). Storage tab expands the companion into a dashboard.
4. Scan drive, choose a folder, or review temporary files. Scans are limited to 250,000 entries and explicitly indicate partial results. Logical size and possible allocation are separate; no claim of NTFS MFT speed or exact Windows allocation. Duplicate hashing is capped at 2 GiB and review-only. Cleanup moves individually selected, validated top-level files older than seven days in the current user's temporary folder to Recycle Bin, after native confirmation. Do not enable automatic deletion of personal data. Recycle Bin contents still occupy space until emptied separately. Background monitoring checks capacity every five minutes while idle and logs snapshots, with a low-space notification. It does not automatically delete files. Audit JSONL is stored in Electron's userData folder. Reports contain local file paths and should be treated as private.
5. Typed shortcuts: `scan drive`, `scan computer`, `scan folder`, `review temporary files`, `scan temp`.

## Required offline model bundle
The source package does NOT include model weights or the native inference runtime. Obtain a trusted Windows x64 llama.cpp release from https://github.com/ggml-org/llama.cpp/releases (CPU build first). Copy the complete runtime folder, including dependent DLLs, into `runtime/` with `llama-server.exe` at its root. Obtain a license-compatible 1.5–4B instruction GGUF, preferably Q4_K_M; place it at `models/guardian.gguf`. Verify provenance, hashes, dependencies and license terms before distribution. Keep license notices alongside the runtime and model. Storage Guardian launches the packaged model only when chat is used, with a loopback-only random port, generated API key, four CPU threads and 4096 context; no LM Studio/Ollama/cloud account is required once assets are installed. Initial npm dependency installation requires internet. No automatic network fallback. Use `npm run build` to build a Windows NSIS installer including the model and runtime. Build guard checks model header and asset presence, not authenticity. The model-bundled installer requires those assets. The 0.3 maintenance test installer has no inference bundle.

## Cloud options
Explicitly select OpenAI API or Claude API in the chat provider menu. Native consent dialog precedes each request; scan context is not automatically uploaded. In the PowerShell session before `npm start`, set OPENAI_API_KEY and STORAGE_GUARDIAN_OPENAI_MODEL or ANTHROPIC_API_KEY and STORAGE_GUARDIAN_ANTHROPIC_MODEL to your own valid account credentials and model IDs. API billing is separate from consumer subscriptions. No key is embedded. Claude Code CLI, Codex and ChatGPT consumer app account connections are not implemented. The provider adapter is isolated in ai.cjs for further integrations.

## Security and limitations
No arbitrary AI shell execution, no invisible privileged service, no bypass of OS permission checks. AI chat suggests actions; only typed fixed commands and UI invoke the deterministic scanner. A native confirmation plus revalidation guards cleanup; the prototype is not hardened against adversarial filesystem races. Reparse points/cloud placeholders and NTFS accounting need native Windows tests before broad deployment. Windows Installer handles elevation for supported app uninstalls. Background operation lasts while the tray process is running; not a Windows service. Background scans and AI are not benchmarked. Electron is used for a runnable Node-based source prototype instead of Tauri because the original Rust project and packaged sidecar are not available. No original binaries or proprietary code are redistributed. No claim of complete reverse engineering.

## Remaining target features
Native Tauri/Rust host and/or Windows service; MFT + USN journal index; allocation-aware hard links, sparse/compressed files and VSS accounting; storage categories and treemap; Windows cleanup/servicing adapters; safe unattended cleanup policies; uninstall leftovers; history and scheduled scan profiles; CSV/PDF/XLSX/HTML reports; multi-client workspaces and authenticated remote agents; lifecycle policies; richer agent tool calling; Claude Code/Codex adapters; gaming/CPU throttling; signed installer; native Windows regression and performance testing. See REVERSE_ENGINEERING.md.

## Tests
`npm test` runs a fixture test for scan, hard-link deduplication, symlink skipping, duplicate hashing, cleanup candidate validation, changed-file rejection and scan cap. Passed in Linux Node 24; no Windows UI/runtime test performed. All JavaScript files passed syntax checks.

## Windows test installer and maintenance

Run `npm run build:installer` to build the x64 NSIS test installer. This build can be produced without inference assets. The existing `npm run build` verifies the runtime and model before building an offline bundle.

Maintenance includes opt-in daily permanent deletion of old, top-level files in the standard Windows per-user Temp directory. It checks on startup and every five minutes while the tray app runs, records the last attempt across restarts, and prioritizes the largest eligible files up to 100 per run. Turn on Launch at login to keep it running after sign-in. Large files outside Temp remain available for review in Storage.

Maintenance can launch Windows Installer for registered machine-wide MSI products, using Windows UAC for elevation. Other installed apps are accessible through the Windows Installed apps button. See TEST-CHECKLIST.md for feature coverage and test steps.

The Cloud test installer was wrapped with native NSIS after packaging the Windows app. To run the same wrapper, produce the unpacked Windows build with `npx electron-builder --win dir --x64 -c.win.signAndEditExecutable=false`, then run `python installer/build-nsis.py PATH_TO_MAKENSIS dist/win-unpacked StorageGuardian-Setup-0.3.0-x64.exe`. The wrapper uses the NSIS data directory configured for your compiler.

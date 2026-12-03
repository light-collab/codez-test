# Storage Guardian binary evidence and architectural decisions

Static analysis only. No executable was launched. No original source code was recovered.

## Inputs

### copper(1).exe

- Bytes: 12315136

- SHA-256: `7742f6b650a52945df3640bc4e8bc4ef37a4672baf9f81297cb3c64df05b3160`

- GGUF literal offset: -1 (-1 means no literal found, not proof that no packed model exists).

- Evidence markers:

  - `tauri-2.12.5` offset: 0x832077

  - `WebView2` offset: 0x831b73

  - `sidekick.mjs` offset: 0x84a7f7

  - `src\sidecar.rs` offset: 0x84a780

  - `src\voice.rs` offset: 0x849ed4

  - `sidecar_send` offset: 0x849cb0

  - `set_hit_rects` offset: 0x849c9e

  - `set_typing` offset: 0x849cbc

  - `set_hot` offset: 0x849c94

  - `drag_window` offset: 0x849d30

  - `esc_watch` offset: 0x849d11

  - `guide_aside` offset: 0x849d25

### roamies(1).exe

- Bytes: 12186624

- SHA-256: `2738c3d94e2b23ccb0b98dac5c6e220eeb629ebcf7526fc4dd3c6d202f1ed07a`

- GGUF literal offset: -1 (-1 means no literal found, not proof that no packed model exists).

- Evidence markers:

  - `tauri-2.12.5` offset: 0x83f97d

  - `WebView2` offset: 0x83f483

  - `sidekick.mjs` offset: 0x857fdf

  - `src\sidecar.rs` offset: 0x857f68

  - `src\voice.rs` offset: 0x857784

  - `sidecar_send` offset: 0x8575cd

  - `set_hit_rects` offset: 0x8575bb

  - `set_typing` offset: 0x8575d9

  - `set_hot` offset: 0x8575b1

  - `drag_window` not found

  - `esc_watch` offset: 0x857619

  - `guide_aside` offset: 0x857622

## Reconstruction

Both contain Tauri 2.12.5, WebView2, Rust build paths, a sidecar filename and voice/interaction IPC markers. The evidence supports a shared host/sidecar/desktop interaction design; it does not establish the sidecar implementation or exact call graph. Copper adds Copper-specific guide strings. The original installations or source repositories are needed to inspect the full sidecar and GGUF configuration.

## New implementation

The prototype replaces voice and unrelated workflows with a white compact desktop companion, typed chat, tray monitor, explicit tool IPC and local-first inference. Electron is an independent replacement host, not a rebuilt Tauri executable. The previous storage reverse engineering report describes the target MFT, cleanup handler and enterprise systems; these are not silently marked implemented.

## Further reverse engineering needed

Obtain source or installed app folders (especially sidecar/sidekick.mjs and bundled resources), verify licenses, inspect actual command dispatch and model startup, and run Windows traces of tray/window behavior. Windows Storage Settings and Disk Cleanup DLLs have not been supplied; prior documentation research is not disassembly.
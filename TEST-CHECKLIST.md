# Storage Guardian 0.3.6 Windows test checklist

Use a Windows 11 x64 test machine or VM and disposable files and apps. The test installer is unsigned. Check the SHA-256 supplied with the download before launching it.

## Install and tray

- Install the application and launch it. Check that it starts in the tray. Open it from the tray and verify the window, shortcuts and tray menu say Storage Guardian.
- Use Ctrl+Shift+Space to hide and reopen it. Close the window and reopen it from the tray. Quit from the tray to stop the app.
- On first launch from a clean Windows profile, verify Launch at login is enabled. Sign out and back in and check that the app starts in the tray. Disable Launch at login and verify that your preference survives a restart.
- Verify the system-drive capacity display and the Background monitoring toggle. The monitor records idle capacity checks and warns when free space falls below 10%.

## Scan and review storage

- In Storage, run Scan drive and Choose folder. Check the live progress while scanning. Check the resulting path, logical usage, largest folders and files, and error/skip counts. Expand Scan errors when available.
- Cancel a scan and verify it is marked partial. Cancel the folder picker and verify that the previous results stay visible.
- Put two disposable files with identical contents in your test folder. Scan it, run Find duplicates, and check the matching group. Export JSON and verify the exported scan describes the folder.
- Select temporary-file candidates, view duplicate results, and return to the scan. Selections should persist. Cancel the recycle confirmation and verify nothing moves. Confirm only for disposable files and check the Recycle Bin and reported outcomes.

## Daily temporary-file cleanup

- With a clean install, verify daily cleanup is enabled on the first app launch. For the fixture steps below, turn daily cleanup off first. When re-enabling it, cancel the consent prompt once and confirm the toggle stays off.
- With daily cleanup off, create one disposable old file, one fresh file, and one old nested file in the standard user Temp folder. In PowerShell, run:

  ```powershell
  $fixture = Join-Path $env:LOCALAPPDATA 'Temp'
  $old = Join-Path $fixture 'StorageGuardian-test-old.txt'
  $fresh = Join-Path $fixture 'StorageGuardian-test-fresh.txt'
  $nested = Join-Path $fixture 'StorageGuardian-test-subfolder'
  New-Item -Path $nested -ItemType Directory -ErrorAction Stop | Out-Null
  $nestedFile = Join-Path $nested 'nested.txt'
  New-Item -Path $old,$fresh,$nestedFile -ItemType File -Value 'Storage Guardian test' -ErrorAction Stop | Out-Null
  (Get-Item -LiteralPath $old).LastWriteTime = (Get-Date).AddDays(-8)
  (Get-Item -LiteralPath $nestedFile).LastWriteTime = (Get-Date).AddDays(-8)
  ```

- After preparing the fixture, enable daily cleanup, quit, and reopen the app. Verify the preference persists and wait for Maintenance to show the last-run result and the next due time. A previously completed run is due again after 24 hours. Startup and wake from sleep check for due work. The app also checks every five minutes. It can process other eligible files in the test user's Temp folder.
- Verify the old top-level file is gone and does not appear in the Recycle Bin. The fresh file and old nested file should remain. For a cap test, create more than 100 eligible disposable files and confirm one run permanently deletes at most 100, prioritizing larger files. Used, changed, linked, or inaccessible files may be skipped.
- Restart the app within 24 hours. It should not run another sweep. Turn daily cleanup off and confirm it stays off after restart. Quitting the app stops checks until it runs again.
- With the window hidden, verify a cleanup notification shows the deletion count and logical size, or reports that no files were deleted. Check Windows notification settings if a toast is suppressed. Verify cleanup outcomes in Maintenance and inspect `%APPDATA%\Storage Guardian\audit.jsonl`. Files moved to the Recycle Bin during manual review can still occupy disk space. Empty it separately only when you are sure.

## Uninstall apps

- Install a disposable machine-wide MSI package. Open Maintenance. Verify the list loads automatically and shows names, versions, publishers and registered icons where available. Check that apps without a registered icon show an initial. Search by name or publisher and clear the search to restore the full list.
- Select the disposable app, click Uninstall selected app, then cancel. Reopen the list and verify it is still installed.
- Repeat and approve the Windows UAC prompt if shown. Complete the vendor's uninstall prompts. Verify Storage Guardian reports the result and Windows Installed apps no longer lists the package.
- Close a vendor uninstall prompt or decline UAC and check that the app remains installed. Test a non-MSI app through Open Windows Installed apps.
- The app launches registered Windows Installer products by product code. Windows Installed apps handles other registered apps. Packages with no working uninstaller need their vendor's removal procedure.

## Assistant

- On the Assistant tab, enter `scan folder` and confirm the folder picker opens. In AI settings, select a cloud provider, save a valid key and model, and confirm the password field clears. Restart and verify it shows a saved key. Send a message in Assistant and approve the provider prompt, then remove the key and check that the Assistant asks for configuration. The test installer contains no local model or llama.cpp runtime. The README covers installing those files and the optional cloud providers.

## Remove Storage Guardian

- Quit Storage Guardian from the tray, then uninstall it through Windows Installed apps. Verify the Start menu shortcut and the installed files under `%LOCALAPPDATA%\Programs\Storage Guardian` are removed. The user-data folder retains your audit and settings.

## Storage sphere

- Scan the Windows drive and confirm that the sphere opens. Select each category hub and legend entry. Compare category totals and verify its files are ordered largest first. Drag to rotate, use the zoom and reset controls, and try the arrow keys with the sphere focused. Select a file from the graph and the ranked list and verify the same path, size, and rank appear.
- Scan a folder containing only personal files. Confirm the largest files appear under Other files and that empty categories show an empty state. Return to scan results to access the existing cleanup controls.

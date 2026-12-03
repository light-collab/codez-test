const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const path = require('node:path');
const fs = require('node:fs/promises');
const {scan, cleanupCandidates, validateCandidate} = require('./engine.cjs');

const DAY = 86_400_000;
const DAILY_LIMIT = 100;
const exec = promisify(execFile);
const PRODUCT_CODE = /^\{[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\}$/i;

async function readSchedule(file, defaultEnabled = false) {
    try {
        const saved = JSON.parse(await fs.readFile(file, 'utf8'));
        return {enabled: saved.enabled === true, lastRun: Number(saved.lastRun) || 0, summary: saved.summary ?? null, startupConfigured: saved.startupConfigured === true};
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return {enabled: defaultEnabled, lastRun: 0, summary: null, startupConfigured: false};
    }
}

async function saveSchedule(file, settings) {
    await fs.mkdir(path.dirname(file), {recursive: true});
    await fs.writeFile(file + '.tmp', JSON.stringify(settings), 'utf8');
    await fs.rename(file + '.tmp', file);
}

function isDue(settings, now = Date.now()) {
    return settings.enabled && (!settings.lastRun || now - settings.lastRun >= DAY);
}

async function sweepTemporaryFiles(temp, remove, {exclude = [], signal} = {}) {
    signal?.throwIfAborted();
    const root = await fs.realpath(temp);
    const home = await fs.realpath(require('node:os').homedir());
    const safeRoot = root.toLowerCase();
    const safeHome = home.toLowerCase();
    const forbidden = [path.parse(root).root, home, process.env.SystemRoot].filter(Boolean);
    if (forbidden.some(dir => safeRoot === path.resolve(dir).toLowerCase()) || safeHome.startsWith(safeRoot + path.sep)) {
        throw Error('Automatic cleanup could not verify the temporary folder.');
    }
    if (process.platform === 'win32') {
        const expected = path.join(home, 'AppData', 'Local', 'Temp');
        if (safeRoot !== expected.toLowerCase() ||
            !safeRoot.startsWith(safeHome + path.sep)) {
            throw Error('Daily cleanup requires the standard per-user Windows Temp folder.');
        }
    }
    const result = await scan(root, {limit: 20_000, exclude, signal, topLevelOnly: true});
    const candidates = cleanupCandidates(result, root).sort((a, b) => b.size - a.size);
    let removed = 0;
    let bytes = 0;
    let skipped = 0;
    for (const file of candidates.slice(0, DAILY_LIMIT)) {
        if (signal?.aborted) break;
        try {
            await remove(await validateCandidate(file, root));
            removed++;
            bytes += file.size;
        } catch {
            skipped++;
        }
    }
    return {removed, bytes, skipped, unprocessed: candidates.length - removed - skipped, scanErrors: result.errorCount, partial: result.truncated || Boolean(signal?.aborted)};
}

function formatCleanupNotification(summary) {
    if (summary.error) {
        return {
            title: 'Storage Guardian · Cleanup failed',
            body: 'The scheduled temporary-file cleanup could not finish.'
        };
    }
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let amount = summary.bytes;
    let unit = 0;
    while (amount >= 1024 && unit < units.length - 1) {
        amount /= 1024;
        unit++;
    }
    const total = `${amount.toLocaleString(undefined, {maximumFractionDigits: 1})} ${units[unit]}`;
    const removed = summary.removed === 1 ? '1 temporary file' : `${summary.removed} temporary files`;
    const result = summary.removed ? `Deleted ${removed} totaling ${total}.` :
        'No temporary files were deleted.';
    const details = [];
    if (summary.skipped) details.push(`${summary.skipped} skipped`);
    if (summary.unprocessed) details.push(`${summary.unprocessed} left for later`);
    if (summary.scanErrors) details.push(`${summary.scanErrors} scan error${summary.scanErrors === 1 ? "" : "s"}`);
    return {
        title: summary.partial ? 'Storage Guardian · Partial cleanup' : 'Storage Guardian · Daily cleanup',
        body: details.length ? `${result} ${details.join(' · ')}.` : result
    };
}

function powershell(script, timeout) {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return exec(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true, timeout, maxBuffer: 2 * 1024 * 1024
    });
}

async function listInstalledApps() {
    const script = `
        $ErrorActionPreference = 'Stop'
        [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
        $roots = @(
            'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
            'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
            'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
            'HKCU:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
        )
        $apps = foreach ($root in $roots) {
            if (Test-Path -LiteralPath $root) {
                Get-ItemProperty -Path "$root\\*" | Where-Object {
                    $_.DisplayName -and $_.SystemComponent -ne 1
                } | Select-Object PSPath, PSChildName, DisplayName, DisplayVersion, Publisher, DisplayIcon, WindowsInstaller
            }
        }
        ConvertTo-Json -InputObject @($apps | Where-Object { $_ }) -Compress
    `;
    const {stdout} = await powershell(script, 30_000);
    const apps = new Map();
    for (const item of JSON.parse(stdout)) {
        if (typeof item.DisplayName !== 'string' || typeof item.PSPath !== 'string') continue;
        const productCode = item.WindowsInstaller === 1 && item.PSPath.includes('HKEY_LOCAL_MACHINE') &&
            PRODUCT_CODE.test(item.PSChildName) ? item.PSChildName.toUpperCase() : null;
        const id = productCode ?? item.PSPath;
        apps.set(id, {
            id, productCode, name: item.DisplayName, version: item.DisplayVersion,
            publisher: item.Publisher, iconPath: registeredIconPath(item.DisplayIcon)
        });
    }
    return [...apps.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function registeredIconPath(displayIcon, drive = process.env.SystemDrive || 'C:') {
    if (typeof displayIcon !== 'string') return null;
    const raw = displayIcon.trim();
    const quoted = raw.match(/^"([^"]+)"(?:\s*,\s*-?\d+)?$/);
    const filename = quoted ? quoted[1] : raw.replace(/,\s*-?\d+$/, '').trim();
    const normalized = path.win32.normalize(filename);
    if (!normalized.toLowerCase().startsWith(drive.toLowerCase() + '\\') ||
        normalized.slice(2).includes(':') || !/\.(exe|ico)$/i.test(normalized)) return null;
    return normalized;
}

async function uninstallMsi(id) {
    if (typeof id !== 'string' || !PRODUCT_CODE.test(id)) throw Error('Invalid Windows Installer product code.');
    const {stdout} = await powershell(`
        $ErrorActionPreference = 'Stop'
        try {
            $exe = Join-Path $env:SystemRoot 'System32\\msiexec.exe'
            $process = Start-Process -FilePath $exe -ArgumentList '/x', '${id}', '/norestart' -Verb RunAs -Wait -PassThru
            [Console]::WriteLine($process.ExitCode)
        } catch {
            $errorRecord = $_.Exception
            while ($errorRecord) {
                if ($errorRecord -is [System.ComponentModel.Win32Exception] -and $errorRecord.NativeErrorCode -eq 1223) {
                    [Console]::WriteLine(1223)
                    exit 0
                }
                $errorRecord = $errorRecord.InnerException
            }
            throw
        }
    `, 0);
    const code = Number.parseInt(stdout.trim(), 10);
    if (!Number.isInteger(code)) throw Error('Windows Installer returned no exit code.');
    return code;
}

module.exports = {readSchedule, saveSchedule, isDue, sweepTemporaryFiles, formatCleanupNotification, listInstalledApps, registeredIconPath, uninstallMsi};

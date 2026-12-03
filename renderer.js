const $=id=>document.getElementById(id), gb=n=>(n/1024**3).toFixed(2)+' GiB';const status=async()=>{try{const s=await storageGuardian.status();$('status').textContent='System monitoring available';$('capacity').textContent=`${gb(s.capacity.free)} free / ${gb(s.capacity.total)}`;$('meterFill').style.width=`${100*(1-s.capacity.free/s.capacity.total)}%`;$('startup').checked=s.startup;$('startup').disabled=s.platform!=='win32';$('monitor').checked=s.monitor;$('shortcut').textContent=s.hotkey?'Ctrl + Shift + Space':'Shortcut unavailable — use tray';}catch(e){$('status').textContent=e.message;}};status();setInterval(status,60000);$('hide').onclick=()=>storageGuardian.hide();$('startup').onchange=async e=>{try{e.target.checked=await storageGuardian.startup(e.target.checked);}catch(err){$('status').textContent=err.message;}};$('monitor').onchange=e=>storageGuardian.monitor(e.target.checked);document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{storageGuardian.layout(b.dataset.tab!=='chat');document.querySelectorAll('.pane').forEach(x=>x.classList.toggle('hidden',x.id!==b.dataset.tab));document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('selected',x===b));if(b.dataset.tab==='maintenance')void loadApps();
if(b.dataset.tab==='aiSettings'){
    const provider=$('provider').value;
    if(provider!=='local')$('cloudProvider').value=provider;
    void loadCloudSettings();
}
else $('cloudKey').value='';});function msg(t,cls){const p=document.createElement('p');p.className=cls;p.textContent=t;$('messages').append(p);p.scrollIntoView();} $('send').onclick=async()=>{const t=$('text').value.trim();if(!t)return;$('text').value='';msg(t,'user');const cmd={'scan drive':'drive','scan computer':'drive','review temporary files':'temp','scan temp':'temp','scan folder':'folder'}[t.toLowerCase().replace(/[.!?]+$/,'')];if(cmd){msg('Opening the storage scanner. Results will appear in Storage.','assistant');document.querySelector('[data-tab=storage]').click();document.querySelector(`[data-scan=${cmd}]`).click();return;} $('send').disabled=true;try{msg(await storageGuardian.chat(t,$('provider').value),'assistant');}catch(e){msg(e.message,'assistant');}finally{$('send').disabled=false;}};

const scanButtons = [...document.querySelectorAll('[data-scan]')];
const storageActions = [...scanButtons, $('duplicates'), $('overview'), $('showMap'), $('export'), $('cleanup')];
const selections = new Set();
let latest = null;
let view = 'scan';
let operation = null;
let cleanupComplete = false;

function size(bytes) {
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
    const unit = bytes > 0 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0;
    return `${(bytes / 1024 ** unit).toLocaleString(undefined, {maximumFractionDigits: 1})} ${units[unit]}`;
}

function updateActions() {
    storageActions.forEach(button => { button.disabled = Boolean(operation); });
    $('cancel').disabled = operation !== 'scan';
    $('duplicates').disabled = Boolean(operation) || !latest || view === 'duplicates';
    $('export').disabled = Boolean(operation) || !latest;
    $('overview').classList.toggle('hidden', view === 'scan');
    $('showMap').disabled = Boolean(operation) || !latest?.categories || view === 'map';
    $('storageMap').classList.toggle('hidden', view !== 'map');
    $('results').classList.toggle('hidden', view === 'map');
    $('cleanup').classList.toggle('hidden', view !== 'scan' || cleanupComplete || !latest?.candidates.length);
    $('cleanup').disabled = Boolean(operation) || !selections.size;
    $('cleanup').textContent = selections.size ? `Recycle selected files (${selections.size})` : 'Recycle selected files';
    document.querySelectorAll('[data-candidate]').forEach(input => { input.disabled = Boolean(operation); });
}

function addResult(tag, content) {
    const element = document.createElement(tag);
    element.textContent = content;
    $('results').append(element);
    return element;
}

function row(file, selectable = false) {
    const entry = addResult('div', '');
    entry.className = 'entry';
    const label = document.createElement(selectable ? 'label' : 'span');
    if (selectable) {
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.dataset.candidate = file.id;
        checkbox.checked = selections.has(file.id);
        checkbox.onchange = () => {
            if (checkbox.checked) selections.add(file.id);
            else selections.delete(file.id);
            updateActions();
        };
        label.append(checkbox);
    }
    label.append(document.createTextNode(`${size(file.size)} — ${file.path}`));
    entry.append(label);
}

function showScan() {
    view = 'scan';
    $('results').replaceChildren();
    const {root, bytes, seen, errorCount, errors, skipped, truncated, folders, largest, candidates, candidateCount} = latest;
    $('scanStatus').textContent = `${truncated ? 'Partial scan · ' : ''}${size(bytes)} logical · ${seen.toLocaleString()} entries · ${skipped} skipped · ${errorCount} errors`;
    addResult('h3', 'Scanned location');
    addResult('p', root).className = 'scan-root';
    if (!cleanupComplete && candidates.length) {
        addResult('h3', 'Temporary files eligible for review');
        if (candidateCount > candidates.length) {
            addResult('p', `Showing the ${candidates.length} largest of ${candidateCount.toLocaleString()} eligible files.`);
        }
        candidates.forEach(file => row(file, true));
    }
    addResult('h3', 'Largest folders');
    if (!folders.length) addResult('p', 'No folders with measured file usage.');
    folders.forEach(folder => row(folder));
    addResult('h3', 'Largest files');
    if (!largest.length) addResult('p', 'No files found.');
    largest.forEach(file => row(file));
    if (errorCount && errors?.length) {
        const details = addResult('details', '');
        const summary = document.createElement('summary');
        summary.textContent = `Scan errors (${errors.length} of ${errorCount})`;
        details.append(summary);
        const list = document.createElement('ul');
        for (const error of errors) {
            const item = document.createElement('li');
            item.textContent = `${error.code || 'Error'} — ${error.path}`;
            list.append(item);
        }
        details.append(list);
    }
    updateActions();
}

async function runOperation(name, action) {
    if (operation) return;
    operation = name;
    updateActions();
    try {
        await action();
    } catch (error) {
        $('scanStatus').textContent = error.message;
    } finally {
        operation = null;
        updateActions();
    }
}

scanButtons.forEach(button => {
    button.onclick = () => runOperation('scan', async () => {
        $('scanStatus').textContent = 'Scanning…';
        let waiting = true;
        const progress = setInterval(async () => {
            try {
                const snapshot = await storageGuardian.scanProgress();
                if (waiting && snapshot && !$('cancel').disabled) {
                    $('scanStatus').textContent = `Scanning… ${snapshot.seen.toLocaleString()} entries · ${size(snapshot.bytes)} measured · ${snapshot.errorCount} errors`;
                }
            } catch {
                // The scan result reports errors if progress becomes unavailable.
            }
        }, 750);
        let result;
        try {
            result = await storageGuardian.scan(button.dataset.scan);
        } finally {
            waiting = false;
            clearInterval(progress);
        }
        if (!result) {
            $('scanStatus').textContent = 'Folder selection cancelled.';
            return;
        }
        latest = result;
        selections.clear();
        cleanupComplete = false;
        showStorageMap();
    });
});

$('cancel').onclick = () => {
    $('cancel').disabled = true;
    $('scanStatus').textContent = 'Stopping scan…';
    storageGuardian.cancel().catch(error => { $('scanStatus').textContent = error.message; });
};
function showStorageMap() {
    if (!latest?.categories) return showScan();
    view = 'map';
    const {root, errorCount, skipped, truncated} = latest;
    $('scanStatus').textContent = `${truncated ? 'Partial scan' : 'Scan complete'} · ${root} · ${skipped} skipped · ${errorCount} errors`;
    updateActions();
    renderStorageSphere(latest, size);
}
$('overview').onclick = showScan;
$('showMap').onclick = showStorageMap;
$('duplicates').onclick = () => runOperation('duplicates', async () => {
    $('scanStatus').textContent = 'Hashing equal-size files…';
    const result = await storageGuardian.duplicates();
    view = 'duplicates';
    $('results').replaceChildren();
    addResult('h3', `${result.groups.length} matching groups`);
    if (!result.groups.length) addResult('p', 'No matches found among the files checked.');
    result.groups.forEach((group, index) => {
        addResult('h3', `Group ${index + 1}`);
        group.forEach(file => row(file));
    });
    $('scanStatus').textContent = `${latest.truncated ? 'Partial scan · ' : ''}${size(result.hashed)} hashed · ${result.skipped} files skipped during hashing`;
});

$('cleanup').onclick = () => runOperation('cleanup', async () => {
    const result = await storageGuardian.cleanup([...selections]);
    if (result.cancelled) return;
    const recycled = result.outcomes.filter(item => item.status === 'recycled').length;
    const skipped = result.outcomes.length - recycled;
    selections.clear();
    cleanupComplete = true;
    view = 'cleanup';
    $('results').replaceChildren();
    addResult('h3', 'Cleanup results');
    result.outcomes.forEach(item => {
        row({...item, size: item.size ?? 0, path: `${item.status} — ${item.path}`});
        if (item.error) addResult('p', item.error);
    });
    $('scanStatus').textContent = `${recycled} moved to Recycle Bin · ${skipped} skipped. Rescan to refresh usage.`;
    status();
});

$('export').onclick = () => runOperation('export', async () => {
    if (await storageGuardian.export()) $('scanStatus').textContent = 'Report saved.';
});
updateActions();

let scheduleChanging = false;

const DAY = 86_400_000;

function showSchedule(settings) {
    const next = settings.lastRun + DAY;
    $('nextCleanup').textContent = !settings.enabled ? 'Automatic cleanup is off.' :
        next <= Date.now() ? 'Cleanup is due and will run while Storage Guardian is active.' :
        `Next cleanup due ${new Date(next).toLocaleString()}.`;
    $('automaticSummary').textContent = !settings.enabled ? 'Automatic cleanup is off.' :
        settings.summary?.error ? 'Last automatic cleanup failed. See Maintenance.' :
        Number.isInteger(settings.summary?.removed) ? `Last cleanup removed ${settings.summary.removed} temporary files.` :
        'Automatic cleanup is on.';
    $('daily').checked = settings.enabled;
    const summary = settings.summary;
    const lastRun = settings.lastRun ? new Date(settings.lastRun).toLocaleString() : '';
    if (!lastRun) {
        $('dailyStatus').textContent = settings.enabled ? 'First run due at the next maintenance check.' : 'Daily cleanup is off.';
    } else if (summary?.error) {
        $('dailyStatus').textContent = `Last run ${lastRun} · ${summary.error}`;
    } else if (summary?.started) {
        $('dailyStatus').textContent = `Last run started ${lastRun}. No result recorded yet.`;
    } else if (summary) {
        $('dailyStatus').textContent = `Last run ${lastRun} · ${summary.removed} permanently deleted (${size(summary.bytes)} logical) · ${summary.skipped} skipped · ${summary.unprocessed} unprocessed · ${summary.scanErrors} scan errors${summary.partial ? ' · partial scan' : ''}`;
    }
}

async function refreshSchedule() {
    try {
        const {platform} = await storageGuardian.status();
        const supported = platform === 'win32';
        maintenanceSupported = supported;
        if (!loadingApps && !uninstallingApp) $('loadApps').disabled = !supported;
        $('appSettings').disabled = !supported;
        if (supported && !$('maintenance').classList.contains('hidden')) void loadApps();
        if (supported) {
            if (!scheduleChanging) {
                const settings = await storageGuardian.schedule();
                if (!scheduleChanging) {
                    showSchedule(settings);
                    $('daily').disabled = false;
                }
            }
        } else {
            $('dailyStatus').textContent = 'Scheduled cleanup and app uninstall are available on Windows.';
        }
    } catch (error) {
        $('dailyStatus').textContent = error.message;
    }
}

$('daily').onchange = async event => {
    const enabled = event.target.checked;
    scheduleChanging = true;
    $('daily').disabled = true;
    try {
        showSchedule(await storageGuardian.setSchedule(enabled));
    } catch (error) {
        $('daily').checked = !enabled;
        $('dailyStatus').textContent = error.message;
    } finally {
        scheduleChanging = false;
        $('daily').disabled = false;
    }
};
$('appSettings').onclick = () => storageGuardian.appSettings().catch(error => {
    $('appStatus').textContent = error.message;
});
const appList = $('installedApps');
let maintenanceSupported = false;
let loadingApps = false;
let appsLoaded = false;
let uninstallingApp = false;
let selectedApp = null;
const appSearch = $('appSearch');
appSearch.oninput = () => {
    const query = appSearch.value.trim().toLocaleLowerCase();
    for (const row of appList.children) {
        row.hidden = !row.textContent.toLocaleLowerCase().includes(query);
        if (row.hidden && selectedApp?.row === row) {
            row.querySelector('input').checked = false;
            selectedApp = null;
            $('uninstallApp').disabled = true;
        }
    }
};

function renderApp(entry) {
    const row = document.createElement('label');
    row.className = 'installed-app';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'installed-app';
    radio.addEventListener('change', () => {
        selectedApp = {...entry, row};
        $('uninstallApp').disabled = !entry.productCode;
        $('appStatus').textContent = entry.productCode ?
            `Selected ${entry.name}` : `Use Windows Installed apps to uninstall ${entry.name}.`;
    });
    const icon = entry.icon ? document.createElement('img') : document.createElement('span');
    icon.className = 'installed-app-icon';
    if (entry.icon) {
        icon.src = entry.icon;
        icon.alt = '';
    } else {
        icon.textContent = entry.name.trim().slice(0, 1).toUpperCase() || '•';
        icon.setAttribute('aria-hidden', 'true');
    }
    const name = document.createElement('span');
    name.textContent = [entry.name, entry.version, entry.publisher].filter(Boolean).join(' · ');
    row.append(radio, icon, name);
    return row;
}

async function loadApps(refresh = false) {
    if (!maintenanceSupported || loadingApps || uninstallingApp || (appsLoaded && !refresh)) return;
    loadingApps = true;
    $('loadApps').disabled = true;
    $('uninstallApp').disabled = true;
    $('appStatus').textContent = 'Loading installed apps…';
    selectedApp = null;
    appList.replaceChildren();
    appSearch.disabled = true;
    try {
        const apps = await storageGuardian.installedApps();
        appList.append(...apps.map(renderApp));
        appSearch.disabled = apps.length === 0;
        appSearch.oninput();
        $('appStatus').textContent = `${apps.length} registered desktop apps found.`;
        appsLoaded = true;
    } catch (error) {
        $('appStatus').textContent = error.message;
    } finally {
        loadingApps = false;
        $('loadApps').disabled = false;
    }
}
$('loadApps').onclick = () => loadApps(true);

$('uninstallApp').onclick = async () => {
    const entry = selectedApp;
    if (!entry?.productCode || uninstallingApp || loadingApps) return;
    uninstallingApp = true;
    appList.querySelectorAll('input').forEach(input => { input.disabled = true; });
    $('loadApps').disabled = true;
    $('uninstallApp').disabled = true;
    $('appStatus').textContent = 'Waiting for Windows Installer…';
    try {
        const {code} = await storageGuardian.uninstallApp(entry.id);
        switch (code) {
            case 0:
            case 3010:
            case 1641:
                entry.row.remove();
                selectedApp = null;
                $('appStatus').textContent = code === 0 ? 'Uninstall completed.' : 'Uninstall completed. Windows reported a restart.';
                break;
            case 1602:
            case 1223:
                $('appStatus').textContent = 'Uninstall cancelled.';
                break;
            default:
                $('appStatus').textContent = `Windows Installer returned code ${code}.`;
        }
    } catch (error) {
        $('appStatus').textContent = error.message;
    } finally {
        uninstallingApp = false;
        $('loadApps').disabled = false;
        appList.querySelectorAll('input').forEach(input => { input.disabled = false; });
        $('uninstallApp').disabled = !selectedApp?.productCode;
    }
};

refreshSchedule();
setInterval(refreshSchedule, 60_000);

const cloudForm = $('cloudForm');
const cloudProvider = $('cloudProvider');
const cloudModel = $('cloudModel');
const cloudKey = $('cloudKey');
const cloudSave = $('cloudSave');
const cloudForget = $('cloudForget');
let cloudRequest = 0;

function showCloudSettings(settings) {
    cloudModel.value = settings.model;
    cloudKey.value = '';
    cloudKey.disabled = !settings.canSaveKey;
    cloudSave.disabled = false;
    cloudForget.disabled = settings.keySource !== 'saved';
    const help = {
        saved: 'A key is saved for this provider. Leave the field blank to keep it.',
        environment: 'This provider uses a key from the environment. Enter a key here to override it.',
        none: 'Paste the API key from your provider’s developer console.'
    };
    $('cloudKeyInfo').textContent = settings.canSaveKey ? help[settings.keySource] :
        'Windows key encryption is unavailable. You can still use an environment key.';
}

async function loadCloudSettings() {
    const request = ++cloudRequest;
    cloudKey.value = '';
    cloudModel.value = '';
    cloudKey.disabled = true;
    cloudSave.disabled = true;
    cloudForget.disabled = true;
    $('cloudStatus').textContent = 'Loading settings…';
    try {
        const settings = await storageGuardian.cloudStatus(cloudProvider.value);
        if (request !== cloudRequest) return;
        showCloudSettings(settings);
        $('cloudStatus').textContent = '';
    } catch (error) {
        if (request === cloudRequest) $('cloudStatus').textContent = error.message;
    }
}
cloudProvider.onchange = loadCloudSettings;

async function updateCloudSettings(action, message) {
    const request = ++cloudRequest;
    const provider = cloudProvider.value;
    const model = cloudModel.value;
    const key = cloudKey.value;
    cloudKey.value = '';
    cloudProvider.disabled = true;
    cloudModel.disabled = true;
    cloudKey.disabled = true;
    cloudSave.disabled = true;
    cloudForget.disabled = true;
    try {
        const settings = await action(provider, model, key);
        if (request !== cloudRequest) return;
        showCloudSettings(settings);
        $('cloudStatus').textContent = message;
        if (settings.model && settings.keySource !== 'none') $('provider').value = provider;
    } catch (error) {
        if (request !== cloudRequest) return;
        await loadCloudSettings();
        cloudModel.value = model;
        $('cloudStatus').textContent = error.message;
    } finally {
        cloudProvider.disabled = false;
        cloudModel.disabled = false;
    }
}

cloudForm.onsubmit = event => {
    event.preventDefault();
    if (!cloudSave.disabled) {
        void updateCloudSettings((provider, model, key) => storageGuardian.saveCloudSettings(provider, model, key), 'Saved.');
    }
};
cloudForget.onclick = () => updateCloudSettings(provider => storageGuardian.forgetCloudKey(provider), 'Saved key removed.');

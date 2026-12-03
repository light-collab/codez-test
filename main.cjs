const {app,BrowserWindow,Tray,Menu,globalShortcut,ipcMain,dialog,shell,nativeImage,Notification,powerMonitor,safeStorage}=require('electron');const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');const {scan,duplicates,cleanupCandidates,validateCandidate}=require('./engine.cjs');const {Brain}=require('./ai.cjs');
const {classifyStorage, windowsStorageCategories} = require('./storage-map.cjs');
const {createCloudSettings} = require('./cloud-settings.cjs');
const {readSchedule, saveSchedule, isDue, sweepTemporaryFiles, formatCleanupNotification, listInstalledApps, registeredIconPath, uninstallMsi} = require('./maintenance.cjs');
const windows = process.platform === 'win32';
const scheduleFile = () => path.join(app.getPath('userData'), 'maintenance.json');

const loginArgs = ['--background'];
const appId = require('./package.json').build.appId;
if (windows) app.setAppUserModelId(appId);

function configureNotificationShortcut() {
    if (!windows || !app.isPackaged) return;
    const shortcut = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Storage Guardian.lnk');
    try {
        const current = shell.readShortcutLink(shortcut);
        if (path.resolve(current.target).toLowerCase() === path.resolve(process.execPath).toLowerCase() &&
            current.appUserModelId !== appId) {
            shell.writeShortcutLink(shortcut, 'update', {appUserModelId: appId});
        }
    } catch {
        // An installer may use another shortcut location.
    }
}

function reportCleanup(summary) {
    if (quitting || !Notification.isSupported()) return;
    try {
        new Notification({...formatCleanupNotification(summary), silent: true}).show();
    } catch (error) {
        console.error('Cleanup notification:', error.message);
    }
}

let scanProgress = null;
const loadSchedule = () => readSchedule(scheduleFile(), app.isPackaged);
const loginEnabled = () => windows && app.getLoginItemSettings({args: loginArgs}).openAtLogin;

async function initializeMaintenance() {
    if (!windows) return;
    busy = true;
    try {
        const settings = await loadSchedule();
        if (app.isPackaged && settings.enabled && !settings.startupConfigured) {
            app.setLoginItemSettings({openAtLogin: true, args: loginArgs});
            await saveSchedule(scheduleFile(), {...settings, startupConfigured: true});
        }
    } catch (error) {
        console.error('Maintenance startup:', error.message);
    } finally {
        busy = false;
    }
    await dailyCleanup();
}

async function loadAppIcons(apps) {
    const rows = [];
    for (let offset = 0; offset < apps.length; offset += 12) {
        const batch = await Promise.all(apps.slice(offset, offset + 12).map(async ({iconPath, ...entry}) => {
            let icon = null;
            if (iconPath) {
                try {
                    const resolved = await fs.realpath(iconPath);
                    if (registeredIconPath(resolved) && (await fs.stat(resolved)).isFile()) {
                        const image = await app.getFileIcon(resolved, {size: 'normal'});
                        if (!image.isEmpty()) icon = image.toDataURL();
                    }
                } catch {
                    // Invalid or missing registered icon. The renderer displays its fallback.
                }
            }
            return {...entry, icon};
        }));
        rows.push(...batch);
    }
    return rows;
}

async function dailyCleanup() {
    if (!windows || busy || quitting) return;
    busy = true;
    controller = new AbortController();
    try {
        const settings = await loadSchedule();
        if (!isDue(settings)) return;
        const time = Date.now();
        await saveSchedule(scheduleFile(), {...settings, lastRun: time, summary: {started: true}});
        let summary;
        try {
            summary = await sweepTemporaryFiles(path.join(os.homedir(), 'AppData', 'Local', 'Temp'), file => fs.unlink(file), {
                exclude: [app.getPath('userData')],
                signal: controller.signal
            });
        } catch (error) {
            summary = {error: error.message};
        }
        reportCleanup(summary);
        await saveSchedule(scheduleFile(), {...settings, lastRun: time, summary});
        await audit('daily-cleanup', summary);
    } catch (error) {
        console.error('Daily cleanup:', error.message);
    } finally {
        controller = null;
        busy = false;
    }
}

function requireWindows() {
    if (!windows) throw Error('This maintenance action requires Windows.');
}

function registerMaintenance() {
    handle('schedule', async () => windows ? await loadSchedule() : {enabled: false, lastRun: 0, summary: null});
    handle('setSchedule', async enabled => {
        requireWindows();
        if (busy) throw Error('Wait for the current storage operation to finish.');
        busy = true;
        try {
            const old = await loadSchedule();
            if (enabled === true && !old.enabled) {
                const consent = await dialog.showMessageBox(win, {
                    type: 'question', buttons: ['Cancel', 'Enable daily cleanup'],
                    defaultId: 0, cancelId: 0,
                    message: 'Enable daily temporary-file cleanup?',
                    detail: 'Every 24 hours while Storage Guardian runs, it will attempt to permanently delete up to 100 eligible top-level files older than seven days in your Windows Temp folder. These files cannot be recovered from the Recycle Bin. Launch at login can keep daily cleanup active after restarts.'
                });
                if (consent.response !== 1) return old;
            }
            const settings = {...old, enabled: enabled === true};
            if (settings.enabled && app.isPackaged && !settings.startupConfigured) {
                app.setLoginItemSettings({openAtLogin: true, args: loginArgs});
                settings.startupConfigured = true;
            }
            await saveSchedule(scheduleFile(), settings);
            if (settings.enabled) setImmediate(dailyCleanup);
            return settings;
        } finally {
            busy = false;
        }
    });
    handle('installedApps', async () => {
        requireWindows();
        return loadAppIcons(await listInstalledApps());
    });
    handle('appSettings', async () => {
        requireWindows();
        await shell.openExternal('ms-settings:appsfeatures');
    });
    let uninstalling = false;
    handle('uninstallApp', async id => {
        requireWindows();
        if (uninstalling) throw Error('An uninstall is already in progress.');
        uninstalling = true;
        try {
            const installed = await listInstalledApps();
            const entry = installed.find(item => item.id === id && item.productCode);
            if (!entry) throw Error('This app is no longer registered with Windows Installer.');
            const result = await dialog.showMessageBox(win, {
                type: 'warning', buttons: ['Cancel', 'Start uninstall'],
                defaultId: 0, cancelId: 0,
                message: `Uninstall ${entry.name}?`,
                detail: 'Windows Installer will open and may request administrator approval.'
            });
            if (result.response !== 1) return {code: 1602};
            return {code: await uninstallMsi(entry.productCode)};
        } finally {
            uninstalling = false;
        }
    });
}
let win,tray,brain,timer,quitting=false,last=null,plan=[],busy=false,monitor=true,controller;const temp=os.tmpdir();const systemRoot=process.env.SystemDrive?process.env.SystemDrive+'\\':path.parse(os.homedir()).root;const audit=async(event,data)=>fs.appendFile(path.join(app.getPath('userData'),'audit.jsonl'),JSON.stringify({time:new Date().toISOString(),event,data})+'\n');
function show(){win.show();win.focus();}function trayMenu(){tray.setContextMenu(Menu.buildFromTemplate([{label:'Open Storage Guardian',click:show},{label:'Monitor storage',type:'checkbox',checked:monitor,click:i=>monitor=i.checked},{label:'Quit Storage Guardian',click:()=>app.quit()}]));}
async function capacity(){const s=await fs.statfs(systemRoot);return {total:s.blocks*s.bsize,free:s.bavail*s.bsize};}let lastAlert=0;async function watch(){if(!monitor||busy||powerMonitor.getSystemIdleTime()<60)return;try{const c=await capacity();await audit('capacity',c);if(c.free/c.total<.1&&Date.now()-lastAlert>86400000){lastAlert=Date.now();new Notification({title:'Storage Guardian • Storage warning',body:'System drive has less than 10% free space. Open Storage Guardian to review.'}).show();}}catch{}}
function handle(name,fn){ipcMain.handle(name,async(e,...args)=>{if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('Untrusted sender');return fn(...args);});}
if(!app.requestSingleInstanceLock()){app.quit();}else{app.on('second-instance',(_event,args)=>{if(win&&!args.includes('--background'))show();});app.whenReady().then(()=>{configureNotificationShortcut();const cloudSettings=createCloudSettings(path.join(app.getPath('userData'),'cloud-settings.json'),{
    isEncryptionAvailable:()=>windows&&safeStorage.isEncryptionAvailable(),
    encryptString:value=>safeStorage.encryptString(value),
    decryptString:value=>safeStorage.decryptString(value)
});
brain=new Brain(app.isPackaged?process.resourcesPath:__dirname);
handle('cloudStatus',provider=>cloudSettings.status(provider));
handle('saveCloudSettings',(provider,model,key)=>cloudSettings.save(provider,model,key));
handle('forgetCloudKey',provider=>cloudSettings.forgetKey(provider));win=new BrowserWindow({width:460,height:640,minWidth:390,minHeight:510,show:false,frame:false,backgroundColor:'#f5f6f7',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});win.loadFile('index.html');win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.on('close',e=>{if(!quitting){e.preventDefault();win.hide();}});tray=new Tray(nativeImage.createFromPath(path.join(__dirname,'icon.png')));tray.setToolTip('Storage Guardian');tray.on('click',show);trayMenu();const hotkey=globalShortcut.register('CommandOrControl+Shift+Space',()=>win.isVisible()?win.hide():show());timer=setInterval(()=>{void watch();void dailyCleanup();},300000);powerMonitor.on('resume',dailyCleanup);registerMaintenance();if(!app.isPackaged&&!process.argv.includes('--background'))show();void initializeMaintenance();
handle('status',async()=>({capacity:await capacity(),hotkey,monitor,startup:loginEnabled(),platform:process.platform}));handle('hide',()=>win.hide());handle('layout',wide=>{win.setSize(wide===true?950:460,660);});handle('startup',async enabled=>{
    requireWindows();
    if (busy) throw Error('Wait for the current storage operation to finish.');
    busy = true;
    try {
        const settings = await loadSchedule();
        app.setLoginItemSettings({openAtLogin:enabled===true,args:loginArgs});
        await saveSchedule(scheduleFile(), {...settings, startupConfigured:true});
        return loginEnabled();
    } finally {busy=false;}
});handle('monitor',enabled=>{monitor=enabled===true;trayMenu();return monitor;});handle('cancel',()=>controller?.abort());
handle('scanProgress',()=>scanProgress);
handle('scan',async(kind)=>{if(busy)throw Error('An operation is running');busy=true;controller=new AbortController();try{let root=kind==='temp'?temp:systemRoot;if(kind==='folder'){const r=await dialog.showOpenDialog(win,{properties:['openDirectory']});if(r.canceled)return null;root=r.filePaths[0];}else if(!['temp','drive'].includes(kind))throw Error('Invalid scan');scanProgress={seen:0,bytes:0,errorCount:0};const result=await scan(root,{signal:controller.signal,throttle:15,exclude:[app.getPath('userData')],onProgress:progress=>{scanProgress=progress;}});await audit('scan',{root,seen:result.seen,truncated:result.truncated,errorCount:result.errorCount});last=result;plan=kind==='temp'?cleanupCandidates(result,temp).sort((a,b)=>b.size-a.size):[];const {files,folders,...summary}=last;const categories=classifyStorage(files,windows?windowsStorageCategories(process.env,os.homedir()):{});return {...summary,categories,largest:files.sort((a,b)=>b.size-a.size).slice(0,80),folders:folders.slice(0,50),candidateCount:plan.length,candidates:plan.slice(0,100).map((f,i)=>({id:i,path:f.path,size:f.size}))};}finally{scanProgress=null;controller=null;busy=false;}});
handle('duplicates',async()=>{if(busy||!last)throw Error('Scan first or wait for current operation');busy=true;try{return await duplicates(last.files);}finally{busy=false;}});
handle('cleanup',async ids=>{if(busy||!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(i=>!Number.isInteger(i)||i<0||i>=Math.min(plan.length,100)))throw Error('Invalid cleanup plan');busy=true;try{const selected=[...new Set(ids)].map(i=>plan[i]);const result=await dialog.showMessageBox(win,{type:'warning',buttons:['Cancel','Move to Recycle Bin'],defaultId:0,cancelId:0,message:`Move ${selected.length} approved temporary files to the Recycle Bin?`,detail:'Files will be rechecked before each operation. System and personal folders are excluded.'});if(result.response!==1)return {cancelled:true};const outcomes=[];for(const f of selected){try{const p=await validateCandidate(f,temp);await shell.trashItem(p);outcomes.push({path:p,status:'recycled',size:f.size});}catch(e){outcomes.push({path:f.path,status:'skipped',error:e.message});}}plan=[];await audit('cleanup',outcomes);return {outcomes};}finally{busy=false;}});
handle('export',async()=>{if(!last)throw Error('Scan first');const report=last;const r=await dialog.showSaveDialog(win,{defaultPath:'storage-guardian-report.json',filters:[{name:'JSON',extensions:['json']}]});if(r.canceled)return false;await fs.writeFile(r.filePath,JSON.stringify(report,null,2));return true;});
handle('chat',async(text,provider)=>{
    if(typeof text!=='string'||!text.trim()||text.length>8000)throw Error('Invalid message');
    if(provider==='local') {
        return brain.chat(text,provider,last?{bytes:last.bytes,seen:last.seen,errors:last.errorCount,truncated:last.truncated}:null);
    }
    const credentials=cloudSettings.credentials(provider);
    const name=provider==='openai'?'OpenAI':'Anthropic';
    const result=await dialog.showMessageBox(win,{
        type:'question', buttons:['Cancel','Send to cloud'], defaultId:0, cancelId:0,
        message:`Send this message to ${name}?`,
        detail:'Scan results stay on this computer.'
    });
    if(result.response!==1)return 'Cloud request cancelled.';
    return brain.chat(text,provider,null,credentials);
});});}
app.on('before-quit',()=>{quitting=true;clearInterval(timer);controller?.abort();brain?.stop();globalShortcut.unregisterAll();});app.on('window-all-closed',()=>{});

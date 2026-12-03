const path = require('node:path');

const categoryIds = ['system', 'review', 'temporary', 'apps', 'other'];
const TOP_FILES = 15;

function windowsPath(value) {
    return typeof value === 'string' && path.win32.isAbsolute(value)
        ? path.win32.normalize(value).replace(/\\+$/, '').toLowerCase()
        : '';
}

function windowsStorageCategories(env, home) {
    const under = (root, ...parts) => root ? path.win32.join(root, ...parts) : '';
    const windows = env.SystemRoot || env.WINDIR;
    const local = env.LOCALAPPDATA || under(home, 'AppData', 'Local');
    const programData = env.ProgramData;
    return {
        system: [windows],
        review: [
            under(programData, 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
            under(local, 'Microsoft', 'Windows', 'WER', 'ReportArchive'),
            under(windows, 'Minidump')
        ],
        reviewFiles: [under(windows, 'MEMORY.DMP')],
        temporary: [
            under(local, 'Temp'), under(windows, 'Temp'),
            under(local, 'Microsoft', 'Windows', 'INetCache'),
            under(local, 'D3DSCache')
        ],
        browserProfiles: [
            under(local, 'Google', 'Chrome', 'User Data'),
            under(local, 'Microsoft', 'Edge', 'User Data'),
            under(local, 'BraveSoftware', 'Brave-Browser', 'User Data')
        ],
        packages: under(local, 'Packages'),
        apps: [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432, under(local, 'Programs')]
    };
}

function classifyStorage(files, locations) {
    const rules = Object.fromEntries(
        ['system', 'review', 'reviewFiles', 'temporary', 'browserProfiles', 'apps'].map(key =>
            [key, (locations[key] ?? []).map(windowsPath).filter(Boolean)])
    );
    const packages = windowsPath(locations.packages);
    const groups = Object.fromEntries(categoryIds.map(id => [id, {bytes: 0, count: 0, largest: []}]));
    const inside = (name, root) => root && name.startsWith(root + '\\');

    function category(name) {
        if (rules.reviewFiles.includes(name) || rules.review.some(root => inside(name, root))) return 'review';
        if (rules.temporary.some(root => inside(name, root))) return 'temporary';
        if (rules.browserProfiles.some(root => inside(name, root) &&
            /^(?:default|profile \d+|guest profile)\\(?:cache|code cache|gpucache)\\/.test(name.slice(root.length + 1)))) {
            return 'temporary';
        }
        if (inside(name, packages) && /^[^\\]+\\(?:localcache|tempstate)\\/.test(name.slice(packages.length + 1))) {
            return 'temporary';
        }
        if (rules.system.some(root => inside(name, root))) return 'system';
        if (rules.apps.some(root => inside(name, root))) return 'apps';
        return 'other';
    }

    for (const file of files) {
        if (file.shared) continue;
        const group = groups[category(windowsPath(file.path))];
        group.bytes += file.size;
        group.count++;
        if (group.largest.length < TOP_FILES || file.size > group.largest.at(-1).size) {
            group.largest.push({path: file.path, size: file.size});
            group.largest.sort((a, b) => b.size - a.size);
            if (group.largest.length > TOP_FILES) group.largest.pop();
        }
    }
    return groups;
}

module.exports = {classifyStorage, windowsStorageCategories};

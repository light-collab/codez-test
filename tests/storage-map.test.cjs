const {test} = require('node:test');
const assert = require('node:assert/strict');
const {classifyStorage, windowsStorageCategories} = require('../storage-map.cjs');

test('sphere categorizes Windows paths and ranks largest distinct files', () => {
    const locations = windowsStorageCategories({
        SystemRoot: 'C:\\Windows', ProgramData: 'C:\\ProgramData',
        ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\Example\\AppData\\Local'
    }, 'C:\\Users\\Example');
    const sample = [
        ['C:\\WINDOWS\\System32\\kernel.dll', 100],
        ['C:\\Windows\\Minidump\\example.dmp', 90],
        ['C:\\Windows\\MEMORY.DMP', 80],
        ['C:\\Windows\\Temp\\example.tmp', 10],
        ['C:\\Program Files\\Example\\app.exe', 60],
        ['C:\\Program Files Extra\\not-an-app.txt', 30],
        ['C:\\Users\\Example\\AppData\\Local\\Google\\Chrome\\User Data\\Profile 1\\Cache\\entry', 50],
        ['C:\\Users\\Example\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Bookmarks', 40],
        ['C:\\Users\\Example\\Documents\\my-cache.txt', 20]
    ].map(([path, size]) => ({path, size}));
    const groups = classifyStorage([...sample, {...sample[0], shared: true}], locations);
    assert.equal(groups.system.bytes, 100);
    assert.deepEqual(groups.review.largest.map(item => item.size), [90, 80]);
    assert.deepEqual(groups.temporary.largest.map(item => item.size), [50, 10]);
    assert.equal(groups.apps.bytes, 60);
    assert.equal(groups.other.bytes, 90);
    assert.equal(Object.values(groups).reduce((sum, group) => sum + group.bytes, 0), 480);
});

test('category totals include every file even when the ranked list is capped', () => {
    const sample = Array.from({length: 40}, (_, index) => ({
        path: `C:\\Unknown\\${index}.txt`, size: index + 1
    }));
    const {other} = classifyStorage(sample, {});
    assert.equal(other.count, 40);
    assert.equal(other.bytes, 820);
    assert.equal(other.largest.length, 15);
    assert.equal(other.largest[0].size, 40);
    assert.equal(other.largest.at(-1).size, 26);
});

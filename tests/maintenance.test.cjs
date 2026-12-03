const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {readSchedule, saveSchedule, isDue, sweepTemporaryFiles} = require('../maintenance.cjs');

const DAY = 86_400_000;

test('schedule defaults off, persists settings and waits at least 24 hours', async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-guardian-schedule-'));
    t.after(() => fs.rm(dir, {recursive: true, force: true}));
    const file = path.join(dir, 'maintenance.json');
    assert.equal(isDue(await readSchedule(file)), false);
    const state = {enabled: true, lastRun: DAY, summary: {removed: 3}};
    await saveSchedule(file, state);
    const loaded = await readSchedule(file);
    assert.deepEqual(loaded, state);
    assert.equal(isDue(loaded, 2 * DAY - 1), false);
    assert.equal(isDue(loaded, 2 * DAY), true);
});

test('daily cleanup deletes at most 100 old top-level files and reports failures', {
    skip: process.platform === 'win32' && 'Fixture is outside the Windows automatic cleanup allowlist'
}, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storage-guardian-sweep-'));
    t.after(() => fs.rm(dir, {recursive: true, force: true}));
    const old = new Date(Date.now() - 8 * DAY);
    await fs.mkdir(path.join(dir, 'nested'));
    await fs.writeFile(path.join(dir, 'fresh'), 'fresh');
    await fs.writeFile(path.join(dir, 'nested', 'old'), 'old nested');
    await fs.utimes(path.join(dir, 'nested', 'old'), old, old);
    for (let i = 0; i < 102; i++) {
        const file = path.join(dir, `old-${i}`);
        await fs.writeFile(file, Buffer.alloc(i + 1));
        await fs.utimes(file, old, old);
    }
    const attempted = [];
    const result = await sweepTemporaryFiles(dir, async file => {
        attempted.push(path.basename(file));
        if (attempted.length === 1) throw Error('File in use');
        await fs.unlink(file);
    });
    assert.equal(attempted.length, 100);
    assert.equal(attempted[0], 'old-101');
    assert.ok(attempted.every(name => /^old-\d+$/.test(name)));
    assert.equal(result.removed, 99);
    assert.equal(result.skipped, 1);
    assert.equal(result.unprocessed, 2);
    assert.equal((await fs.readdir(dir)).length, 5);
    await fs.access(path.join(dir, 'fresh'));
    await fs.access(path.join(dir, 'nested', 'old'));
    await assert.rejects(sweepTemporaryFiles(os.homedir(), async () => assert.fail('Home must be protected')));
});

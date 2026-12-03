const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createCloudSettings} = require('../cloud-settings.cjs');
const {Brain} = require('../ai.cjs');

test('saved cloud keys remain private, override environment, and can be removed', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'storage-guardian-cloud-'));
    t.after(() => fs.rmSync(root, {recursive: true, force: true}));
    const file = path.join(root, 'settings.json');
    const encryption = {
        isEncryptionAvailable: () => true,
        encryptString: value => Buffer.from(value.split('').reverse().join('')),
        decryptString: value => value.toString().split('').reverse().join('')
    };
    const env = {OPENAI_API_KEY: 'fixture-env', STORAGE_GUARDIAN_OPENAI_MODEL: 'fixture-model'};
    const settings = createCloudSettings(file, encryption, env);
    assert.equal(settings.status('openai').keySource, 'environment');
    assert.equal(settings.save('openai', 'new-model', 'fixture-saved').keySource, 'saved');
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /fixture-saved/);
    settings.save('openai', 'other-model', '');
    const restored = createCloudSettings(file, encryption, env);
    assert.deepEqual(restored.credentials('openai'), {key: 'fixture-saved', model: 'other-model'});
    assert.deepEqual(restored.status('openai'), {model:'other-model', keySource:'saved', canSaveKey:true});
    assert.equal(restored.status('anthropic').keySource, 'none');
    assert.equal(restored.forgetKey('openai').keySource, 'environment');
    assert.deepEqual(restored.credentials('openai'), {key: 'fixture-env', model:'other-model'});
    assert.throws(() => restored.save('unknown', 'valid-model', 'fixture-key'), /OpenAI or Anthropic/);
    const unavailable = createCloudSettings(file, {...encryption, isEncryptionAvailable: () => false}, env);
    assert.throws(() => unavailable.save('anthropic', 'valid-model', 'fixture-key'), /encryption is unavailable/);
    assert.equal(unavailable.status('anthropic').keySource, 'none');
});

test('chat sends the configured key and model only to the selected provider', async t => {
    const brain = new Brain('.');
    const credentials = {key: 'fixture-key', model: 'fixture-model'};
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        requests.push({url, options});
        const response = url.includes('anthropic.com') ?
            {content:[{type:'text', text:'Claude reply'}]} :
            {choices:[{message:{content:'OpenAI reply'}}]};
        return Response.json(response);
    });
    assert.equal(await brain.chat('Hello','openai',null,credentials), 'OpenAI reply');
    assert.equal(await brain.chat('Hello','anthropic',null,credentials), 'Claude reply');
    assert.deepEqual(requests.map(request => request.url), [
        'https://api.openai.com/v1/chat/completions','https://api.anthropic.com/v1/messages'
    ]);
    assert.equal(requests[0].options.headers.Authorization, 'Bearer fixture-key');
    assert.equal(requests[1].options.headers['x-api-key'], 'fixture-key');
    for (const {options} of requests) {
        assert.equal(options.redirect, 'error');
        assert.equal(JSON.parse(options.body).model, 'fixture-model');
        assert.doesNotMatch(options.body, /fixture-key/);
    }
});

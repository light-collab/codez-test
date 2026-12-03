const fs = require('node:fs');
const path = require('node:path');

const providers = new Map([
    ['openai', {name: 'OpenAI', keyVar: 'OPENAI_API_KEY', modelVar: 'STORAGE_GUARDIAN_OPENAI_MODEL'}],
    ['anthropic', {name: 'Anthropic', keyVar: 'ANTHROPIC_API_KEY', modelVar: 'STORAGE_GUARDIAN_ANTHROPIC_MODEL'}]
]);

function createCloudSettings(file, encryption, env = process.env) {
    function read() {
        try {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        } catch (error) {
            if (error.code === 'ENOENT') return {};
            throw Error('Could not read AI settings.');
        }
    }

    function write(settings) {
        fs.mkdirSync(path.dirname(file), {recursive: true});
        const draft = file + '.tmp';
        try {
            fs.writeFileSync(draft, JSON.stringify(settings), {encoding: 'utf8', mode: 0o600});
            fs.renameSync(draft, file);
        } catch {
            fs.rmSync(draft, {force: true});
            throw Error('Could not save AI settings.');
        }
    }

    function details(provider) {
        const config = providers.get(provider);
        if (!config) throw Error('Select OpenAI or Anthropic.');
        const settings = read();
        const saved = settings[provider] ?? {};
        return {config, settings, saved, model: saved.model || env[config.modelVar] || ''};
    }

    function status(provider) {
        const {config, saved, model} = details(provider);
        return {
            model,
            keySource: saved.encryptedKey ? 'saved' : env[config.keyVar] ? 'environment' : 'none',
            canSaveKey: encryption.isEncryptionAvailable()
        };
    }

    function save(provider, model, key) {
        if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,199}$/.test(model.trim())) {
            throw Error('Enter a valid model ID.');
        }
        if (typeof key !== 'string' || key.length > 4096 || /[^\x21-\x7e]/.test(key.trim())) {
            throw Error('Enter an API key without spaces or line breaks.');
        }
        const {settings, saved} = details(provider);
        const updated = {...saved, model: model.trim()};
        if (key.trim()) {
            if (!encryption.isEncryptionAvailable()) throw Error('Windows key encryption is unavailable.');
            updated.encryptedKey = encryption.encryptString(key.trim()).toString('base64');
        }
        write({...settings, [provider]: updated});
        return status(provider);
    }

    function forgetKey(provider) {
        const {settings, saved} = details(provider);
        if (saved.encryptedKey) write({...settings, [provider]: {model: saved.model}});
        return status(provider);
    }

    function credentials(provider) {
        const {config, saved, model} = details(provider);
        let key = env[config.keyVar];
        if (saved.encryptedKey) {
            try {
                key = encryption.decryptString(Buffer.from(saved.encryptedKey, 'base64'));
            } catch {
                throw Error('Could not read the saved API key. Replace it in AI settings.');
            }
        }
        if (!key || !model) throw Error(`Enter your ${config.name} API key and model ID in AI settings.`);
        return {key, model};
    }

    return {status, save, forgetKey, credentials};
}

module.exports = {createCloudSettings};

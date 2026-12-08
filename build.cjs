const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { minify } = require('terser');
const release = require('./release.json');
const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

function prepareFutto(loader = read(release.futto.source), adapter = read('src/futto-adapter.js')) {
    const inject = (source, name, body) => {
        const token = '// @build:' + name;
        if (source.split(token).length !== 2) throw new Error('Expected exactly one FUTTO build marker: ' + name);
        return source.replace(token, () => body);
    };
    const module = name => read('src/' + name + '.js').replace(/^if \(typeof module[^\n]+\n?/gm, '');
    const tools = ['sbc-solver', 'sbc-complex', 'sbc-procurement', 'sbc-market-adapter', 'sbc-integration',
        'sbc-group-integration', 'high-value-integration'];
    const withShared = inject(loader, 'shared', module('high-value-core'));
    const withSync = inject(withShared, 'futbin', module('high-value-futbin'));
    return inject(withSync, 'adapter', inject(adapter, 'tools', tools.map(module).join('\n')));
}

async function build() {
    const source = prepareFutto();
    const end = source.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length;
    const compact = await minify(source.slice(end), { compress: { passes: 2 }, mangle: false,
        format: { comments: false, max_line_len: 500 } });
    if (!compact.code) throw new Error('Empty FUTTO build');
    const output = source.slice(0, end) + '\n' + compact.code + '\n// FUTTO_INSTALL_COMPLETE_' + release.futto.version.replace(/\./g, '_') + '\n';
    const installers = { futto: Buffer.from(output) };
    for (const name of ['fodder', 'oao']) {
        const config = release[name];
        let data = fs.readFileSync(path.join(root, config.source));
        if (name === 'fodder') {
            let code = data.toString('utf8');
            const base = config.baseVersion.replace(/\./g, '\\.');
            const versions = new RegExp('(@version[ \\t]+|VERSION = \x27)' + base, 'g');
            if ((code.match(versions) || []).length !== 3) throw new Error('Fodder version anchors changed');
            code = code.replace(versions, (_, prefix) => prefix + config.version);
            data = Buffer.from(code);
        } else if (sha256(data) !== config.sha256) throw new Error('OAO checksum changed');
        installers[name] = data;
    }
    for (const [name, data] of Object.entries(installers)) {
        const actual = data.toString('utf8').match(/^\/\/ @version[ \t]+([^\r\n]+)/m)?.[1];
        if (actual !== release[name].version) throw new Error(name + ' metadata version does not match release.json');
    }
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    for (const [name, data] of Object.entries(installers)) {
        const config = release[name];
        fs.writeFileSync(path.join(root, config.file), data);
        console.log(config.file + ' · ' + config.version + ' · ' + data.length + ' bytes');
    }
    fs.rmSync(path.join(root, 'dist/FSU-smart-sbc.user.js'), { force: true });
}
module.exports = { build, prepareFutto, sha256 };
if (require.main === module) build().catch(error => { console.error(error); process.exitCode = 1; });

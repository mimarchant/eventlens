"""Check the exact WXT ZIP and the unpacked copy used by the Chromium test."""
import json
import struct
from pathlib import Path
from zipfile import ZipFile

version = json.loads(Path('package.json').read_text())['version']
root = Path('.output/chrome-mv3')
hosts = {
    'api.amplitude.com', 'api2.amplitude.com', 'api.eu.amplitude.com',
    'www.google-analytics.com', 'region1.google-analytics.com', 'analytics.google.com',
}

with ZipFile(f'.output/eventlens-{version}-chrome.zip') as package:
    entries = [item.filename for item in package.infolist() if not item.is_dir()]
    files = [file.relative_to(root).as_posix() for file in root.rglob('*') if file.is_file()]
    assert sorted(entries) == sorted(files), 'Unexpected files in the ZIP'
    for name in entries:
        assert package.read(name) == (root / name).read_bytes(), name
        assert not name.endswith(('.map', '.ts', '.env', '.pem', '.zip')), name

    manifest = json.loads(package.read('manifest.json'))
    assert manifest['manifest_version'] == 3 and manifest['version'] == version
    assert set(manifest['permissions']) == {'storage', 'sidePanel', 'activeTab', 'webRequest', 'scripting'}
    assert set(manifest['host_permissions']) == {f'https://{host}/*' for host in hosts}
    assert not set(manifest).intersection({'content_scripts', 'optional_permissions', 'optional_host_permissions'})
    assert "connect-src 'none'" in manifest['content_security_policy']['extension_pages']
    assert manifest['background']['service_worker'] in entries
    assert manifest['side_panel']['default_path'] in entries
    for size, icon in manifest['icons'].items():
        assert struct.unpack('>II', package.read(icon)[16:24]) == (int(size), int(size))
    assert manifest['default_locale'] == 'en'
    for lang in ('en', 'es'):
        messages = json.loads(package.read(f'_locales/{lang}/messages.json'))
        for token in (manifest['name'], manifest['description'], manifest['action']['default_title']):
            assert token.startswith('__MSG_') and token.endswith('__')
            assert messages[token[6:-2]]['message'].strip()
        assert len(messages['description']['message']) <= 132
    print(f'Validated EventLens {version} ZIP, permissions, icons and both locales')

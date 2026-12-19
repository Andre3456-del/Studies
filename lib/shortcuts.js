// Keyboard shortcuts for laptops (see lib/shortcuts_client.js). Injected on every page with the rest of the shared script.
exports.js = '<script>' + require('fs').readFileSync(require('path').join(__dirname, 'shortcuts_client.js'), 'utf8') + '</script>';

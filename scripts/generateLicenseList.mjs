import fs from 'node:fs'
const packages = JSON.parse(fs.readFileSync('package-lock.json', 'utf8')).packages
const rows = [],
  licenses = new Map()
for (const [path, p] of Object.entries(packages)) {
  if (!path.includes('node_modules/') || p.link) continue
  const name = p.name || path.split('node_modules/').at(-1)
  rows.push([name, p.version, p.license || 'See package', p.dev ? 'Tool' : 'Runtime'].join(' | '))
  if (!fs.existsSync(path)) continue
  for (const file of fs
    .readdirSync(path)
    .filter((f) => /^(license|licence|notice|ofl)(\.md|\.txt)?$/i.test(f))) {
    if (!fs.statSync(path + '/' + file).isFile()) continue
    const body = fs.readFileSync(path + '/' + file, 'utf8')
    if (!licenses.has(body)) licenses.set(body, new Set())
    licenses.get(body).add(name + '@' + p.version)
  }
}
fs.writeFileSync(
  'docs/licenses.md',
  '# Third-party package inventory\n\nFrom package-lock.json, including optional and platform-specific entries. See [available package license texts](third-party-notices.txt) for the installed platform and keep the original distributions with their notices.\n\nPackage | Version | License | Use\n---|---|---|---\n' +
    rows.sort().join('\n') +
    '\n',
)
fs.writeFileSync(
  'docs/third-party-notices.txt',
  [...licenses.entries()]
    .map(([text, names]) => [...names].join(', ') + '\n\n' + text)
    .join('\n\n-------------------------------\n\n'),
)

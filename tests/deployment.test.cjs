const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
test('all HTML script and stylesheet dependencies are local relative static files',()=>{
  for(const file of fs.readdirSync('.').filter(f=>f.endsWith('.html'))) {
    const html=fs.readFileSync(file,'utf8');
    const dependencies=[...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"|<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+)"/g)];
    for(const match of dependencies) {
      const src=match[1]||match[2];
      assert.ok(!/^(?:https?:|\/)/.test(src),`${file}: ${src} must use the Pages subpath`);
      assert.ok(fs.existsSync(path.resolve(src.split('?')[0])),`${file}: ${src}`);
    }
  }
});

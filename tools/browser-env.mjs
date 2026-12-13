import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox } from 'playwright-core';
import bundledChromium from '@sparticuz/chromium';
import {brotliDecompressSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
export async function environment() {
  const root = process.cwd();
  const engineName=process.env.BROWSER_ENGINE || 'chromium';
  if(!['chromium','firefox'].includes(engineName))throw new Error('BROWSER_ENGINE must be chromium or firefox');
  const customPath=process.env.BROWSER_PATH || process.env.CHROMIUM_PATH;
  const software=process.env.GPU_MODE ? process.env.GPU_MODE==='software' : !customPath;
  if(engineName==='firefox' && !customPath)throw new Error('Firefox requires a Playwright-compatible BROWSER_PATH; no Firefox binary is installed by this repository.');
  // Minimal Linux sandboxes may lack NSS/NSPR. Use the libraries already shipped
  // in the pinned dev-only Chromium package; no OS downloads or tracked binaries.
  let libraryPath=process.env.LD_LIBRARY_PATH || '';
  if(process.platform==='linux' && !customPath && engineName==='chromium') {
    const dir=path.join(root,'.cache/chromium-libs');await fs.mkdir(dir,{recursive:true});
    for(const name of ['al2','al2023']) {
      const archive=path.join(dir,`${name}.tar`);
      await fs.writeFile(archive,brotliDecompressSync(await fs.readFile(`node_modules/@sparticuz/chromium/bin/${name}.tar.br`)));
      execFileSync('tar',['xf',archive,'-C',dir,...(name==='al2023'?['lib/libnspr4.so','lib/libplc4.so','lib/libplds4.so']:[])]);
    }
    libraryPath=`${dir}/lib:${libraryPath}`;
  }
  const server = http.createServer(async (req, res) => {
    try {
      let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (!pathname.startsWith('/Bloxd_Map_Editor/')) { res.writeHead(404).end(); return; }
      pathname = pathname.slice('/Bloxd_Map_Editor/'.length) || 'index.html';
      const file = path.resolve(root, pathname);
      if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
      const data = await fs.readFile(file);
      const types = {'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.wasm':'application/wasm'};
      res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-cache'}); res.end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '0.0.0.0', resolve));
  let browser;
  try {
    const args=engineName==='chromium' ? (!customPath ? bundledChromium.args.filter(a => !['--single-process','--disable-web-security','--allow-running-insecure-content'].includes(a)) : ['--no-sandbox']) : [];
    if(engineName==='chromium' && software)args.push('--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader');
    if(engineName==='chromium' && !software)for(let i=args.length-1;i>=0;i--)if(/swiftshader|--use-gl=|--use-angle=/.test(args[i]))args.splice(i,1);
    browser=await (engineName==='firefox'?firefox:chromium).launch({executablePath:customPath || await bundledChromium.executablePath(),args,env:{...process.env,LD_LIBRARY_PATH:libraryPath},headless:process.env.HEADLESS!=='0'});
  } catch(error) {await new Promise(r=>server.close(r));throw error;}

  return {browser, conditions:{engine:engineName,requestedGPU:software?'software':'native',customExecutable:!!customPath,headless:process.env.HEADLESS!=='0'}, base:`http://127.0.0.1:${server.address().port}/Bloxd_Map_Editor/`, close:async () => {await browser.close(); await new Promise(r => server.close(r));}};
}

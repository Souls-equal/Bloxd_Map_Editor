import fs from 'node:fs/promises';
import {environment} from '../tools/browser-env.mjs';
const mode=process.argv[2]||'legacy';
const env=await environment();
try {
  const results=[];
  for(const size of [0,1,2,...(mode==='greedy'?[3]:[])]) {
    const page=await env.browser.newPage({viewport:{width:1000,height:800}});
    page.setDefaultTimeout(120000);
    await page.goto(env.base+'benchmarks/index.html');
    const result=await page.evaluate(async ({size,mode})=>await runBenchmark(size,'solid',mode),{size,mode});
    results.push(result); console.log(result);await page.close();
  }
  await fs.writeFile(`benchmarks/results/${mode}-browser.json`,JSON.stringify({date:new Date().toISOString(),browser:env.browser.version(),viewport:[800,600],frames:90,warmupFrames:15,results},null,2)+'\n');
} finally {await env.close();}

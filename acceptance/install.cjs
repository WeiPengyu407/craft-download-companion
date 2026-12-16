// Drive only our packaged Electron app in a disposable hosted Windows runner.
const fs = require('node:fs'), path = require('node:path'), net = require('node:net');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
assert.equal(process.platform,'win32');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const tmp = path.join(process.env.RUNNER_TEMP,'cdc-smoke');
const home = path.join(tmp,'CraftDownload');
const root = path.join(home,'中文测试','.minecraft');
const name = process.argv[2]==='second' ? 'CDC-preview2-B' : 'CDC-preview2-A';
async function wait(check, what, seconds=50) {
  const end = Date.now()+seconds*1000;
  do {const value = await check(); if(value) return value; await delay(400);} while (Date.now()<end);
  throw Error('Timeout waiting for '+what);
}
async function run() {
  const server = net.createServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port = server.address().port;
  await new Promise(resolve=>server.close(resolve));
  const child = spawn(path.join(home,'CraftDownload.exe'),['--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port,'--disable-gpu'],{cwd:home,env:{...process.env,CRAFT_DATA_DIR:path.join(tmp,'data')},stdio:'inherit'});
  let socket, evaluate;
  try {
    const page = await wait(async()=>{
      if(child.exitCode!==null)throw Error('App exited '+child.exitCode);
      const pages = await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json()).catch(()=>[]);
      return pages.find(p=>p.type==='page' && p.url.startsWith('file:') && p.url.includes('/ui/index.html'));
    },'released UI');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    let seq=0;
    evaluate = expression => new Promise((resolve,reject)=>{
      const id=++seq;
      const timeout=setTimeout(()=>reject(Error('No UI response')),25000);
      socket.onmessage = e=>{
        const msg=JSON.parse(e.data); if (msg.id!==id)return;
        clearTimeout(timeout);
        if(msg.error||msg.result.exceptionDetails)return reject(Error(JSON.stringify(msg.error||msg.result.exceptionDetails).slice(0,600)));
        resolve(msg.result.result.value);
      };
      socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));
    });
    await wait(()=>evaluate('!!window.craft && !!document.getElementById("search")'),'preload');
    await wait(()=>evaluate('!!document.querySelector("[data-version]")'),'manifest',90);
    await evaluate('document.getElementById("search").value="1.20.1";document.getElementById("search").dispatchEvent(new Event("input"));document.querySelector(\'[data-version="1.20.1"]\').click()');
    await evaluate('document.getElementById("version-name").value='+JSON.stringify(name)+';document.getElementById("version-name").dispatchEvent(new Event("input"));document.getElementById("install").click()');
    const choose = 'Array.from(document.querySelectorAll(".candidate")).find(c=>c.querySelector("strong").textContent.toLowerCase()==='+JSON.stringify(root.toLowerCase())+')';
    await wait(()=>evaluate('!!'+choose),'isolated game folder');
    console.log('Directory discovery:',await evaluate(choose+'.querySelector("p").textContent'));
    await evaluate(choose+'.querySelector("input").click();document.getElementById("verified").click();document.getElementById("confirm-directory").click()');
    await wait(()=>evaluate('!document.getElementById("directory-dialog").open'),'directory confirmation');
    assert.equal((await evaluate('document.querySelector("#directory-banner p").textContent')).toLowerCase(),root.toLowerCase());
    await evaluate('document.getElementById("install").click()');
    let phase='', last=0;
    await wait(async()=>{
      const s=await evaluate('window.craft.bootstrap().then(b=>b.progress)');
      if(!s)return false;
      if(s.phase!==phase || Date.now()-last>15000){
        console.log(name,s.phase,s.completed,s.total,s.bytes); phase=s.phase;last=Date.now();
      }
      if(s.status==='error'||s.status==='cancelled')throw Error(s.error||s.phase);
      return s.status==='success';
    },'real installation',480);
    console.log('Packaged UI installation complete:',name);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'- Packaged UI installed Minecraft 1.20.1 as '+name+' in the isolated Chinese path.\n');
    await evaluate('window.craft.window("close");true').catch(()=>{});
    await delay(1200);
  } catch(e) {
    if(evaluate && socket?.readyState===1) {
      const diag=await evaluate('Array.from(document.querySelectorAll(".error-text,#toast")).map(x=>x.textContent.slice(0,250))').catch(()=>[]);
      console.log('UI feedback:',diag);
    }
    throw e;
  } finally {
    socket?.close();
    if(child.exitCode===null)child.kill();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});

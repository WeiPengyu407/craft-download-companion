"""Check two unmodified Windows releases in a fresh runner. No credentials or game files exported."""
import hashlib, json, os, platform, re, subprocess, sys, time, zipfile
from pathlib import Path
from urllib.parse import quote

tmp = Path(os.environ['RUNNER_TEMP']) / 'cdc-smoke'
app = tmp / 'CraftDownload'
pcl = app / '中文测试'
root = pcl / '.minecraft'
names = ['CDC-preview2-A', 'CDC-preview2-B']
release = '9f3f01835413f263dd9b27fee15e5c950b741d74'
upstream = '6141c93e6044d78d28e9d59b539cc87975f08dad'

def report(s):
    print(s, flush=True)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf-8') as f:
        print('- ' + s, file=f)

def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)

def get(url, dest):
    subprocess.run(['curl.exe', '-fsSL', '--retry', '3', '--max-time', '200',
                    '--proto', '=https', '--proto-redir', '=https', '-o', str(dest), url], check=True)

def digest(p, alg='sha256'):
    with p.open('rb') as f:
        return hashlib.file_digest(f, alg).hexdigest()

def prepare():
    require(sys.platform=='win32' and os.getenv('GITHUB_ACTIONS')=='true','Fresh Windows CI required')
    tmp.mkdir()
    report(platform.platform() + ', isolated runner, no game account')
    archive = tmp / 'app.zip'
    get('https://github.com/WeiPengyu407/craft-download-companion/releases/download/v0.1.0-preview.2/CraftDownload-0.1.0-win-x64.zip', archive)
    require(digest(archive)=='3bb7d4fe76bbe7338cbad58f5c380cba8139255c027f2c321977f782f3386b8c','App digest')
    with zipfile.ZipFile(archive) as z:
        z.extractall(tmp)
    info=json.loads((app/'BUILD_INFO.json').read_text('utf8'))
    require(info['sourceCommit']==release and info['sourceDirty'] is False and info['target']=='win32-x64','App identity')
    report('Verified released Windows ZIP and build '+release)
    pcl.mkdir()
    ar=tmp/'pcl.zip'
    get('https://raw.githubusercontent.com/Meloong-Git/PCL/'+upstream+'/'+quote('最新正式版.zip'), ar)
    data=ar.read_bytes()
    require(hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()=='bf837cbf79cd75fd961cef27371ea4b43c807493','Official PCL git blob mismatch')
    report('Pinned PCL archive SHA-256 '+digest(ar))
    with zipfile.ZipFile(ar) as z:
        exe=[a for a in z.infolist() if a.filename.lower().endswith('.exe')]
        print('Archive executables:', [e.filename for e in exe])
        require(len(exe)==1,'Expected one launcher')
        (pcl/'PCL2.exe').write_bytes(z.read(exe[0]))
    info=subprocess.check_output(['pwsh','-NoProfile','-Command',"(Get-Item -LiteralPath './PCL2.exe').VersionInfo.FileVersion"],cwd=pcl,text=True).strip()
    report('PCL file version '+info+', executable SHA-256 '+digest(pcl/'PCL2.exe'))
    (root/'versions').mkdir(parents=True)
    require(not (root/'PCL.ini').exists(), 'Profile already exists')
    (tmp/'data').mkdir()

def verify_file(p, ref):
    require(p.is_file() and p.stat().st_size==ref['size'] and digest(p,'sha1')==ref['sha1'],'Mismatch: '+str(p.name))

def verify(second):
    files={}
    for name in names[:2 if second else 1]:
        d=root/'versions'/name
        j=d/(name+'.json')
        jar=d/(name+'.jar')
        v=json.loads(j.read_text('utf8'))
        require(v['id']==name and v['clientVersion']=='1.20.1' and v['mainClass']=='net.minecraft.client.main.Main','Instance identity')
        require('VersionArgumentIndieV2:True' in (d/'PCL/Setup.ini').read_text('utf8'),'Isolation flag')
        verify_file(jar,v['downloads']['client'])
        if name==names[0]:
            files['jar']=digest(jar)
            files['json']=digest(j)
    if second:
        require(files==json.loads((tmp/'first.ok').read_text()),'Original instance was modified')
    idx=root/'assets/indexes'/(v['assetIndex']['id']+'.json')
    verify_file(idx,v['assetIndex'])
    obj=json.loads(idx.read_text('utf8'))['objects']
    unique={o['hash']:o['size'] for o in obj.values()}
    require(len(unique)>0,'Empty asset index')
    for h,size in unique.items():
        verify_file(root/'assets/objects'/h[:2]/h,{'size':size,'sha1':h})
    libraries=0
    for lib in v['libraries']:
        a=lib.get('downloads',{}).get('artifact')
        if not a or not (root/'libraries'/a['path']).is_file(): continue
        verify_file(root/'libraries'/a['path'],a)
        libraries+=1
    require(libraries>0,'No verified libraries')
    report(f"Checked {2 if second else 1} instance(s), isolation, client JAR, index, {len(obj)} asset names, {len(unique)} files, {libraries} library artifacts. SHA-1 OK.")
    if second: report('First instance JAR and JSON unchanged')
    (tmp/('second.ok' if second else 'first.ok')).write_text(json.dumps(files))

def read_text(p):
    try: b=p.read_bytes()
    except OSError: return ''
    for enc in ('utf-8-sig','gb18030','cp1252'):
        try:return b.decode(enc)
        except UnicodeError: pass
    return b.decode('utf8','replace')

def scan(second):
    require((tmp/('second.ok' if second else 'first.ok')).is_file(),'Unverified install')
    expected=names[:2 if second else 1]
    cache=root/'PCL.ini'
    before=read_text(cache)
    require(expected[-1] not in before,'Stale selection data')
    # A normal startup can reuse Version without reopening the instance list.
    # Official --test invokes BtnVersion_Click (PageLaunchLeft.xaml.vb).
    # Do not alter PCL.ini, the selected version, or any first-run prompts.
    args=[str(pcl/'PCL2.exe')]
    if second:
        require('Version:'+names[0] in before, 'Saved selection not present')
        print('Before opening the instance list:', [s for s in before.splitlines() if s.startswith(('CardValue','Version:'))])
        args.append('--test')
    proc=subprocess.Popen(args,cwd=pcl,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        selected=False
        listed=False
        fields={}
        for _ in range(45):
            time.sleep(1)
            ini=read_text(cache)
            fields={k:v for k,sep,v in (l.partition(':') for l in ini.splitlines()) if sep}
            cards=[n for k,v in fields.items() if re.fullmatch(r'CardValue\d+',k) for n in v.split(':')]
            selected=fields.get('Version') in expected
            listed=all(name in cards for name in expected)
            if (listed and selected) or proc.poll() is not None: break
        if second and proc.poll() is None:
            try: proc.wait(timeout=6)
            except subprocess.TimeoutExpired: pass
        time.sleep(2)
        print('PCL exit code (None means still running):',proc.poll())
        print('PCL cache fields:',{k:v[:160] for k,v in fields.items() if re.fullmatch(r'Card(Value|Key|Count)\d*|Version|InstanceCache',k)})
        for name in expected:
            setup=read_text(root/'versions'/name/'PCL/Setup.ini')
            print(name, [l for l in setup.splitlines() if l.startswith(('VersionVanillaName:', 'VersionArgumentIndie','VersionState:', 'VersionOriginal:', 'VersionInfo:'))][:10])
        for log in sorted((pcl/'PCL').glob('Log*.txt'))[:2]:
            lines=read_text(log).splitlines()
            print(log.name,'line count',len(lines))
            for l in [x for x in lines if any(t in x for t in ('CDC-preview2','Minecraft 版本','协议授权','[Error]','[Fatal]','Minecraft 文件夹','版本列表','用户协议','版本选择','InstanceSelect','PageSelect','切换页面'))][-18:]:
                if not re.search(r'token|password|account|oauth|Authorization|https?://',l,re.I):print(l[:240])
        report('PCL enumerated: '+str([n for n in expected if n in cards])+', selected: '+str(fields.get('Version') if selected else None))
        require(listed and selected,'PCL recognition not demonstrated')
        if second:
            report('Both instance names found in PCL-generated card list after opening the version page, previous selection: '+fields.get('Version',''))
        else:
            report('PCL startup: first selection confirmed from a fresh cache')
    finally:
        if proc.poll() is None: proc.terminate()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()

if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='prepare':prepare()
    elif mode in ('check','second'):verify(mode=='second')
    elif mode in ('scan','rescan'):scan(mode=='rescan')
    else:raise ValueError(mode)

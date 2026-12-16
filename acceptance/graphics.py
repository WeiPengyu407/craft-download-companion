"""Exercise the installed LWJGL libraries, not the game or an account."""
import json, os, shutil, subprocess
from pathlib import Path
from windows import tmp, root, names, get, digest, require, report, verify_file

def probe():
    require((tmp/'first.ok').exists(), 'Missing verified installation')
    dest = tmp / 'probe'
    dest.mkdir()
    manifest = json.loads((root/'versions'/names[0]/(names[0]+'.json')).read_text('utf8'))
    cp = [str(dest)]
    for lib in manifest['libraries']:
        key = lib['name'].split(':')
        if key[0]!='org.lwjgl' or key[1] not in ('lwjgl','lwjgl-glfw','lwjgl-opengl'):
            continue
        if len(key)>3 and key[3]!='natives-windows':
            continue
        ref = lib['downloads']['artifact']
        path = root/'libraries'/ref['path']
        verify_file(path,ref)
        # JDK 17's Windows launcher may lose non-ANSI characters on an en-US runner.
        cp.append(str(path.relative_to(root)))
    require(len(cp)==7, 'Expected three LWJGL jar and native pairs')
    print('Verified GLFW probe inputs:', [Path(x).name for x in cp[1:]])
    os.chdir(root)
    jdk = Path(os.environ['JAVA_HOME_17_X64'])
    args = ['-cp',os.pathsep.join(cp)]
    subprocess.run([jdk/'bin/javac.exe',*args,'-d',dest,Path(__file__).resolve().with_name('GraphicsProbe.java')],check=True,timeout=60)
    command = [jdk/'bin/java.exe',*args,'GraphicsProbe']
    code = subprocess.run(command,timeout=50).returncode
    if not code:
        report('Java 17: native OpenGL 3.2 core rendering/readback passed on the installed LWJGL stack')
        return
    require(code==42,'Unexpected graphics probe error '+str(code))
    report('Stock driver could not create the GLFW 3.2 core window. Testing app-local Mesa on a private copy of Java 17.')
    archive = tmp/'mesa.7z'
    get('https://github.com/pal1000/mesa-dist-win/releases/download/26.2.8/mesa3d-26.2.8-release-msvc.7z',archive)
    require(digest(archive)=='e4d6da116961fc5ab94c0b94ec3717a2f1c6fb93571d39f7544a20bb56c13c53','Mesa release digest mismatch')
    out = tmp/'mesa'
    subprocess.run(['7z.exe','x','-y','-o'+str(out),str(archive),'x64/*.dll'],check=True,timeout=60)
    local = root/'runtime/jdk-17'
    shutil.copytree(jdk,local)
    for name in ['opengl32.dll','libgallium_wgl.dll','libglapi.dll']:
        src = out/'x64'/name
        if src.is_file():
            require(not (local/'bin'/name).exists(), 'Refusing DLL overwrite')
            shutil.copy2(src, local/'bin')
            print('Private render library:',name)
    require((local/'bin/opengl32.dll').exists(),'Missing Mesa desktop OpenGL')
    command[0] = local/'bin/java.exe'
    subprocess.run(command,env={**os.environ,'GALLIUM_DRIVER':'llvmpipe'},check=True,timeout=90)
    report('Mesa 26.2.8: Java 17 GLFW 3.2 core rendering and pixel verification passed. No system graphics changes.')
    with open(os.environ['GITHUB_ENV'],'a',encoding='utf8') as f:
        print('GALLIUM_DRIVER=llvmpipe',file=f)
        print('JAVA_HOME='+str(local),file=f)
    with open(os.environ['GITHUB_PATH'],'a',encoding='utf8') as f:
        print(local/'bin',file=f)

if __name__=='__main__':
    probe()

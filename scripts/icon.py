import struct,zlib,binascii
from pathlib import Path

def chunk(t,b): return struct.pack('>I',len(b))+t+b+struct.pack('>I',binascii.crc32(t+b)&0xffffffff)
def inside(x,y,points):
    hit=False
    for (x1,y1),(x2,y2) in zip(points,points[1:]+points[:1]):
        if (y1>y)!=(y2>y) and x<(x2-x1)*(y-y1)/(y2-y1)+x1: hit=not hit
    return hit
polys=[([(128,44),(210,87),(128,132),(46,87)],(240,248,255,255)), ([(46,97),(121,139),(121,218),(46,175)],(185,220,250,255)), ([(135,139),(210,97),(210,175),(135,218)],(118,179,233,255))]
def png(n):
    rows=[]
    for j in range(n):
        row=bytearray([0])
        for i in range(n):
            x,y=(i+.5)*256/n,(j+.5)*256/n
            col=(25,121,202,255)
            if x<4 or y<4 or x>252 or y>252: col=(0,0,0,0)
            for points,c in polys:
                if inside(x,y,points): col=c
            row.extend(col)
        rows.append(bytes(row))
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',n,n,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b'')
sizes=[16,32,48,64,128,256];images=[png(n) for n in sizes];offset=6+16*len(sizes);parts=[]
for n,img in zip(sizes,images):
    parts.append(struct.pack('<BBBBHHII',n%256,n%256,0,0,1,32,len(img),offset));offset+=len(img)
Path('ui/icon.png').write_bytes(images[-1]);Path('ui/icon.ico').write_bytes(struct.pack('<HHH',0,1,len(sizes))+b''.join(parts)+b''.join(images))

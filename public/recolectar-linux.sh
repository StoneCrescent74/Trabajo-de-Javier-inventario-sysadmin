#!/usr/bin/env bash
set -eu
umask 077
python3 - <<'PY'
import json, pathlib, platform, shutil, subprocess
from datetime import datetime

def read(path):
    try:
        return pathlib.Path(path).read_text().strip()
    except OSError:
        return ''

def dmi(field):
    return read('/sys/class/dmi/id/' + field)[:120]

def command(*args):
    if not shutil.which(args[0]):
        return ''
    return subprocess.run(args, capture_output=True, text=True).stdout

cpu = next((line.split(':',1)[1].strip() for line in read('/proc/cpuinfo').splitlines()
            if line.startswith('model name') and ':' in line), platform.machine())
memory = next((int(line.split()[1]) for line in read('/proc/meminfo').splitlines()
               if line.startswith('MemTotal:')), 0)
addresses = command('ip','-4','-o','addr','show','scope','global').splitlines()
disks = [line.split()[1] for line in command('lsblk','-dn','-o','TYPE,SIZE').splitlines()
         if line.split() and line.split()[0]=='disk']
sizes = [int(size) for kind, size in (line.split() for line in command('lsblk','-bdn','-o','TYPE,SIZE').splitlines() if len(line.split()) == 2)
         if kind == 'disk' and size.isdigit() and int(size) > 0]
os_name = next((l.partition('=')[2].strip('"') for l in read('/etc/os-release').splitlines()
                if l.startswith('PRETTY_NAME=')), 'Linux')
data = dict(nombre=platform.node()[:120], tipo='PC', marca=dmi('sys_vendor'),
            modelo=dmi('product_name'), serie=dmi('product_serial'), procesador=cpu[:120],
            ram_gb=round(memory/1048576) or '', sistema_operativo=os_name[:120],
            direccion_ip=addresses[0].split()[3].split('/')[0] if addresses else '',
            almacenamiento=' + '.join(disks)[:120])
if sizes:
    data['almacenamiento_total_gb'] = round(sum(sizes)/1_000_000_000)
filename = datetime.now().strftime('equipo-%Y%m%d-%H%M%S.json')
with open(filename, 'x', encoding='utf8') as out:
    json.dump(data, out, ensure_ascii=False, indent=2)
print(filename)
PY

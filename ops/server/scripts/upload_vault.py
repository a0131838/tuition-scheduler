"""Encrypted, append-only COS mirror for restic. No cloud deletion or overwrite."""
import argparse
import base64
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlparse

OBJECT = re.compile(r'(config|(?:keys|snapshots|index)/[a-f0-9]{64}|data/[a-f0-9]{2}/[a-f0-9]{64})')
HISTORIC = re.compile(r'tuition-scheduler_uploads_(\d{8}_\d{6})\.tar\.gz')


def client():
    import boto3
    from botocore.config import Config
    endpoint = os.environ['S3_ENDPOINT_URL']
    host = os.environ['S3_BUCKET'] + '.' + urlparse(endpoint).hostname
    if not endpoint.startswith('https://cos.ap-hongkong.') or not socket.gethostbyname(host).startswith('169.254.'):
        raise RuntimeError('COS internal endpoint required')
    return boto3.client('s3', endpoint_url=endpoint, config=Config(
        s3={'addressing_style': 'virtual'}, signature_version='s3v4', retries={'max_attempts': 5}))


def catalogue(s3, bucket, prefix):
    return {row['Key'][len(prefix):]: (row['Size'], row['ETag'].strip('"'))
            for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix=prefix)
            for row in page.get('Contents', [])}


def checksum(path):
    with path.open('rb') as f:
        return path.stat().st_size, hashlib.file_digest(f, 'md5').hexdigest()


def inventory(repo):
    files = {}
    for p in repo.rglob('*'):
        name = p.relative_to(repo).as_posix()
        if p.is_symlink():
            raise RuntimeError('Refusing symbolic link')
        if p.is_file() and OBJECT.fullmatch(name):
            files[name] = checksum(p)
    for part in ('config', 'index/', 'data/', 'keys/', 'snapshots/'):
        if not any(name.startswith(part) for name in files):
            raise RuntimeError('Incomplete repository: ' + part)
    return files


def additions(local, remote):
    if not remote.keys() <= local.keys() or any(local[k] != v for k, v in remote.items()):
        raise RuntimeError('Repository conflict, keep both copies for review')
    return sorted(local.keys() - remote.keys(), key=lambda k: (k.startswith('snapshots/'), k))


def mirror(s3, bucket, prefix, repo, files):
    queue = additions(files, catalogue(s3, bucket, prefix))
    for key in queue:
        size, digest = files[key]
        with (repo / key).open('rb') as f:
            s3.put_object(Bucket=bucket, Key=prefix + key, Body=f, ContentLength=size,
                          ContentMD5=base64.b64encode(bytes.fromhex(digest)).decode())
    if catalogue(s3, bucket, prefix) != files:
        raise RuntimeError('COS inventory verification failed')
    print('Verified repository objects', len(files), 'uploaded', len(queue),
          'new bytes', sum(files[k][0] for k in queue), flush=True)


def restore_cloud(s3, bucket, prefix, files, target):
    if shutil.disk_usage(target).free < sum(size for size, _ in files.values()) + 4*1024**3:
        raise RuntimeError('Insufficient scratch space')
    def fetch(name):
        output = target / name
        output.parent.mkdir(parents=True, exist_ok=True)
        body = s3.get_object(Bucket=bucket, Key=prefix+name)['Body']
        try:
            with output.open('xb') as out:
                shutil.copyfileobj(body, out, 1024**2)
        finally:
            body.close()
        if checksum(output) != files[name]:
            raise RuntimeError('Cloud readback mismatch')
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch, files))
    for folder in ('locks', 'keys', 'data', 'index', 'snapshots'):
        (target / folder).mkdir(exist_ok=True)


def restic(vault, repo, *args, cwd=None):
    result = subprocess.run([vault/'bin/restic', '-r', repo, '--no-cache', *args],
                            cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        raise RuntimeError('restic ' + args[0] + ' failed: ' + str(result.returncode))
    return result.stdout


def tiers(names, today):
    """Forecast only. Unknown names and upgrade copies must never be removed."""
    daily, weekly, monthly = [], {}, {}
    for name in sorted(names):
        match = HISTORIC.fullmatch(name)
        if not match:
            continue
        day = dt.datetime.strptime(match[1], '%Y%m%d_%H%M%S').date()
        age = (today-day).days
        if age < 30:
            daily.append(name)
        elif age < 180:
            weekly[day.isocalendar()[:2]] = name
        else:
            monthly[(day.year, day.month)] = name
    return daily, list(weekly.values()), list(monthly.values())


def atomic(path, value):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value))
    tmp.replace(path)


def run(args):
    vault = args.vault.resolve()
    os.environ['RESTIC_PASSWORD_FILE'] = str(vault/'recovery.key')
    os.environ['GOMAXPROCS'] = '2'
    os.umask(0o077)
    mode = 'legacy' if args.history else 'repo'
    repo = vault / mode
    lock = (vault / ('history.lock' if args.history else 'daily.lock')).open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    s3 = client()
    bucket = os.environ['S3_BUCKET']
    base = os.environ['S3_PREFIX'].strip('/') + '/'
    prefix = base + 'uploads-v2/' + mode + '/'
    started = time.time()
    if args.history:
        old = {k: v for k, v in catalogue(s3, bucket, base).items() if HISTORIC.fullmatch(k)}
        snapshots = json.loads(restic(vault, repo, 'snapshots', '--json'))
        tags = {tag for item in snapshots for tag in item.get('tags', [])}
        if not old or not all(HISTORIC.fullmatch(k)[1]+'-'+v[1] in tags for k,v in old.items()):
            raise RuntimeError('Legacy migration incomplete')
        plan = tiers(old, dt.date.today())
        atomic(vault/'preserve.json', dict(zip(('daily','weekly','monthly'), plan)))
        print('Archived originals', len(old), 'proposed retention counts', [len(p) for p in plan])
    else:
        source = args.source.resolve()
        if source.name != 'uploads' or not source.is_dir() or not any(source.iterdir()):
            raise RuntimeError('Invalid uploads source')
        out = restic(vault, repo, 'backup', '--json', '--tag', 'daily', 'uploads', cwd=source.parent)
        summary = json.loads(out.splitlines()[-1])
        if not summary.get('snapshot_id') or not summary.get('total_files_processed'):
            raise RuntimeError('Empty snapshot')
        snapshot = summary['snapshot_id']
        print('Daily snapshot', snapshot[:8], summary['total_files_processed'], 'files', flush=True)
    restic(vault, repo, 'check')
    files = inventory(repo)
    if args.history:
        existing = catalogue(s3, bucket, '')
        growth = sum(v[0] for name,v in files.items() if prefix+name not in existing)
        if sum(v[0] for v in existing.values()) + growth >= int(os.environ.get('COS_ALLOWANCE_GIB','100'))*1024**3:
            raise RuntimeError('Historical export exceeds configured allowance')
    mirror(s3, bucket, prefix, repo, files)
    marker = vault / (mode+'.tested')
    if args.drill or not marker.exists() or started-marker.stat().st_mtime >= 7*86400-3600:
        with tempfile.TemporaryDirectory(dir=vault) as tmp:
            copy = Path(tmp)/'copy'
            copy.mkdir()
            restore_cloud(s3, bucket, prefix, files, copy)
            restic(vault, copy, 'check', '--read-data')
            if args.history:
                snapshots.sort(key=lambda item: item['time'])
                for item in (snapshots[0], snapshots[len(snapshots)//2], snapshots[-1]):
                    expected = next(t[7:] for t in item['tags'] if t.startswith('sha256-'))
                    restic(vault, copy, 'restore', item['id'], '--target', tmp, '--verify')
                    with (Path(tmp)/'uploads.tar').open('rb') as f:
                        if hashlib.file_digest(f,'sha256').hexdigest() != expected:
                            raise RuntimeError('Legacy restore mismatch')
            else:
                restic(vault, copy, 'restore', snapshot, '--target', tmp, '--verify')
                count = sum(p.is_file() and not p.is_symlink() for p in (Path(tmp)/'uploads').rglob('*'))
                if count != summary['total_files_processed']:
                    raise RuntimeError('Restore file count mismatch')
                print('Verified restored files', count)
        marker.touch()
        print('Passed isolated COS restore drill', flush=True)
    if not args.history:
        atomic(args.state/'incremental.json', {'started':started,'snapshot':snapshot,
               'objects':{prefix+k:list(v) for k,v in files.items()}})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--vault', type=Path, required=True)
    parser.add_argument('--state', type=Path)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--history', action='store_true')
    parser.add_argument('--drill', action='store_true')
    args = parser.parse_args()
    if not args.history and not (args.state and args.source):
        parser.error('Require state and source for daily backup')
    run(args)

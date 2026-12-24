"""One-time read-only legacy importer. Run under the vault lock on the COS intranet."""
import boto3, hashlib, os, json, datetime, subprocess, re, shutil, tempfile, socket, time
from pathlib import Path
from urllib.parse import urlparse
from concurrent.futures import ThreadPoolExecutor
from botocore.config import Config

def run():
    import fcntl
    os.umask(0o077)
    v=Path.cwd()
    lock=(v/'history.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX|fcntl.LOCK_NB)
    os.environ['RESTIC_PASSWORD_FILE']=str(v/'recovery.key')
    os.environ['GOMAXPROCS']='2'
    bucket=os.environ['S3_BUCKET']
    endpoint=os.environ['S3_ENDPOINT_URL']
    if not (endpoint.startswith('https://cos.ap-hongkong.') and socket.gethostbyname(bucket+'.'+urlparse(endpoint).hostname).startswith('169.254.')):
        raise RuntimeError('Internal endpoint required')
    cloud=boto3.client('s3',endpoint_url=endpoint,config=Config(s3={'addressing_style':'virtual'},signature_version='s3v4',retries={'max_attempts':5}))
    prefix=os.environ['S3_PREFIX'].strip('/')+'/'
    match=re.compile(re.escape(prefix)+r'tuition-scheduler_uploads_(\d{8}_\d{6})\.tar\.gz')
    inventory=[i for p in cloud.get_paginator('list_objects_v2').paginate(Bucket=bucket,Prefix=prefix) for i in p.get('Contents',[]) if match.fullmatch(i['Key'])]
    inventory.sort(key=lambda i:i['Key'],reverse=True)
    restic=[str(v/'bin/restic'),'-r',str(v/'legacy')]
    completed=set()
    for s in json.loads(subprocess.check_output(restic+['snapshots','--json'])):
        completed.update(s['tags'])
    def fetch(i):
        tmp=tempfile.NamedTemporaryFile(dir=v,delete=False)
        digest=hashlib.md5()
        try:
            with tmp:
                body=cloud.get_object(Bucket=bucket,Key=i['Key'])['Body']
                for b in body.iter_chunks(1024**2):
                    tmp.write(b)
                    digest.update(b)
                body.close()
            if digest.hexdigest()!=i['ETag'].strip('"') or os.stat(tmp.name).st_size!=i['Size']:
                raise RuntimeError('legacy checksum')
            return Path(tmp.name)
        except BaseException:
            os.unlink(tmp.name)
            raise
    work=[]
    for i in inventory:
        tag=match.fullmatch(i['Key'])[1]+'-'+i['ETag'].strip('"')
        if tag not in completed:work.append((tag,i))
    print("inventory",len(inventory),"pending",len(work),flush=True)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future=None
        for j,(tag,i) in enumerate(work):
            if shutil.disk_usage(v).free<10*1024**3: raise RuntimeError('insufficient space')
            path=(future or pool.submit(fetch,i)).result()
            future=pool.submit(fetch,work[j+1][1]) if j+1<len(work) else None
            try:
                # Check gzip integrity and length before publishing the tar stream.
                with tempfile.NamedTemporaryFile(dir=v) as raw:
                    subprocess.run(['gzip','-dc',str(path)],stdout=raw,check=True)
                    raw.seek(0)
                    digest=hashlib.file_digest(raw,'sha256').hexdigest()
                    raw.seek(0)
                    date=datetime.datetime.strptime(tag[:15],'%Y%m%d_%H%M%S')
                    cmd=restic+['backup','--stdin','--stdin-filename','uploads.tar','--time',str(date),'--tag',tag,'--tag','sha256-'+digest,'--json']
                    out=subprocess.check_output(cmd,stdin=raw)
                    result=json.loads(out.splitlines()[-1])
                    if result['total_bytes_processed']!=os.fstat(raw.fileno()).st_size:raise RuntimeError('wrong byte count')
                    print(j+1,len(work),tag[:8],result['snapshot_id'],result['data_added'],int(time.time()),flush=True)
            finally:
                path.unlink()
    print("import complete",flush=True)

if __name__=='__main__':run()

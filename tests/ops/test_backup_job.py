import json
import tarfile
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

SCRIPTS = Path(__file__).parents[2] / "ops/server/scripts"


class BackupJobTests(unittest.TestCase):
    """Exercise the real shell entry points without DB, object storage or notifications."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for name in ("backup_postgres_to_object_storage.sh", "backup_uploads_to_object_storage.sh",
                     "backup_postgres.sh", "backup_job.sh", "verified_backup_retention.py"):
            shutil.copy(SCRIPTS / name, self.root)
        common = self.root / "backup_job.sh"
        common.write_text(common.read_text().replace("/etc/tuition-scheduler/backup.env", '"$ROOT/credentials"'))
        (self.root / "credentials").write_text("S3_BUCKET=test\nS3_PREFIX=backups\n")
        (self.root / "config").write_text('APP_NAME=demo\nBACKUP_DIR="$ROOT/local"\nUPLOADS_DIR="$ROOT/uploads"\nPG_DUMP_BIN="$ROOT/dump"\nDATABASE_URL=postgresql://invalid/test\n')
        (self.root / "uploads").mkdir()
        (self.root / "uploads/sample").write_text("example")
        (self.root / "local").mkdir()
        self.mock("flock", "exit 0")
        self.mock("dump", '[[ "$FAIL" != create ]] || exit 13\nprintf test > "${!#}"')
        self.mock("check-disk-usage.sh", 'echo "$@" > "$ROOT/alert"')
        self.mock("upload_object_storage_s3.sh", '[[ "$FAIL" != upload ]] || exit 14\ncp "$1" "$ROOT/cloud"\nbasename "$1" > "$ROOT/key"')
        self.mock("aws", """#!/usr/bin/env python3
import hashlib, json, os, sys
from pathlib import Path
root=Path(os.environ['ROOT'])
data=(root/'cloud').read_bytes()
info={'Key':'backups/'+(root/'key').read_text().strip(),'Size':len(data),'ETag':hashlib.md5(data).hexdigest()}
if 'head-object' in sys.argv:
    if os.environ['FAIL']=='verify': info['ETag']='wrong'
    print(json.dumps(info))
elif 'list-objects-v2' in sys.argv:
    print(json.dumps({'Contents':[] if os.environ['FAIL']=='history' else [info]}))
else: sys.exit(9)
""")

    def mock(self, name, body):
        f = self.root / name
        f.write_text(body if body.startswith("#!") else "#!/usr/bin/env bash\n"+body+"\n")
        f.chmod(0o700)

    def job(self, kind="database", fail=""):
        script = "backup_postgres_to_object_storage.sh" if kind == "database" else "backup_uploads_to_object_storage.sh"
        return subprocess.run(["bash", str(self.root/script), str(self.root/"config"), "--no-prune"],
            env={"PATH":str(self.root)+":"+os.environ["PATH"],"ROOT":str(self.root),"FAIL":fail},
            capture_output=True, text=True)

    def test_release_backup(self):
        r=self.job()
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual((self.root/"cloud").read_bytes(),b"test")
        state=json.loads((self.root/"local/.health/verified.json").read_text())
        self.assertEqual(state["verifiedCount"],1)
        self.assertEqual(state["freedBytes"],0)

    def test_uploads_archive(self):
        r=self.job("uploads")
        self.assertEqual(r.returncode,0,r.stderr)
        with tarfile.open(self.root/"cloud","r:gz") as archive:
            self.assertEqual(archive.extractfile("uploads/sample").read(), b"example")

    def test_fail_closed(self):
        for stage in ("create","upload","verify","history"):
            with self.subTest(stage=stage):
                for f in (self.root/"local").glob("*.dump"): f.unlink()
                r=self.job(fail=stage)
                self.assertNotEqual(r.returncode,0)
                self.assertIn("--backup-failed database --failure-stage "+stage,(self.root/"alert").read_text())
                self.assertFalse((self.root/"local/.health/verified.json").exists())
                self.assertEqual(len(list((self.root/"local").glob("*.dump"))),int(stage!="create"))

    def test_missing_upload_directory(self):
        shutil.rmtree(self.root/"uploads")
        self.assertNotEqual(self.job("uploads").returncode,0)
        self.assertIn("--backup-failed uploads --failure-stage create",(self.root/"alert").read_text())

    def test_deploy_order(self):
        script=(SCRIPTS/"deploy_app.sh").read_text()
        guard=script.index('backup_postgres_to_object_storage.sh "$ENV_FILE" --no-prune')
        for step in ("cat > .env", "npm ci", "npx prisma migrate deploy", "pm2 delete"):
            self.assertLess(guard,script.index(step))

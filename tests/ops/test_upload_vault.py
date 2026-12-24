from pathlib import Path
import datetime
import hashlib
import json
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/'ops/server/scripts'))
import upload_vault as vault
import storage_health as health
import verified_backup_retention as retention
from unittest.mock import patch


class VaultTests(unittest.TestCase):
    def test_mirror_is_append_only_and_snapshots_last(self):
        local = {'snapshots/a':(3,'a'), 'keys/b':(2,'b'), 'data/aa/c':(1,'c')}
        self.assertEqual(vault.additions(local, {'keys/b':(2,'b')}), ['data/aa/c','snapshots/a'])
        self.assertEqual(vault.additions(local,local),[])
        for remote in [{'extra': (1,'c')},{'keys/b':(1,'b')},{'keys/b':(2,'c')}]:
            with self.assertRaises(RuntimeError):
                vault.additions(local,remote)

    def test_corrupt_cloud_response_cannot_complete(self):
        class S3:
            def put_object(self, **kw): pass
        with tempfile.TemporaryDirectory() as folder, patch.object(vault,'catalogue',return_value={}):
            path=Path(folder)/'config'
            path.write_bytes(b'x')
            with self.assertRaises(RuntimeError):
                vault.mirror(S3(),'b','prefix/',Path(folder),{'config':(1,hashlib.md5(b'x').hexdigest())})

    def test_retention_proposal_never_selects_database_or_other_sites(self):
        names = ['tuition-scheduler_uploads_'+date+'_023001.tar.gz' for date in
                 ('20261224','20261223','20261102','20261103','20260403','20260426')]
        daily,weekly,monthly=vault.tiers(names+['a.dump','gt-website/test'],datetime.date(2026,12,24))
        self.assertEqual(set(daily),set(names[:2]))
        self.assertEqual(weekly,[names[3]])
        self.assertEqual(monthly,[names[5]])

    def test_cloud_alert_bands(self):
        from collections import namedtuple
        disk=namedtuple('Disk','used free')(10*2**30,40*2**30)
        for percent,cooldown in [(70,604800),(79.6,604800),(80,86400),(90,21600),(95,3600),(101,3600)]:
            backup={'verifiedAt':220000, 'latest':{'database':220000,'uploads':220000},
                    'cloudBytes':int(percent*2**30), 'dailyGrowth':2**30}
            level,reasons,key=health.inspect_health(220000,disk,backup,{},100*2**30)
            self.assertEqual(health.cooldown_seconds(level,key),cooldown)
            if percent==79.6:
                self.assertNotIn('(80',reasons[0])
            level,reasons,key=health.inspect_health(220000,disk,backup,{'vault':{'failedAt':210000}},100*2**30)
            self.assertIn('vault-failed',key)
            self.assertLessEqual(health.cooldown_seconds(level,key),3600)

    def test_incremental_inventory_required_before_advancing(self):
        class Cloud:
            prefix='p/'
            def listing(self):
                return [{'Key':name,'Size':size,'ETag':etag} for name,(size,etag) in self.files.items()]
        c=Cloud()
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            (path/'vault-enabled').touch()
            c.files={'p/uploads-v2/repo/'+k:(3,'abc') for k in ('snapshots/test','data/file','config')}
            (path/'incremental.json').write_text(json.dumps({'objects':c.files,'snapshot':'test','started':500}))
            result={'latest':{'uploads':100}}
            retention.merge_incremental(result,path,c)
            self.assertEqual(result['latest']['uploads'],500)
            del c.files['p/uploads-v2/repo/data/file']
            with self.assertRaises(RuntimeError):
                retention.merge_incremental(result,path,c)

    def test_growth_samples_skip_same_day(self):
        state={}
        for day in [0,0.02,1,2,3]:
            current={'verifiedAt':day*86400,'cloudBytes':int(day)*200}
            retention.sample_growth(current,state)
            state=current
        self.assertEqual(len(state['capacitySamples']),4)
        self.assertEqual(state['dailyGrowth'],200)

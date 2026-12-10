import json
import sqlite3
import time
import unittest
from pathlib import Path

QUERY = Path(__file__).resolve().parents[1] / 'tools/diagnostics/krx-close-dec09-readonly.sql'

class CloseEvidenceTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
          CREATE TABLE ic5_jobs(k PRIMARY KEY,state,attempt,fence);
          CREATE TABLE ic5_heads(k PRIMARY KEY,rev);
          CREATE TABLE ic5_versions(k,rev,record,scope,epoch,economic,evidence,fence,PRIMARY KEY(k,rev));
          CREATE TABLE ic5_rights(scope PRIMARY KEY,epoch,display,valid_until);
          CREATE TABLE ic6_state(k PRIMARY KEY,v);
        ''')
        self.addCleanup(self.db.close)
        self.key = self.db.execute("SELECT json_array('KR','^KS11','2026-12-09','REGULAR_CLOSE')").fetchone()[0]

    def read(self):
        self.db.execute('PRAGMA query_only=1')
        out = {row['index_id']: dict(row) for row in self.db.execute(QUERY.read_text())}
        self.db.execute('PRAGMA query_only=0')
        return out['^KS11'], out['^KQ11']

    def seed(self, market='KR', linked=True, rights=True):
        d = {'market':market,'indexId':'^KS11','tradingDay':'2026-12-09','session':'REGULAR_CLOSE',
             'unit':'INDEX_POINTS','provider':'krx','originalSource':'KRX','sourceSeriesId':'kospi_dd_trd',
             'basis':'INDEX:KOSPI','closeValue':'4100','closeAt':123,'receivedAt':456,
             'economicHash':'a'*64,'evidenceHash':'b'*64}
        self.db.execute('INSERT INTO ic5_heads VALUES(?,1)', (self.key,))
        self.db.execute('INSERT INTO ic5_jobs VALUES(?,?,1,3)', (self.key, 'complete' if linked else 'running'))
        self.db.execute('INSERT INTO ic5_versions VALUES(?,1,?,?,1,?,?,3)', (self.key,json.dumps(d),'scope','a'*64,'b'*64))
        self.db.execute('INSERT INTO ic5_rights VALUES(?,1,?,?)', ('scope',int(rights),int(time.time()*1000)+60000))

    def test_absent_head_is_not_observed_zero(self):
        a,b=self.read(); self.assertEqual(a['storage_readback'],'NO_PUBLISHED_HEAD')
        self.assertIsNone(a['fetch_observed']); self.assertEqual(b['storage_readback'],'NO_PUBLISHED_HEAD')

    def test_linked_metadata_keeps_lookup_separate_from_execution(self):
        self.seed()
        self.db.execute('INSERT INTO ic6_state VALUES(?,?)', ('index-close-observation-v1:krx:KR:^KS11',json.dumps([
          'ignored', {'day':'2026-12-08','collectionEvidence':{'stored':5}},
          {'day':'2026-12-09','collectionEvidence':{'fetchInvoked':1,'stored':1}}
        ])))
        a,_=self.read()
        self.assertEqual(a['storage_readback'],'LINKED_METADATA_ONLY')
        self.assertEqual((a['revision'],a['observed_at_ms'],a['received_at_ms']), (1,123,456))
        self.assertEqual(a['stored_observed'],1); self.assertIsNone(a['response_observed'])

    def test_rights_block_and_corrupt_observations(self):
        self.seed(rights=False)
        self.db.execute('INSERT INTO ic6_state VALUES(?,?)',('index-close-observation-v1:krx:KR:^KS11','invalid{'))
        a,_=self.read(); self.assertEqual(a['storage_readback'],'DISPLAY_HELD'); self.assertIsNone(a['fetch_observed'])

    def test_contract_mismatch_and_incomplete_receipt(self):
        self.seed(market='US')
        a,_=self.read(); self.assertEqual(a['storage_readback'],'CONTRACT_MISMATCH')
        self.db.execute("UPDATE ic5_jobs SET state='running'")
        a,_=self.read(); self.assertEqual(a['storage_readback'],'HEAD_NOT_LINKED')

if __name__ == '__main__':
    unittest.main()

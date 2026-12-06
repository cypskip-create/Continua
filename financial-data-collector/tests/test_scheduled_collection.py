import importlib.util
import pathlib
import subprocess
import sys
import unittest
import asyncio
from contextlib import asynccontextmanager

root=pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
spec=importlib.util.spec_from_file_location('scheduled_collect',root/'scheduled_collect.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class ScheduledTests(unittest.TestCase):
    def test_run_slice_is_resumable_but_preserves_real_failures(self):
        receipt={'sources':[{'fetched':4,'failed':0}]}
        module.pause_at_deadline(receipt)
        self.assertEqual(receipt['status'],'budget-paused')
        self.assertEqual(receipt['pauseReason'],'run-time-budget')
        self.assertEqual(receipt['sources'][0]['fetched'],4)
        receipt={'sources':[{'failed':1}]}
        module.pause_at_deadline(receipt)
        self.assertEqual(receipt['status'],'failed')
    def test_partial_third_party_failures_do_not_fail_healthy_scheduled_batches(self):
        # Healthy peers in a scheduled batch still complete and surface partialSourceFailures.
        receipt={'sources':[
            {'sourceId':'kenyanstocks','fetched':8,'failed':0},
            {'sourceId':'bat-filings','failed':1,'errorClasses':{'fetch: SourceHTTPError:403':1}},
        ]}
        self.assertEqual(module.resolve_run_status(receipt,targeted=False),'completed')
        self.assertEqual(receipt['partialSourceFailures'],1)
        # Budget-paused batch with partial failure preserves budget-paused when healthy peers exist.
        paused_receipt={'sources':[
            {'sourceId':'kenyanstocks','fetched':4,'failed':0,'paused':True},
            {'sourceId':'bat-filings','failed':1},
        ]}
        self.assertEqual(module.resolve_run_status(paused_receipt,targeted=False,budget_exhausted=True),'budget-paused')
        self.assertEqual(paused_receipt['partialSourceFailures'],1)
        # Total failure across all attempted sources still fails loudly.
        outage_receipt={'sources':[
            {'sourceId':'s1','failed':1},
            {'sourceId':'s2','failed':1},
        ]}
        self.assertEqual(module.resolve_run_status(outage_receipt,targeted=False),'failed')
        self.assertNotIn('partialSourceFailures',outage_receipt)
        # Targeted or single-source runs remain strict.
        targeted_receipt={'sources':[{'sourceId':'kenyanstocks','fetched':3,'failed':1}]}
        self.assertEqual(module.resolve_run_status(targeted_receipt,targeted=True),'failed')
        self.assertEqual(module.resolve_run_status(targeted_receipt,targeted=False),'failed')
        # Unavailable (404/410) feeds with zero failures complete cleanly without partialSourceFailures.
        unavailable_receipt={'sources':[
            {'sourceId':'techtrendske-rss','fetched':5,'failed':0},
            {'sourceId':'business-daily-rss','unavailable':1,'errorClasses':{'discover:SourceHTTPError:404':1}},
        ]}
        self.assertEqual(module.resolve_run_status(unavailable_receipt,targeted=False),'completed')
        self.assertNotIn('partialSourceFailures',unavailable_receipt)
    def test_explicit_macro_batch_reserves_only_its_bounded_json_budget(self):
        self.assertEqual(module.source_reservation('worldbank-kenya-macro',48*1024**2),1024**2)
        self.assertEqual(module.source_reservation('worldbank-kenya-macro',1000),1000)
        self.assertEqual(module.source_reservation('kenyanstocks',48*1024**2),48*1024**2)
        self.assertEqual(module.source_reservation(None,48*1024**2),48*1024**2)
        self.assertEqual(module.source_batch({},'worldbank'),4)
    def test_batches_are_configurable_and_bounded(self):
        self.assertEqual(module.source_batch({},'rss'),8)
        self.assertEqual(module.source_batch({'COLLECTOR_NEWS_BATCH':'4'},'rss'),4)
        self.assertEqual(module.source_batch({},'kenyanstocks'),12)
        self.assertEqual(module.source_batch({'COLLECTOR_PRIMARY_BATCH':'24'},'kenyanstocks'),24)
        self.assertEqual(module.source_batch({'COLLECTOR_FALLBACK_BATCH':'3'},'nse'),3)
        for value in ('0','101','no'):
            with self.assertRaises(ValueError):module.source_batch({'COLLECTOR_PRIMARY_BATCH':value},'kenyanstocks')
    def test_kenyanstocks_is_primary_without_removing_fallbacks(self):
        rows=[{'adapter':'nse'},{'adapter':'kenyanstocks'},{'adapter':'afx'}]
        for hour in range(3):
            ordered=module.ordered_sources(rows,'documents',hour)
            self.assertEqual(ordered[0]['adapter'],'kenyanstocks')
            self.assertEqual(len(ordered),3)
    def test_limits_fail_closed(self):
        self.assertEqual(module.limits({}),[33554432,134217728,600,5])
        for config in ({'COLLECTOR_RUN_SECONDS':'0'},{'COLLECTOR_RUN_TRANSFER_BYTES':'-1'},{'COLLECTOR_SOURCE_LIMIT':'100'},{'COLLECTOR_DAILY_TRANSFER_BYTES':'1'}):
            with self.assertRaises(ValueError):module.limits(config)
    def test_offline_plan_needs_no_credentials(self):
        result=subprocess.run([sys.executable,str(root/'scheduled_collect.py'),'--kind','documents'],capture_output=True,text=True,timeout=15)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertIn('"submitted": false',result.stdout)
    def test_workflow_has_no_render_dependency(self):
        workflow=(root.parent/'.github/workflows/scheduled-collector.yml').read_text()
        self.assertNotIn('onrender.com',workflow)
        self.assertIn('cancel-in-progress: false',workflow)
        self.assertIn('persist-credentials: false',workflow)
        self.assertIn('default: false',workflow)
        self.assertIn("github.event.schedule == '17 */8 * * *' && vars.CONTINUA_SCHEDULED_NEWS_ENABLED == 'true'",workflow)
        self.assertIn("github.event.schedule == '43 6,12,20 * * *' && vars.CONTINUA_SCHEDULED_DOCUMENTS_ENABLED == 'true'",workflow)
        self.assertNotIn('vars.CONTINUA_SCHEDULED_SCRAPER_ENABLED',workflow)

class SlotTests(unittest.IsolatedAsyncioTestCase):
    async def test_source_timeout_keeps_partial_failures_after_timeout_translation(self):
        async def work():
            try:await asyncio.Event().wait()
            except asyncio.CancelledError as error:
                error.collector_summary={'failed':2,'fetched':3,'privateCredential':'never copied'}
                raise
        entry={}
        try:
            async with asyncio.timeout(.01):await work()
        except TimeoutError as error:module.copy_partial_receipt(entry,error)
        self.assertEqual(entry,{'failed':2,'fetched':3})
        receipt={'sources':[entry]};module.pause_at_deadline(receipt)
        self.assertEqual(receipt['status'],'failed')
    async def test_slot_uses_transaction_guard_and_cleans_failed_exit(self):
        class DB:
            def __init__(self):self.calls=[];self.results=[[{'acquired':True}],[],[],[],[{'day':'fixture'}],[]]
            @asynccontextmanager
            async def transaction(self):yield self
            async def query(self,sql,params=()):
                self.calls.append((sql,params));return self.results.pop(0) if self.results else []
        db=DB()
        with self.assertRaises(RuntimeError):
            async with module.scheduled_slot(db,'fixture','documents',16,128) as skipped:
                self.assertIsNone(skipped);raise RuntimeError('fixture')
        self.assertIn('pg_try_advisory_xact_lock',db.calls[0][0])
        self.assertIn("interval '30 minutes'",db.calls[2][0])
        self.assertEqual(db.calls[4][1],(16,128))
        self.assertIn("status='running'",db.calls[-1][0])
    async def test_overlap_does_not_reserve_bandwidth(self):
        class DB:
            calls=[]
            @asynccontextmanager
            async def transaction(self):yield self
            async def query(self,sql,params=()):self.calls.append(sql);return [{'acquired':False}]
        db=DB()
        async with module.scheduled_slot(db,'fixture','documents',16,128) as skipped:self.assertEqual(skipped,'overlap-skipped')
        self.assertEqual(len(db.calls),1)

    async def test_completed_unused_allowance_has_atomic_audited_settlement_with_buffer(self):
        class DB:
            def __init__(self):self.calls=[]
            async def query(self,sql,params=()):
                self.calls.append((sql,params))
                if sql.startswith('SELECT id,receipt'):return [{'id':'completed-fixture','receipt':{'limitBytes':16*1024**2,'downloadBytes':1024**2,'uploadBytes':1024**2}}]
                if sql.startswith('SELECT reserved_bytes'):return [{'reserved_bytes':16*1024**2}]
                return []
        db=DB();await module.settle_completed_reservations(db)
        self.assertIn("status='completed'",db.calls[0][0])
        self.assertIn("NOT(receipt ? 'reservationSettlement')",db.calls[0][0])
        self.assertEqual(db.calls[2][1],(13*1024**2,))
        self.assertIn('reservationSettlement',db.calls[3][1][0])

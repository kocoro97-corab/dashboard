import tempfile
import unittest
from pathlib import Path
from tools.build_dev_pages import build
from json import loads

class TestSavedIndexBuildBinding(unittest.TestCase):
    def test_no_profile_without_explicit_binding(self):
        with tempfile.TemporaryDirectory() as path:
            out=Path(path); build(out)
            self.assertNotIn('MYINVEST_MARKET_SAVED_CONFIG', (out/'index.html').read_text())

    def test_profile_is_exact_and_bound_to_existing_dev_worker(self):
        with tempfile.TemporaryDirectory() as path:
            out=Path(path); manifest=build(out,saved_index_providers={'naver-dev-fixture':'N'})
            html=(out/'index.html').read_text()
            binding=loads(html.split('window.MYINVEST_MARKET_SAVED_CONFIG=Object.freeze(')[1].split(');</script>')[0])
            self.assertEqual(binding['endpoint'],'https://myinvest-v2-dev-relay.kocoro97.workers.dev/api/market-saved-v1')
            self.assertEqual(set(binding['nativeIndexReuse']['targets']),{'^KS11','^KQ11'})
            self.assertEqual(binding['profile'],'krx-saved-index-only')
            self.assertIn('index.html',manifest)

    def test_default_rejects_new_host_injection_and_nh_alias(self):
        for kwargs in [{'saved_index_providers':{'some-other':'X'}},
                       {'saved_index_providers':{'nh-dev':'N'}},
                       {'saved_index_providers':{'fixture':'N'},'relay_endpoint':'https://synthetic.invalid/api'}]:
            with self.subTest(kwargs=kwargs), tempfile.TemporaryDirectory() as path:
                with self.assertRaises(ValueError): build(Path(path),**kwargs)

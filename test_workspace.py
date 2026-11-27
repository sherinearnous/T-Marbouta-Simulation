from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from engine.config import config,dist
from workspace import Workspace

class WorkspaceTests(unittest.TestCase):
    def test_restart_restores_data_and_applied_values(self):
        with TemporaryDirectory(dir=Path(__file__).resolve().parent) as folder:
            path=Path(folder)/"workspace.json"
            draft={"version":3,"savedAt":10,"config":config({"distributions":{"cashier":dist("fixed",2)}}),
                   "inputs":{"cashier":"30\n31\n33\n36","_options":{"cashier":{"unit":"seconds"}}},
                   "scenarios":[{"name":"My baseline"}]}
            self.assertTrue(Workspace(path).save(draft)["accepted"])
            self.assertEqual(Workspace(path).read(),draft)
            self.assertFalse(Workspace(path).save({**draft,"savedAt":9,"inputs":{}})["accepted"])
            self.assertEqual(Workspace(path).read()["inputs"],draft["inputs"])


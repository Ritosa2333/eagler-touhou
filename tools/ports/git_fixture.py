import os
import unittest
from unittest.mock import patch


class GitFixtureTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        env = {key: value for key, value in os.environ.items() if not key.upper().startswith("GIT_")}
        env.update(GIT_CONFIG_GLOBAL="/dev/null", GIT_CONFIG_NOSYSTEM="1")
        cls.enterClassContext(patch.dict(os.environ, env, clear=True))

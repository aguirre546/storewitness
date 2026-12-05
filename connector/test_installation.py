"""Runtime behavior shared by the source and installed Windows connector."""
import json
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import app


class InstallationRuntimeTests(unittest.TestCase):
    def test_frozen_scanner_uses_same_executable_and_no_private_arguments(self):
        with patch.object(sys, 'frozen', True, create=True):
            self.assertEqual(app.scanner_command(), [sys.executable, '--scan'])
        self.assertEqual(app.scanner_command(), [sys.executable, str(app.ROOT / 'scanner.py')])

    def test_shutdown_requires_same_origin_token_and_closes_server(self):
        with socket.socket() as available:
            available.bind(('127.0.0.1', 0))
            port = available.getsockname()[1]
        origin = 'http://127.0.0.1:' + str(port)
        with tempfile.TemporaryDirectory() as folder:
            process = subprocess.Popen([sys.executable, str(app.ROOT / 'app.py'), '--port', str(port), '--data-dir', folder],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                for _ in range(50):
                    try:
                        with urlopen(origin + '/health', timeout=.5) as response:
                            health = json.load(response)
                        break
                    except OSError:
                        time.sleep(.1)
                else:
                    self.fail('Local connector did not become ready.')
                self.assertEqual(health['app'], 'StoreWitness CCTV Connector')
                self.assertFalse(health['monitoring'])
                self.assertNotIn('token', json.dumps(health))
                with urlopen(origin, timeout=2) as response:
                    html = response.read().decode()
                token = re.search(r'name="setup-token" content="([A-Za-z0-9_-]+)"', html).group(1)
                for headers in ({}, {'X-Setup-Token': token, 'Origin': 'https://wrong-origin.example'}):
                    request = Request(origin + '/api/shutdown', data=b'{}', headers=dict({'Content-Type': 'application/json'}, **headers))
                    with self.assertRaises(HTTPError) as error:
                        urlopen(request, timeout=2)
                    self.assertEqual(error.exception.code, 403)
                request = Request(origin + '/api/shutdown', data=b'{}', headers={
                    'Content-Type': 'application/json', 'Origin': origin, 'X-Setup-Token': token})
                with urlopen(request, timeout=2) as response:
                    self.assertEqual(json.load(response), {'stopping': True})
                self.assertEqual(process.wait(timeout=5), 0)
                self.assertEqual(list(Path(folder).iterdir()), [])
            finally:
                if process.poll() is None:
                    process.kill()
                    process.wait(timeout=3)


if __name__ == '__main__':
    unittest.main()

"""Usable camera selection must not expose protected connection details."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import app


def configuration(kind, source):
    return dict(origin='http://127.0.0.1:4330',
                store='11111111-1111-4111-8111-111111111111',
                token='private-token-' + 'x' * 50, kind=kind, source=source,
                roi=[0, 0, 100, 100], mirror=False,
                schedule=dict(open='08:00', close='20:00', days=list(range(7))))


class SetupPrivacyTests(unittest.TestCase):
    def test_status_exposes_only_nonsecret_usb_index_and_never_rtsp_credentials(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'SETTINGS', Path(folder) / 'setup.dpapi'):
            connector = app.Connector()
            with patch('app.api', return_value={'mode': 'camera'}):
                connector.configure(configuration('usb', '2'))
                usb = connector.snapshot()
                self.assertEqual(usb['setup']['cameraIndex'], '2')
                self.assertNotIn('token', usb['setup'])
                self.assertNotIn('source', usb['setup'])
                connector.configure(configuration('rtsp', 'rtsp://private-user:private-password@192.168.1.10/live'))
                rtsp = connector.snapshot()
            self.assertIsNone(rtsp['setup']['cameraIndex'])
            self.assertNotIn('token', rtsp['setup'])
            self.assertNotIn('source', rtsp['setup'])
            self.assertNotIn('private-user', str(rtsp))
            self.assertNotIn('private-password', str(rtsp))
            self.assertNotIn('private-token', str(rtsp))


if __name__ == '__main__':
    unittest.main()

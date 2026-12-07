"""Setup transitions must not carry another store's delivery result."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import app
import core
import os


def configuration(store):
    return dict(origin='http://127.0.0.1:4330', store=store,
                token='x' * 72, kind='demo', source='', roi=[0, 0, 100, 100],
                mirror=False, schedule=dict(open='08:00', close='20:00', days=list(range(7))))


class SetupStateTests(unittest.TestCase):
    @unittest.skipUnless(os.name == 'nt', 'Windows encryption')
    def test_failed_atomic_save_keeps_committed_encrypted_setup_and_cleans_pending(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'setup.dpapi'
            original = configuration('11111111-1111-4111-8111-111111111111')
            replacement = dict(configuration('22222222-2222-4222-8222-222222222222'),
                               kind='rtsp', source='rtsp://fixture:private-camera-pass@192.168.1.20/live')
            core.save_config(path, original)
            committed = path.read_bytes()
            with patch('core.os.replace', side_effect=OSError('Controlled atomic rename failure')):
                with self.assertRaises(OSError):
                    core.save_config(path, replacement)
            self.assertEqual(path.read_bytes(), committed)
            self.assertEqual(core.load_config(path), original)
            self.assertFalse(path.with_suffix('.tmp').exists())
            self.assertNotIn(original['token'].encode(), committed)
            self.assertNotIn(b'private-camera-pass', committed)

    @unittest.skipUnless(os.name == 'nt', 'Windows encryption')
    def test_partial_encrypted_write_failure_cleans_pending_and_ignores_crash_leftover(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'SETTINGS', Path(folder) / 'setup.dpapi'):
            path = app.SETTINGS
            original = configuration('11111111-1111-4111-8111-111111111111')
            core.save_config(path, original)
            write_bytes = Path.write_bytes
            def partial_write(target, value):
                write_bytes(target, value[:13])
                raise OSError('Controlled interrupted write')
            with patch.object(Path, 'write_bytes', partial_write):
                with self.assertRaises(OSError):
                    core.save_config(path, original)
            self.assertFalse(path.with_suffix('.tmp').exists())
            self.assertEqual(core.load_config(path), original)
            # Simulate a real process crash that bypasses finally: only the
            # committed .dpapi is loaded, never this incomplete pending file.
            path.with_suffix('.tmp').write_bytes(b'incomplete encrypted write')
            connector = app.Connector()
            self.assertEqual(connector.config, original)
            core.save_config(path, original)
            self.assertFalse(path.with_suffix('.tmp').exists())

    def test_failed_encrypted_save_preserves_the_connected_store(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'SETTINGS', Path(folder) / 'setup.dpapi'):
            connector = app.Connector()
            with patch('app.api', return_value={'mode': 'replay'}):
                connector.configure(configuration('11111111-1111-4111-8111-111111111111'))
                before = connector.snapshot()
                replacement = dict(configuration('22222222-2222-4222-8222-222222222222'), remember=True)
                with patch('app.save_config', side_effect=OSError('Controlled encryption failure')):
                    with self.assertRaises(OSError):
                        connector.configure(replacement)
            self.assertEqual(connector.snapshot(), before)

    def test_reconnecting_clears_previous_store_delivery_and_capture(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, 'SETTINGS', Path(folder) / 'setup.dpapi'):
            connector = app.Connector()
            with patch('app.api', return_value={'mode': 'replay'}):
                connector.configure(configuration('11111111-1111-4111-8111-111111111111'))
                connector.status.update(published=True, last=dict(status='OPEN', capturedAt=1000),
                                        error='An old delivery error.')
                connector.configure(configuration('22222222-2222-4222-8222-222222222222'))
            state = connector.snapshot()
            self.assertFalse(state['published'])
            self.assertIsNone(state['last'])
            self.assertIsNone(state['error'])
            self.assertIn('22222222-2222-4222-8222-222222222222', state['publicUrl'])
            self.assertNotIn('11111111-1111-4111-8111-111111111111', json.dumps(state))


if __name__ == '__main__':
    unittest.main()

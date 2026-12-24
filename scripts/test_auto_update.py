import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from PIL import Image
import auto_update as sync


class IconSyncTest(unittest.TestCase):
    def test_formats(self):
        for fmt in ("WEBP", "JPEG", "PNG"):
            buf = BytesIO()
            Image.new("RGB", (20, 20), "red").save(buf, format=fmt)
            png = sync.as_png(buf.getvalue())
            with Image.open(BytesIO(png)) as image:
                self.assertEqual(image.format, "PNG")
                self.assertEqual(image.size, (20, 20))
        for bad in (None, b"<html>404</html>", b"\x89PNG\r\n\x1a\ninvalid"):
            self.assertIsNone(sync.as_png(bad))

    def test_failed_batch_rotates_and_preserves_transparency(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            queue = root / "retry.json"
            buf = BytesIO()
            Image.new("RGBA", (10, 10), (30, 60, 90, 120)).save(buf, format="WEBP")
            def fetch(url, timeout):
                return buf.getvalue() if url.endswith("/1.png") else None
            with patch.multiple(sync, PNG_DIR=root, ITEMID2_DIR=root, RETRY_FILE=queue,
                                MAX_NEW_IMAGES=1, fetch_bytes=fetch):
                items = [{"itemID":"2"}, {"itemID":"1"}, {"itemID":"../bad"}]
                self.assertEqual(sync.download_missing_pngs(items), 0)
                self.assertEqual(json.loads(queue.read_text()), ["1","2"])
                self.assertEqual(sync.download_missing_pngs(items), 1)
                self.assertEqual(json.loads(queue.read_text()), ["2"])
                with Image.open(root / "1.png") as image:
                    self.assertEqual(image.getpixel((0,0))[3], 120)

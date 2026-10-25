import hashlib
from pathlib import Path
import tempfile
import unittest

from verify_retail_s3 import checksum_file, encoded_digest, verify_one


class S3IntegrityTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.repo = Path(self.temp.name)
        self.path = self.repo / 'data.csv'
        self.path.write_bytes(b'abcdefg')

    def test_full_hash_and_composite_use_distinct_algorithms(self):
        full, composite = checksum_file(self.path, [3, 4])
        self.assertEqual(full, hashlib.sha256(b'abcdefg').hexdigest())
        expected = hashlib.sha256(hashlib.sha256(b'abc').digest() +
                                  hashlib.sha256(b'defg').digest()).digest()
        self.assertEqual(composite, encoded_digest(expected) + '-2')

    def test_incorrect_multipart_boundaries_fail(self):
        for sizes in ([3, 3], [3, 5], [0, 7]):
            with self.subTest(sizes=sizes), self.assertRaises(ValueError):
                checksum_file(self.path, sizes)

    def test_remote_hash_mismatch_is_rejected(self):
        class S3:
            def head_object(self, **kwargs):
                return {'ContentLength': 7, 'ServerSideEncryption': 'AES256',
                        'VersionId': 'test-version', 'ChecksumSHA256': 'wrong'}
        record = {'key': 'test/data.csv', 'local_path': 'data.csv', 'bytes': 7,
                  'sha256': hashlib.sha256(b'abcdefg').hexdigest()}
        with self.assertRaisesRegex(ValueError, 'S3 SHA-256 mismatch'):
            verify_one(S3(), self.repo, 'test-bucket', '123456789012', record)

    def test_local_tampering_is_rejected_even_if_remote_hash_matches(self):
        class S3:
            def head_object(self, **kwargs):
                return {'ContentLength': 7, 'ServerSideEncryption': 'AES256',
                        'VersionId': 'test-version',
                        'ChecksumSHA256': encoded_digest(hashlib.sha256(b'abcdefg').digest())}
        record = {'key': 'test/data.csv', 'local_path': 'data.csv', 'bytes': 7,
                  'sha256': '0' * 64}
        with self.assertRaisesRegex(ValueError, 'Local immutable artifact hash mismatch'):
            verify_one(S3(), self.repo, 'test-bucket', '123456789012', record)


if __name__ == '__main__':
    unittest.main()

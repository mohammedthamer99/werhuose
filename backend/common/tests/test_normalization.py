from django.test import SimpleTestCase

from common.normalization import ar_normalize


class ArNormalizeTests(SimpleTestCase):
    def test_normalizes_alef_variants(self):
        self.assertEqual(ar_normalize("أحمد إبراهيم آدم"), "احمد ابراهيم ادم")

    def test_normalizes_taa_marbuta_and_alef_maksura(self):
        self.assertEqual(ar_normalize("مستودعة مستشفى"), "مستودعه مستشفي")

    def test_handles_none(self):
        self.assertEqual(ar_normalize(None), "")

    def test_uppercases_latin(self):
        self.assertEqual(ar_normalize("abc"), "ABC")

import unittest

from backend.gemini_fallback import get_fallback_models, is_model_fallback_error


class GeminiFallbackTests(unittest.TestCase):
    def test_fallback_models_skip_active_model_and_keep_requested_order(self):
        self.assertEqual(
            get_fallback_models("gemini-3-flash-preview", "gemini-3-flash-preview"),
            [
                "gemini-3.8-flash",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
                "gemma-4-31b-it",
                "gemini-flash-latest",
                "gemini-2.5-flash",
            ],
        )

    def test_quota_and_missing_model_errors_trigger_fallback(self):
        self.assertTrue(is_model_fallback_error(Exception("429 RESOURCE_EXHAUSTED")))
        self.assertTrue(is_model_fallback_error(Exception("model NOT_FOUND")))
        model_error = Exception("function calling unsupported")
        model_error.status = 400
        self.assertTrue(is_model_fallback_error(model_error))

    def test_unrelated_errors_do_not_trigger_fallback(self):
        self.assertFalse(is_model_fallback_error(Exception("403 invalid API key")))


if __name__ == "__main__":
    unittest.main()

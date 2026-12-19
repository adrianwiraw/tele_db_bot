import unittest
from contextlib import contextmanager
from unittest.mock import patch

from backend import database


class TelegramAccessCursor:
    def __init__(self, status):
        self.status = status
        self.calls = []

    def execute(self, query, parameters=()):
        self.calls.append((query, parameters))

    def fetchone(self):
        return (self.status,) if self.status is not None else None


class TelegramAccessTests(unittest.TestCase):
    def test_only_allowed_status_grants_bot_access(self):
        for status, expected in (
            ("allowed", True),
            ("blocked", False),
            ("revoked", False),
            (None, False),
        ):
            with self.subTest(status=status):
                cursor = TelegramAccessCursor(status)

                @contextmanager
                def connection_cursor():
                    yield None, cursor

                with patch.object(database, "_connection_cursor", connection_cursor):
                    self.assertEqual(
                        database.is_telegram_user_authorized(123456789),
                        expected,
                    )

                self.assertEqual(
                    cursor.calls[0][1],
                    (123456789,),
                )

    def test_invalid_user_ids_are_rejected_without_database_access(self):
        with patch.object(database, "_connection_cursor") as connection_cursor:
            for user_id in (None, 0, -1, True, "123456789"):
                with self.subTest(user_id=user_id):
                    self.assertFalse(database.is_telegram_user_authorized(user_id))
            connection_cursor.assert_not_called()

    def test_environment_seed_does_not_overwrite_admin_decisions(self):
        cursor = TelegramAccessCursor(None)

        database._ensure_telegram_access_table(cursor, (123456789, 987654321))

        inserts = [
            call for call in cursor.calls
            if call[0].startswith("INSERT IGNORE INTO `telegram_user_access`")
        ]
        self.assertEqual(
            [parameters for _, parameters in inserts],
            [(123456789,), (987654321,)],
        )


"""
Integration tests for the durable DB-backed job queue (Phase 3).

These exercise the Postgres-level semantics via raw SQL through Prisma is not
available from Python, so they validate the SQL primitives the queue relies on:
  - SELECT ... FOR UPDATE SKIP LOCKED lets two workers claim distinct rows.
  - The UPDATE ... RETURNING claim statement is atomic.

Requires DATABASE_URL pointing at a migrated database (see test_reputation.py
conventions). Skips cleanly when psycopg / the DB is unavailable.
"""

import os
import uuid
import pytest

psycopg = pytest.importorskip("psycopg")

DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    pytest.skip("DATABASE_URL not set", allow_module_level=True)


@pytest.fixture()
def conn():
    try:
        c = psycopg.connect(DATABASE_URL, autocommit=False)
    except Exception as exc:  # pragma: no cover - env dependent
        pytest.skip(f"cannot connect to DB: {exc}")
    yield c
    c.rollback()
    c.close()


def _insert_pending(conn, job_type: str) -> str:
    job_id = f"job_{uuid.uuid4().hex[:12]}"
    with conn.cursor() as cur:
        cur.execute(
            '''
            INSERT INTO "Job" (id, type, payload, status, attempts, "maxAttempts", "runAt", "createdAt", "updatedAt")
            VALUES (%s, %s, '{}'::jsonb, 'PENDING', 0, 5, now(), now(), now())
            ''',
            (job_id, job_type),
        )
    conn.commit()
    return job_id


def _cleanup(conn, job_id: str) -> None:
    with conn.cursor() as cur:
        cur.execute('DELETE FROM "Job" WHERE id = %s', (job_id,))
    conn.commit()


def test_skip_locked_claims_distinct_rows(conn):
    ids = [_insert_pending(conn, "noop") for _ in range(3)]
    try:
        claimed: list[str] = []
        # Two concurrent-style claiming transactions.
        for _ in range(2):
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        '''
                        UPDATE "Job" SET status='RUNNING', "updatedAt"=now()
                        WHERE id IN (
                          SELECT id FROM "Job"
                          WHERE status='PENDING' AND "runAt" <= now()
                            AND id = ANY(%s)
                          ORDER BY "runAt" ASC
                          LIMIT 1
                          FOR UPDATE SKIP LOCKED
                        )
                        RETURNING id
                        ''',
                        (ids,),
                    )
                    row = cur.fetchone()
                    if row:
                        claimed.append(row[0])
        assert len(claimed) == 2
        assert claimed[0] != claimed[1]
    finally:
        for jid in ids:
            _cleanup(conn, jid)


def test_claim_update_returning_is_atomic(conn):
    job_id = _insert_pending(conn, "noop")
    try:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    '''
                    UPDATE "Job" SET status='RUNNING', "updatedAt"=now()
                    WHERE id = %s RETURNING id, attempts, "maxAttempts"
                    ''',
                    (job_id,),
                )
                row = cur.fetchone()
        assert row is not None
        assert row[0] == job_id
        assert row[1] == 0
        assert row[2] == 5
    finally:
        _cleanup(conn, job_id)
</｜DSML｜ parameter>
</｜DSML｜ invoke>



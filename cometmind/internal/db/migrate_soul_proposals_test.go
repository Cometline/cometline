package db

import "testing"

func TestMigration53KeepsPendingProposalsInHistory(t *testing.T) {
	ctx := t.Context()
	conn := openTestDB(t, "v52.db")
	conn.SetMaxOpenConns(1)
	for _, stmt := range splitStatements(schemaV1) {
		if _, err := conn.ExecContext(ctx, stmt); err != nil {
			t.Fatal(err)
		}
	}
	for _, m := range migrations {
		if m.version > 1 && m.version < 53 {
			if err := applyMigration(ctx, conn, m); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := conn.ExecContext(ctx, `INSERT INTO persona_soul_proposals VALUES ('orb', 'next', 'why', 'hash', 42)`); err != nil {
		t.Fatal(err)
	}
	if err := EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}
	got, err := New(conn).GetPersonaSoulHistory(ctx, GetPersonaSoulHistoryParams{PersonaID: "orb", ID: "proposal-42"})
	if err != nil || got.Soul != "next" || got.CreatedAt != 42 || got.Proposed != 1 {
		t.Fatalf("history = %+v, %v", got, err)
	}
}

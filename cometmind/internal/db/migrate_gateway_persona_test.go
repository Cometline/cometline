package db

import (
	"context"
	"testing"
)

func TestMigration51KeepsGatewaySessionsForMinako(t *testing.T) {
	ctx := context.Background()
	conn := openTestDB(t, "v50.db")
	conn.SetMaxOpenConns(1)
	exec := func(stmt string) {
		t.Helper()
		if _, err := conn.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("%v\nstatement: %s", err, stmt)
		}
	}
	for _, stmt := range splitStatements(schemaV1) {
		exec(stmt)
	}
	for _, m := range migrations {
		if m.version > 1 && m.version < 51 {
			if err := applyMigration(ctx, conn, m); err != nil {
				t.Fatal(err)
			}
		}
	}
	exec(`INSERT INTO sessions (id, workspace_id, model_id, provider_id) VALUES ('s2', 'ws1', 'm', 'p'), ('s3', 'ws1', 'm', 'p')`)
	exec(`INSERT INTO gateway_sessions (id, platform, platform_user_id, platform_channel_id, thread_id, cometmind_session_id, workspace_id, last_active_at)
		VALUES ('g1', 'discord', 'u', 'c', '', 's1', 'ws1', 100), ('g2', 'discord', 'u', 'c', 't', 's2', 'ws1', 200)`)

	if err := EnsureSchema(ctx, conn); err != nil {
		t.Fatal(err)
	}

	q := New(conn)
	key := GetGatewaySessionParams{Platform: "discord", PlatformUserID: "u", PlatformChannelID: "c", PersonaID: "minako"}
	for _, want := range []GatewaySession{
		{ID: "g1", Platform: "discord", PlatformUserID: "u", PlatformChannelID: "c", CometmindSessionID: "s1", WorkspaceID: "ws1", LastActiveAt: 100, PersonaID: "minako"},
		{ID: "g2", Platform: "discord", PlatformUserID: "u", PlatformChannelID: "c", ThreadID: "t", CometmindSessionID: "s2", WorkspaceID: "ws1", LastActiveAt: 200, PersonaID: "minako"},
	} {
		k := key
		k.ThreadID = want.ThreadID
		if got, err := q.GetGatewaySession(ctx, k); err != nil || got != want {
			t.Fatalf("migrated row = %+v, %v; want %+v", got, err, want)
		}
	}

	if _, err := q.UpsertGatewaySession(ctx, UpsertGatewaySessionParams{
		ID: "g3", Platform: "discord", PlatformUserID: "u", PlatformChannelID: "c",
		CometmindSessionID: "s3", WorkspaceID: "ws1", PersonaID: "orb",
	}); err != nil {
		t.Fatal(err)
	}
	if got, err := q.GetGatewaySession(ctx, key); err != nil || got.CometmindSessionID != "s1" {
		t.Fatalf("another persona replaced the migrated row: %+v, %v", got, err)
	}

	exec(`DELETE FROM sessions WHERE id = 's2'`)
	var left int
	if err := conn.QueryRowContext(ctx, `SELECT count(*) FROM gateway_sessions`).Scan(&left); err != nil || left != 2 {
		t.Fatalf("rows after deleting a session = %d, %v; want 2", left, err)
	}
}
